import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { normalizeGiftCode, redeemGiftCode } from '@/lib/gift-codes'
import { GET as listGET, POST as issuePOST } from '@/app/api/admin/gift-codes/route'
import { PATCH as voidPATCH } from '@/app/api/admin/gift-codes/[id]/route'
import { POST as redeemPOST } from '@/app/api/account/gift-codes/route'
import { fakeEmail, makeUser, params, req, setSession } from '../helpers'

async function asAdmin() {
  const a = await makeUser({ tag: 'gc-admin', role: 'ADMIN' })
  setSession({ ...a, role: 'ADMIN' })
  return a
}
async function issue(body: Record<string, unknown>) {
  await asAdmin()
  const r = await issuePOST(req('/api/admin/gift-codes', { body }))
  return { status: r.status, body: await r.json() }
}
const balance = async (userId: string) => (await prisma.storeCredit.findUnique({ where: { userId } }))?.balance ?? 0

describe('gift codes', () => {
  it('admin-only issue / list / void', async () => {
    setSession(null)
    expect((await issuePOST(req('/api/admin/gift-codes', { body: { amount: 10 } }))).status).toBe(401)
    setSession(await makeUser({ tag: 'gc-cust' }))
    expect((await issuePOST(req('/api/admin/gift-codes', { body: { amount: 10 } }))).status).toBe(401)
    expect((await listGET(req('/api/admin/gift-codes'))).status).toBe(401)
    expect((await voidPATCH(req('/x', { method: 'PATCH', body: { action: 'void' } }), params({ id: 'x' }))).status).toBe(401)
  })

  it('issues codes (audit-logged), validates input', async () => {
    expect((await issue({ amount: 0 })).status).toBe(400)
    expect((await issue({ amount: 5000 })).status).toBe(400)
    expect((await issue({ amount: 10, count: 3, recipientEmail: fakeEmail('gc-r') })).status).toBe(400)
    expect((await issue({ amount: 10, expiresAt: '2001-01-01' })).status).toBe(400)
    const ok = await issue({ amount: 12.5, count: 3, note: 'ZZ batch' })
    expect(ok.status).toBe(201)
    expect(ok.body.codes).toHaveLength(3)
    for (const c of ok.body.codes) expect(c.code).toMatch(/^VP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
    const rows = await prisma.giftCode.findMany({ where: { id: { in: ok.body.codes.map((c: { id: string }) => c.id) } } })
    expect(rows.every((r) => r.amountCents === 1250)).toBe(true)
    expect(await prisma.auditLog.count({ where: { action: 'gift_code.issue', entityId: null, metadata: { contains: ok.body.codes[0].id } } })).toBe(1)
  })

  it('redeems once into store credit, even when two redemptions race', async () => {
    const { body } = await issue({ amount: 25 })
    const code = body.codes[0].code as string
    const a = await makeUser({ tag: 'gc-a' })
    const b = await makeUser({ tag: 'gc-b' })
    const results = await Promise.all([redeemGiftCode(a, code), redeemGiftCode(b, code.toLowerCase().replace(/-/g, ' '))])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect((await balance(a.id)) + (await balance(b.id))).toBe(2500)
    const winner = results[0].ok ? a : b
    const txn = await prisma.storeCreditTxn.findFirst({ where: { type: 'GIFT_CODE', credit: { userId: winner.id } } })
    expect(txn).toMatchObject({ amount: 2500, description: `Gift code ${code}` })
    const again = await redeemGiftCode(winner, code)
    expect(again).toEqual({ ok: false, error: 'You already redeemed this code.' })
  })

  it('recipient-only, expired and void codes are refused', async () => {
    const target = await makeUser({ tag: 'gc-target' })
    const someoneElse = await makeUser({ tag: 'gc-else' })
    const personal = (await issue({ amount: 5, recipientEmail: target.email.toUpperCase() })).body.codes[0]
    expect((await redeemGiftCode(someoneElse, personal.code)).ok).toBe(false)
    expect((await redeemGiftCode(target, personal.code)).ok).toBe(true)

    const exp = (await issue({ amount: 5 })).body.codes[0]
    await prisma.giftCode.update({ where: { id: exp.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect(await redeemGiftCode(target, exp.code)).toEqual({ ok: false, error: 'This code has expired.' })

    const v = (await issue({ amount: 5 })).body.codes[0]
    const voided = await voidPATCH(req('/x', { method: 'PATCH', body: { action: 'void' } }), params({ id: v.id }))
    expect(voided.status).toBe(200)
    expect((await voidPATCH(req('/x', { method: 'PATCH', body: { action: 'void' } }), params({ id: v.id }))).status).toBe(409)
    expect(await redeemGiftCode(target, v.code)).toEqual({ ok: false, error: 'This code is no longer valid.' })
    expect((await redeemGiftCode(target, 'VP-0000-0000-0000')).ok).toBe(false)
    expect(normalizeGiftCode('hello')).toBeNull()
  })

  it('shopper API: sign-in required, rate limited per account', async () => {
    setSession(null)
    expect((await redeemPOST(req('/api/account/gift-codes', { body: { code: 'VP-AAAA-AAAA-AAAA' } }))).status).toBe(401)
    const { body } = await issue({ amount: 7 })
    const u = await makeUser({ tag: 'gc-api' })
    setSession(u)
    const r = await redeemPOST(req('/api/account/gift-codes', { body: { code: body.codes[0].code } }))
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ amountCents: 700, balanceCents: 700 })
    let last = 0
    for (let i = 0; i < 12; i++) last = (await redeemPOST(req('/api/account/gift-codes', { body: { code: 'VP-ZZZZ-ZZZZ-ZZZZ' } }))).status
    expect(last).toBe(429)
  })

  it('CSV export follows filters', async () => {
    await issue({ amount: 3, note: 'zz-csv-marker' })
    const csv = await (await listGET(req('/api/admin/gift-codes?format=csv&status=active&q=zz-csv-marker'))).text()
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe('code,amount,status,recipient_email,note,created,expires,redeemed_at,redeemed_by,voided_at')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain(',3.00,active,')
  })
})
