import { beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { GET as listGET } from '@/app/api/admin/emails/route'
import { PUT, DELETE } from '@/app/api/admin/emails/[id]/route'
import { POST as previewPOST } from '@/app/api/admin/emails/[id]/preview/route'
import { POST as testPOST } from '@/app/api/admin/emails/[id]/test/route'
import { EMAIL_COPY, cleanSlots, defaultSlots, emailCopyDef, emailCopyKey, mergeFieldsIn } from '@/lib/email-copy-defs'
import { PREVIEWABLE, renderEmailPreview } from '@/lib/email-copy-preview'
import { refreshEmailCopy } from '@/lib/email-copy'
import * as T from '@/lib/email-templates'
import { makeUser, params, req, setSession } from '../helpers'

const put = (id: string, slots: unknown) => PUT(req('http://localhost/x', { method: 'PUT', body: { slots } }), params({ id }))
const reset = (id: string) => DELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id }))
const preview = (id: string, slots?: unknown) => previewPOST(req('http://localhost/x', { method: 'POST', body: slots === undefined ? {} : { slots } }), params({ id }))
const zelle = { primary: 'zz-zelle@example.invalid' }

describe('editable email wording (admin/emails)', () => {
  let admin: { id: string; email: string }
  let customer: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'emails-admin', role: 'ADMIN' })
    customer = await makeUser({ tag: 'emails-cust' })
    await prisma.siteSetting.deleteMany({ where: { key: { startsWith: 'emailcopy:' } } })
    await refreshEmailCopy()
  })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  it('every email’s original wording passes its own checks and uses only its merge fields', () => {
    for (const d of EMAIL_COPY) {
      const r = cleanSlots(d, defaultSlots(d))
      expect(r.ok, d.id).toBe(true)
      const fields = new Set(d.fields.map((f) => f.name))
      for (const s of d.slots) for (const f of mergeFieldsIn(s.default)) expect(fields.has(f), `${d.id}.${s.key} {{${f}}}`).toBe(true)
    }
  })

  it('every email has a preview from its real template, with labelled values and no unfilled fields', () => {
    for (const d of EMAIL_COPY) {
      expect(PREVIEWABLE.has(d.id), d.id).toBe(true)
      const out = renderEmailPreview(d.id)!
      expect(out.subject.length, d.id).toBeGreaterThan(0)
      expect(out.html, d.id).not.toMatch(/\{\{|\}\}/)
      expect(out.subject, d.id).not.toMatch(/\{\{|\}\}/)
      expect(out.html, d.id).not.toMatch(/example\.com|lorem/i)
    }
  })

  it('is admin-only, including preview and test send', async () => {
    setSession(null)
    expect((await listGET()).status).toBe(401)
    setSession({ ...customer, role: 'CUSTOMER' })
    expect((await put('zelle.paymentConfirmed', { subject: 'x' })).status).toBe(401)
    expect((await reset('zelle.paymentConfirmed')).status).toBe(401)
    expect((await preview('zelle.paymentConfirmed')).status).toBe(401)
    expect((await testPOST(req('http://localhost/x', { method: 'POST', body: {} }), params({ id: 'zelle.paymentConfirmed' }))).status).toBe(401)
  })

  it('refuses unknown merge fields, unclosed braces, HTML, empty required slots and unknown slots', async () => {
    asAdmin()
    const bad = [
      { subject: 'Paid {{orderNumbr}}' },
      { subject: 'Paid {{orderNumber}' },
      { intro: 'Hi <b>there</b>' },
      { heading: '  ' },
      { colour: 'red' },
    ]
    for (const b of bad) expect((await put('zelle.paymentConfirmed', b)).status, JSON.stringify(b)).toBe(400)
    expect((await put('nope', {})).status).toBe(404)
    expect(await prisma.siteSetting.count({ where: { key: { startsWith: 'emailcopy:' } } })).toBe(0)
  })

  it('a save stores only the changed wording, is audited and is used by the next email at once', async () => {
    asAdmin()
    const res = await put('zelle.paymentConfirmed', { subject: 'ZZ Paid: {{orderNumber}} ({{total}})', intro: 'ZZ thanks **{{customerName}}**.' })
    expect(res.status).toBe(200)
    const row = await prisma.siteSetting.findUniqueOrThrow({ where: { key: emailCopyKey('zelle.paymentConfirmed') } })
    expect(Object.keys(JSON.parse(row.value)).sort()).toEqual(['intro', 'subject'])
    const mail = T.zellePaymentConfirmed({ orderNumber: 'VP-1', customerName: '<Jo>', total: 1200 })
    expect(mail.subject).toBe('ZZ Paid: VP-1 ($12.00)')
    expect(mail.html).toContain('ZZ thanks <strong style="color:#ffffff;">&lt;Jo&gt;</strong>.')
    expect(mail.html).not.toContain('<Jo>')
    expect(mail.html).toContain('Research Use Only') // compliance footer stays
    expect(mail.text).toContain('ZZ thanks <Jo>.')
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'email.copy.update', entityId: 'zelle.paymentConfirmed', userId: admin.id } })
    expect(JSON.parse(String(log.metadata)).changes.map((c: { slot: string }) => c.slot).sort()).toEqual(['intro', 'subject'])
  })

  it('preview shows unsaved edits without saving them', async () => {
    asAdmin()
    const r = await preview('membership.invoice', { heading: 'ZZ Draft {{plan}}' })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.html).toContain('ZZ Draft [Plan name]')
    expect(await prisma.siteSetting.findUnique({ where: { key: emailCopyKey('membership.invoice') } })).toBeNull()
    // a real email right after still uses the saved (original) wording
    const real = T.membershipInvoiceEmail({ name: 'Jo Real', planLabel: 'Plan', amountCents: 2500, invoiceNumber: 'VP-2', zelle })
    expect(real.html).toContain('Welcome to Plan')
    expect(real.subject).toBe('Activate your Plan membership — Zelle $25.00')
    expect(real.html).toContain('zz-zelle@example.invalid') // the Zelle box is data, always there
  })

  it('test send goes only to the signed-in admin’s own address', async () => {
    asAdmin()
    vi.mocked(sendEmail).mockClear()
    const r = await testPOST(req('http://localhost/x', { method: 'POST', body: { slots: { subject: 'ZZ test {{plan}}' }, to: 'someone-else@example.invalid' } }), params({ id: 'membership.invoice' }))
    expect(r.status).toBe(200)
    const calls = vi.mocked(sendEmail).mock.calls
    expect(calls).toHaveLength(1)
    expect(calls[0][0].to).toBe(admin.email)
    expect(calls[0][0].subject).toBe('[Test] ZZ test [Plan name]')
    // a second one straight away is refused
    expect((await testPOST(req('http://localhost/x', { method: 'POST', body: {} }), params({ id: 'membership.invoice' }))).status).toBe(429)
  })

  it('reset puts the original wording back', async () => {
    asAdmin()
    expect((await reset('zelle.paymentConfirmed')).status).toBe(200)
    expect(await prisma.siteSetting.findUnique({ where: { key: emailCopyKey('zelle.paymentConfirmed') } })).toBeNull()
    expect(T.zellePaymentConfirmed({ orderNumber: 'VP-1', customerName: 'Jo', total: 1200 }).subject).toBe('Payment received — order #VP-1 is being fulfilled')
    expect(await prisma.auditLog.count({ where: { action: 'email.copy.reset', entityId: 'zelle.paymentConfirmed' } })).toBe(1)
  })

  it('the list API returns every email with what is edited', async () => {
    asAdmin()
    await put('order.shipped', { closing: 'ZZ ships soon.' })
    const { emails } = await (await listGET()).json()
    expect(emails.map((e: { id: string }) => e.id)).toEqual(EMAIL_COPY.map((d) => d.id))
    expect(emails.find((e: { id: string }) => e.id === 'order.shipped').edited).toEqual(['closing'])
    expect(emailCopyDef('order.shipped')).toBeDefined()
    await reset('order.shipped')
  })
})
