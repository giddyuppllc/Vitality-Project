import { describe, expect, it } from 'vitest'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { verifyLogin } from '@/lib/auth'
import { createAccountSession } from '@/lib/account-sessions'
import { hotp, timeStep } from '@/lib/totp'
import { GET as exportGET } from '@/app/api/account/export/route'
import { POST as deletePOST } from '@/app/api/account/delete/route'
import { POST as tfPOST } from '@/app/api/account/security/two-factor/route'
import { fakeEmail, req, setSession } from '../helpers'

const PW = 'zz-correct-horse-privacy'

async function customer(tag: string, role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') {
  return prisma.user.create({ data: { email: fakeEmail(tag), name: `ZZ ${tag}`, role, passwordHash: await bcrypt.hash(PW, 4) } })
}

let seq = 0
async function withData(u: { id: string; email: string }) {
  seq += 1
  const onOrder = await prisma.address.create({ data: { userId: u.id, name: 'ZZ Ship', line1: '1 Test St', city: 'Testville', state: 'AZ', zip: '85001', phone: '555-0100' } })
  const spare = await prisma.address.create({ data: { userId: u.id, name: 'ZZ Spare', line1: '2 Test St', city: 'Testville', state: 'AZ', zip: '85001' } })
  const order = await prisma.order.create({
    data: { orderNumber: `ZZ-PRIV-${Date.now()}-${seq}`, userId: u.id, email: u.email, subtotal: 3000, total: 3000, shippingAddressId: onOrder.id },
  })
  await prisma.communicationPreference.create({ data: { userId: u.id, marketingEmail: false } })
  await prisma.newsletterSubscriber.create({ data: { email: u.email, confirmed: true } })
  return { onOrder, spare, order }
}

const del = (body: unknown) => deletePOST(req('/api/account/delete', { body }))

describe('download my data', () => {
  it('returns only my data as a JSON download, audit-logged and rate limited', async () => {
    setSession(null)
    expect((await exportGET()).status).toBe(401)
    const me = await customer('priv-export')
    const other = await customer('priv-other')
    const mine = await withData(me)
    await withData(other)
    setSession(me)
    const res = await exportGET()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toMatch(/attachment; filename="vitality-my-data-/)
    const data = await res.json()
    expect(data.profile.email).toBe(me.email)
    expect(data.orders.map((o: { orderNumber: string }) => o.orderNumber)).toEqual([mine.order.orderNumber])
    expect(data.addresses).toHaveLength(2)
    expect(data.communicationPreferences.marketingEmail).toBe(false)
    expect(data.newsletter.email).toBe(me.email)
    expect(JSON.stringify(data)).not.toContain(other.email)
    expect(JSON.stringify(data)).not.toContain('passwordHash')
    expect(await prisma.auditLog.count({ where: { userId: me.id, action: 'account.export' } })).toBe(1)
    await exportGET()
    await exportGET()
    expect((await exportGET()).status).toBe(429)
  })
})

describe('delete my account', () => {
  it('needs the password and typed DELETE', async () => {
    const me = await customer('priv-guard')
    setSession(me)
    expect((await del({ password: PW, confirm: 'delete' })).status).toBe(400)
    expect((await del({ password: 'wrong', confirm: 'DELETE' })).status).toBe(403)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: me.id } })).email).toBe(me.email)
  })

  it('anonymises the person, keeps the orders, blocks sign-in, tells the owner', async () => {
    const me = await customer('priv-delete')
    const { onOrder, spare, order } = await withData(me)
    const sid = await createAccountSession({ userId: me.id })
    setSession(me)
    const res = await del({ password: PW, confirm: 'DELETE' })
    expect(res.status, await res.clone().text()).toBe(200)
    expect((await res.json()).ordersKept).toBe(1)

    const u = await prisma.user.findUniqueOrThrow({ where: { id: me.id } })
    expect(u.email).toBe(`deleted-${me.id}@deleted.invalid`)
    expect(u.name).toBeNull()
    expect(u.passwordHash).toBeNull()
    const kept = await prisma.order.findUniqueOrThrow({ where: { id: order.id } })
    expect(kept.total).toBe(3000)
    expect(kept.email).toBe(u.email)
    expect(await prisma.address.findUnique({ where: { id: spare.id } })).toBeNull()
    expect((await prisma.address.findUniqueOrThrow({ where: { id: onOrder.id } })).phone).toBeNull()
    expect(await prisma.communicationPreference.findUnique({ where: { userId: me.id } })).toBeNull()
    expect(await prisma.newsletterSubscriber.findUnique({ where: { email: me.email } })).toBeNull()
    expect((await prisma.accountSession.findUniqueOrThrow({ where: { id: sid } })).revokedAt).not.toBeNull()
    expect(await verifyLogin({ email: me.email, password: PW })).toEqual({ ok: false, reason: 'invalid' })
    const note = await prisma.adminNotification.findFirst({ where: { entityType: 'User', entityId: me.id } })
    expect(note?.title).toMatch(/^Account deleted: z\*\*\*@example\.invalid$/)
  })

  it('with two-step on, the code is required too', async () => {
    const me = await customer('priv-2fa')
    setSession(me)
    const begin = await (await tfPOST(req('/x', { body: { action: 'begin', password: PW } }))).json()
    await tfPOST(req('/x', { body: { action: 'confirm', code: hotp(begin.secret, timeStep()) } }))
    const noCode = await del({ password: PW, confirm: 'DELETE' })
    expect(noCode.status).toBe(400)
    expect((await noCode.json()).twoFactorRequired).toBe(true)
    expect((await del({ password: PW, confirm: 'DELETE', code: hotp(begin.secret, timeStep() + 1) })).status).toBe(200)
  })

  it('the last admin cannot delete themselves', async () => {
    const admins = await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } })
    await prisma.user.updateMany({ where: { id: { in: admins.map((a) => a.id) } }, data: { role: 'CUSTOMER' } })
    try {
      const me = await customer('priv-lastadmin', 'ADMIN')
      setSession({ ...me, role: 'ADMIN' })
      const r = await del({ password: PW, confirm: 'DELETE' })
      expect(r.status).toBe(409)
      expect((await prisma.user.findUniqueOrThrow({ where: { id: me.id } })).email).toBe(me.email)
    } finally {
      await prisma.user.updateMany({ where: { id: { in: admins.map((a) => a.id) } }, data: { role: 'ADMIN' } })
    }
  })
})
