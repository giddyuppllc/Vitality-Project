import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { parseCsv } from '@/lib/csv'
import { GET as salesGET } from '@/app/api/admin/reports/sales/route'
import { daysBetween, resolveRange, salesReport } from '@/lib/admin/sales-report'
import { makeUser, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Uses a far-past window (1999) so other suites' orders never land in it. */
describe('sales reports', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'sales-admin', role: 'ADMIN' })
    const cat = await prisma.category.create({ data: { name: `ZZ Cat ${uniq()}`, slug: `zz-cat-${uniq()}` } })
    const p1 = await prisma.product.create({ data: { name: 'ZZ Alpha', slug: `zz-alpha-${uniq()}`, description: 'x', price: 1000, categoryId: cat.id } })
    const p2 = await prisma.product.create({ data: { name: 'ZZ Beta', slug: `zz-beta-${uniq()}`, description: 'x', price: 500 } })
    const mk = (createdAt: string, paymentStatus: 'PAID' | 'UNPAID', items: Array<[string, number, number]>, extra: Record<string, unknown> = {}) =>
      prisma.order.create({
        data: {
          orderNumber: `ZZ-SR-${uniq()}`, email: `zz-sr-${uniq()}@example.invalid`, paymentStatus, createdAt: new Date(createdAt),
          subtotal: items.reduce((s, [, q, pr]) => s + q * pr, 0), total: items.reduce((s, [, q, pr]) => s + q * pr, 0) + 700, shipping: 700,
          items: { create: items.map(([productId, quantity, price]) => ({ productId, name: 'line', price, quantity, total: price * quantity })) },
          ...extra,
        },
      })
    // 23:30 New York on 3 Mar 1999 = 04:30 UTC on 4 Mar: must count as 3 Mar.
    const late = await mk('1999-03-04T04:30:00Z', 'PAID', [[p1.id, 2, 1000], [p2.id, 1, 500]])
    await mk('1999-03-05T15:00:00Z', 'PAID', [[p2.id, 3, 500]])
    await mk('1999-03-05T16:00:00Z', 'UNPAID', [[p1.id, 9, 1000]]) // not a sale
    await mk('1999-03-05T17:00:00Z', 'PAID', [[p1.id, 1, 9900]], { notes: 'MEMBERSHIP:zz:PLUS' }) // invoice
    await prisma.refund.create({ data: { orderId: late.id, amount: 500, status: 'PROCESSED', createdAt: new Date('1999-03-05T18:00:00Z') } })
  })

  it('buckets by store-local day, excludes unpaid, keeps invoices out of product figures, nets refunds', async () => {
    const rep = await salesReport({ from: '1999-03-03', to: '1999-03-05', timeZone: 'America/New_York' })
    const d3 = rep.byDay.find((d) => d.day === '1999-03-03')!
    expect(d3).toMatchObject({ orders: 1, gross: 3200, units: 3 })
    const d5 = rep.byDay.find((d) => d.day === '1999-03-05')!
    expect(d5).toMatchObject({ orders: 2, refunds: 500, memberships: 10600, units: 3 })
    expect(rep.totals.orders).toBe(3)
    expect(rep.totals.net).toBe(rep.totals.gross - 500)
    const alpha = rep.byProduct.find((p) => p.name === 'ZZ Alpha')!
    expect(alpha).toMatchObject({ units: 2, revenue: 2000 })
    expect(rep.byProduct.find((p) => p.name === 'ZZ Beta')).toMatchObject({ units: 4, revenue: 2000, category: 'Uncategorised' })
    expect(rep.byCategory.map((c) => c.category)).toContain('Uncategorised')
  })

  it('CSV views and admin-only route', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const day = parseCsv(await (await salesGET(req('http://localhost/x?from=1999-03-03&to=1999-03-05&format=csv'))).text())
    expect(day.map((r) => r.day)).toEqual(['1999-03-03', '1999-03-04', '1999-03-05'])
    const prod = parseCsv(await (await salesGET(req('http://localhost/x?from=1999-03-03&to=1999-03-05&format=csv&view=product'))).text())
    expect(Object.keys(prod[0])).toEqual(['product', 'category', 'units', 'order_lines', 'revenue_usd'])
    setSession(null)
    expect((await salesGET(req('http://localhost/x'))).status).toBe(401)
  })

  it('ranges are sane: defaults to 30 days, swaps reversed dates, caps length', () => {
    const now = new Date('2026-06-15T12:00:00Z')
    expect(resolveRange(null, null, 'UTC', now)).toMatchObject({ from: '2026-05-17', to: '2026-06-15' })
    expect(resolveRange('2026-02-01', '2026-01-01', 'UTC', now)).toMatchObject({ from: '2026-01-01', to: '2026-02-01' })
    const capped = resolveRange('2000-01-01', '2026-01-01', 'UTC', now)
    expect(daysBetween(capped.from, capped.to).length).toBe(401)
  })
})
