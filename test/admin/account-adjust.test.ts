import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as adjustPOST } from '@/app/api/admin/customers/[id]/adjust/route'
import { POST as bulkPOST } from '@/app/api/admin/membership/bulk-adjust/route'
import { makeUser, params, req, setSession } from '../helpers'

const key = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

describe('account adjustments (admin)', () => {
  let admin: { id: string; email: string }
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
  beforeAll(async () => {
    admin = await makeUser({ tag: 'adj-admin', role: 'ADMIN' })
  })
  const adjust = (userId: string, k: string, adjustment: Record<string, unknown>) =>
    adjustPOST(req('http://x', { body: { key: k, adjustment } }), params({ id: userId }))

  it('admins only, and a reason is required', async () => {
    const m = await makeUser({ tag: 'adj-m0', tier: 'PLUS' })
    setSession(m)
    expect((await adjust(m.id, key(), { points: 10, reason: 'because' })).status).toBe(401)
    asAdmin()
    expect((await adjust(m.id, key(), { points: 10 })).status).toBe(400)
    expect((await adjust(m.id, key(), { points: 10, reason: '' })).status).toBe(400)
  })

  it('points, credit, peptide credits, tier, extend and note — all in one, audited, through the points ledger', async () => {
    const m = await makeUser({ tag: 'adj-m1', tier: 'CLUB' })
    asAdmin()
    const k = key()
    const res = await adjust(m.id, k, { points: 300, creditCents: 1250, peptideCredits: 2, tier: 'PLUS', extendDays: 30, note: 'ZZ note', reason: 'ZZ make good' })
    expect(res.status).toBe(200)
    expect((await res.json()).duplicate).toBe(false)
    expect((await prisma.loyaltyAccount.findUniqueOrThrow({ where: { userId: m.id } })).points).toBe(300)
    const keyed = await prisma.loyaltyTxKey.findUnique({ where: { key: `admin-adjust:one:${k}` } })
    expect(keyed).not.toBeNull() // exactly-once ledger key
    expect((await prisma.storeCredit.findUniqueOrThrow({ where: { userId: m.id } })).balance).toBe(1250)
    const ms = await prisma.membership.findUniqueOrThrow({ where: { userId: m.id } })
    expect(ms.tier).toBe('PLUS')
    expect(ms.freePeptideCreditsThisPeriod).toBe(2)
    expect(ms.renewsAt!.getTime()).toBeGreaterThan(Date.now() + 29 * 86400e3)
    expect(await prisma.customerNote.count({ where: { userId: m.id } })).toBe(1)
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'account.adjust', entityId: m.id } })
    expect(audit.userId).toBe(admin.id)
    expect(JSON.parse(audit.metadata!).reason).toBe('ZZ make good')
  })

  it('idempotent: the same key twice changes nothing the second time', async () => {
    const m = await makeUser({ tag: 'adj-m2', tier: 'PLUS' })
    asAdmin()
    const k = key()
    await adjust(m.id, k, { points: 100, creditCents: 500, reason: 'ZZ once' })
    const again = await (await adjust(m.id, k, { points: 100, creditCents: 500, reason: 'ZZ once' })).json()
    expect(again.duplicate).toBe(true)
    expect((await prisma.loyaltyAccount.findUniqueOrThrow({ where: { userId: m.id } })).points).toBe(100)
    expect((await prisma.storeCredit.findUniqueOrThrow({ where: { userId: m.id } })).balance).toBe(500)
    expect(await prisma.auditLog.count({ where: { action: 'account.adjust', entityId: m.id } })).toBe(1)
  })

  it('never overdraws, and a refused part rolls the whole adjustment back', async () => {
    const m = await makeUser({ tag: 'adj-m3', tier: 'PLUS' })
    asAdmin()
    const r = await adjust(m.id, key(), { creditCents: 700, points: -50, reason: 'ZZ take back' })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toMatch(/points balance is lower/)
    expect(await prisma.storeCredit.findUnique({ where: { userId: m.id } })).toBeNull()
    expect((await adjust(m.id, key(), { creditCents: -100, reason: 'ZZ take back' })).status).toBe(400)
    expect((await adjust(m.id, key(), { peptideCredits: -1, reason: 'ZZ take back' })).status).toBe(400)
  })

  it('comp a membership for an account without one', async () => {
    const u = await makeUser({ tag: 'adj-comp' })
    asAdmin()
    expect((await adjust(u.id, key(), { extendDays: 30, reason: 'ZZ comp' })).status).toBe(400) // needs a tier
    expect((await adjust(u.id, key(), { tier: 'CLUB', extendDays: 14, reason: 'ZZ comp' })).status).toBe(200)
    expect(await prisma.membership.findUniqueOrThrow({ where: { userId: u.id } })).toMatchObject({ tier: 'CLUB', status: 'ACTIVE' })
  })

  it('bulk for a tier: preview changes nothing; apply reaches each member once; re-sending is a no-op', async () => {
    const a = await makeUser({ tag: 'adj-bulk-a', tier: 'PREMIUM' })
    const b = await makeUser({ tag: 'adj-bulk-b', tier: 'PREMIUM' })
    const c = await makeUser({ tag: 'adj-bulk-c', tier: 'CLUB' })
    asAdmin()
    const k = key()
    const body = { tiers: ['PREMIUM'], key: k, adjustment: { points: 40, reason: 'ZZ bulk thanks' } }
    const preview = await (await bulkPOST(req('http://x', { body }))).json()
    expect(preview.preview).toBe(true)
    // The sample is the first 25 only; the shared test DB holds many PREMIUM members.
    expect(preview.count).toBeGreaterThanOrEqual(2)
    expect(await prisma.loyaltyAccount.findUnique({ where: { userId: a.id } })).toBeNull()
    const applied = await (await bulkPOST(req('http://x', { body: { ...body, apply: true } }))).json()
    expect(applied.applied, JSON.stringify(applied.failed)).toBe(preview.count)
    const again = await (await bulkPOST(req('http://x', { body: { ...body, apply: true } }))).json()
    expect(again.applied).toBe(0)
    for (const u of [a, b]) expect((await prisma.loyaltyAccount.findUniqueOrThrow({ where: { userId: u.id } })).points).toBe(40)
    expect(await prisma.loyaltyAccount.findUnique({ where: { userId: c.id } })).toBeNull()
    expect(await prisma.auditLog.count({ where: { action: 'account.adjust.bulk' } })).toBeGreaterThan(0)
    // tier change / note are one member at a time
    expect((await bulkPOST(req('http://x', { body: { tiers: ['PREMIUM'], key: key(), adjustment: { tier: 'CLUB', reason: 'ZZ no' } } }))).status).toBe(400)
  })
})
