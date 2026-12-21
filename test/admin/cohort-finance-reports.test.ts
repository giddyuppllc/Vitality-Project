import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { parseCsv } from '@/lib/csv'
import { addMonths, buildCohorts, cohortCsv, monthsBetween } from '@/lib/admin/cohort-report'
import { GET as cohortsGET } from '@/app/api/admin/reports/cohorts/route'
import { GET as refundsGET } from '@/app/api/admin/reports/refunds/route'
import { GET as taxGET } from '@/app/api/admin/reports/tax/route'
import { makeUser, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const at = (s: string) => new Date(`${s}T15:00:00Z`)

describe('cohort / repeat-purchase report (pure)', () => {
  const now = at('2026-06-15')
  const sale = (who: string, day: string, total: number, extra: Partial<{ userId: string | null; notes: string | null }> = {}) => ({
    createdAt: at(day), total, userId: who.startsWith('u') ? who : null, email: who.startsWith('u') ? `${who}@example.invalid` : who, notes: null, ...extra,
  })

  it('month helpers', () => {
    expect(monthsBetween('2025-11', '2026-02')).toBe(3)
    expect(addMonths('2025-11', 3)).toBe('2026-02')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
  })

  it('groups by first-order month, tracks months since, repeat rate and time to 2nd order', () => {
    const rep = buildCohorts(
      [
        sale('u1', '2026-04-02', 1000),
        sale('u1', '2026-04-20', 500), // second order 18 days later, same month
        sale('u1', '2026-06-01', 700),
        sale('u2', '2026-04-10', 2000),
        sale('ZZ-Guest@Example.invalid', '2026-05-01', 300),
        sale('zz-guest@example.invalid', '2026-06-10', 300), // same guest, case-insensitive: 40 days
        sale('u3', '2025-01-01', 900), // first order before the window
        sale('u3', '2026-05-05', 900),
        sale('u4', '2026-05-07', 4000, { notes: 'MEMBERSHIP:abc:GOLD' }), // invoice: ignored
      ],
      { timeZone: 'UTC', months: 3, now },
    )
    expect(rep.window).toMatchObject({ from: '2026-04', to: '2026-06' })
    expect(rep.cohorts.map((c) => c.month)).toEqual(['2026-04', '2026-05', '2026-06'])
    const apr = rep.cohorts[0]
    expect(apr.customers).toBe(2)
    expect(apr.revenue).toBe(4200)
    expect(apr.cells.map((c) => c.customers)).toEqual([2, 0, 1])
    expect(apr.cells[0].revenue).toBe(3500)
    const may = rep.cohorts[1]
    expect(may.customers).toBe(1) // the guest; u3 started in 2025, u4 only has an invoice
    expect(may.cells.map((c) => c.customers)).toEqual([1, 1])
    expect(rep.customers).toBe(3)
    expect(rep.repeatCustomers).toBe(2)
    expect(rep.repeatRate).toBeCloseTo(2 / 3)
    expect(rep.secondOrder.medianDays).toBe(29) // (18 + 40) / 2
    expect(rep.secondOrder.buckets.find((b) => b.label === 'Within 30 days')!.customers).toBe(1)
    expect(rep.secondOrder.buckets.find((b) => b.label === '31–60 days')!.customers).toBe(1)

    const rows = parseCsv(cohortCsv(rep))
    expect(rows.find((r) => r.cohort_month === '2026-04' && r.months_since_first_order === '2')).toMatchObject({ active_customers: '1', retention_pct: '50.0', revenue_usd: '7.00', month: '2026-06' })
  })

  it('an empty store gives empty cohorts, not errors', () => {
    const rep = buildCohorts([], { timeZone: 'UTC', months: 6, now })
    expect(rep.customers).toBe(0)
    expect(rep.repeatRate).toBe(0)
    expect(rep.secondOrder.medianDays).toBeNull()
    expect(rep.cohorts).toHaveLength(6)
  })
})

describe('refunds + tax-by-state CSV exports', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'finx-admin', role: 'ADMIN' })
  })

  it('refunds CSV lists refunds recorded in the range', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const u = uniq()
    const o = await prisma.order.create({ data: { orderNumber: `ZZ-RF-${u}`, email: `zz-rf-${u}@example.invalid`, subtotal: 5000, total: 5000, paymentStatus: 'PARTIALLY_REFUNDED' } })
    await prisma.refund.create({ data: { orderId: o.id, amount: 1250, method: 'STORE_CREDIT', status: 'PROCESSED', reason: 'zz damaged vial', createdAt: at('2019-02-10') } })
    await prisma.refund.create({ data: { orderId: o.id, amount: 999, method: 'MANUAL', createdAt: at('2019-03-10') } })
    const res = await refundsGET(req('http://localhost/api/admin/reports/refunds?from=2019-02-01&to=2019-02-28'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    const rows = parseCsv(await res.text()).filter((r) => r.order_number === o.orderNumber)
    expect(rows).toEqual([
      expect.objectContaining({ date: '2019-02-10', amount_usd: '12.50', method: 'store credit', status: 'processed', reason: 'zz damaged vial', customer_email: o.email }),
    ])
  })

  it('tax CSV groups paid orders by ship-to state with taxable base and tax', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const u = uniq()
    const owner = await makeUser({ tag: 'finx-buyer' })
    const addr = (state: string) => prisma.address.create({ data: { userId: owner.id, name: 'ZZ Test', line1: '1 Test St', city: 'Testville', state, zip: '00000' } })
    const mk = async (state: string, paymentStatus: 'PAID' | 'UNPAID', n: number) =>
      prisma.order.create({
        data: {
          orderNumber: `ZZ-TX-${u}-${n}`, email: `zz-tx-${u}@example.invalid`, subtotal: 10000, discount: 1000, loyaltyPointsUsed: 500,
          shipping: 800, tax: 600, total: 10400, paymentStatus, createdAt: at('2018-07-04'), shippingAddressId: (await addr(state)).id,
        },
      })
    await mk('zq', 'PAID', 1)
    await mk('ZQ', 'PAID', 2)
    await mk('ZQ', 'UNPAID', 3)
    const rows = parseCsv(await (await taxGET(req('http://localhost/api/admin/reports/tax?from=2018-07-01&to=2018-07-31'))).text())
    expect(rows.find((r) => r.state === 'ZQ')).toMatchObject({ orders: '2', taxable_subtotal_usd: '170.00', tax_collected_usd: '12.00', shipping_usd: '16.00' })
  })

  it('cohort route answers JSON and CSV; all three are owner-only', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const json = await (await cohortsGET(req('http://localhost/api/admin/reports/cohorts?months=6'))).json()
    expect(json.window.months).toBe(6)
    const csv = await cohortsGET(req('http://localhost/api/admin/reports/cohorts?format=csv'))
    expect(csv.headers.get('content-type')).toContain('text/csv')
    const staff = await makeUser({ tag: 'finx-staff' })
    setSession({ ...staff, role: 'FULFILMENT' })
    for (const r of [cohortsGET(req('http://localhost/x')), refundsGET(req('http://localhost/x')), taxGET(req('http://localhost/x'))]) {
      expect((await r).status).toBe(401)
    }
  })
})
