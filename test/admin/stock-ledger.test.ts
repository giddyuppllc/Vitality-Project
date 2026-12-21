import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { parseCsv } from '@/lib/csv'
import { POST as markPaidPOST } from '@/app/api/admin/orders/[id]/mark-paid/route'
import { PATCH as orderPATCH } from '@/app/api/admin/orders/[id]/route'
import { GET as stockGET, POST as stockPOST } from '@/app/api/admin/products/[id]/stock/route'
import { GET as movementsGET } from '@/app/api/admin/stock-movements/route'
import { POST as variantPOST } from '@/app/api/admin/products/[id]/variants/route'
import { PATCH as variantPATCH, DELETE as variantDELETE } from '@/app/api/admin/products/[id]/variants/[variantId]/route'
import { PATCH as productPATCH } from '@/app/api/admin/products/[id]/route'
import { runStockNotifications } from '@/lib/notify/jobs'
import { lowStockLevel } from '@/lib/stock-ledger'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('stock ledger, adjust stock and per-product low-stock level', () => {
  let admin: { id: string; email: string }
  let customer: { id: string; email: string }
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })

  async function sized(stock: number[], over: Record<string, unknown> = {}) {
    const u = uniq()
    return prisma.product.create({
      data: {
        name: `ZZ Ledger ${u}`,
        slug: `zz-ledger-${u}`,
        description: 'x',
        price: 3000,
        status: 'ACTIVE',
        inventory: stock.reduce((a, b) => a + b, 0),
        variants: { create: stock.map((n, i) => ({ name: `${(i + 1) * 5} mg`, price: 3000 + i * 1000, inventory: n })) },
        ...over,
      },
      include: { variants: { orderBy: { price: 'asc' } } },
    })
  }
  const movements = (productId: string) => prisma.stockMovement.findMany({ where: { productId }, orderBy: { createdAt: 'asc' } })

  beforeAll(async () => {
    admin = await makeUser({ tag: 'ledger-admin', role: 'ADMIN' })
    customer = await makeUser({ tag: 'ledger-cust' })
  })

  it('every admin stock route refuses anonymous and customers', async () => {
    const p = await sized([3])
    for (const s of [null, { ...customer, role: 'CUSTOMER' }]) {
      setSession(s)
      expect((await stockGET(req('http://localhost/x'), params({ id: p.id }))).status).toBe(401)
      expect((await stockPOST(req('http://localhost/x', { method: 'POST', body: { variantId: p.variants[0].id, delta: 5, reason: 'RESTOCK', note: 'x' } }), params({ id: p.id }))).status).toBe(401)
      expect((await movementsGET(req('http://localhost/api/admin/stock-movements?format=csv'))).status).toBe(401)
    }
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: p.variants[0].id } })).inventory).toBe(3)
    expect(await prisma.stockMovement.count({ where: { productId: p.id } })).toBe(0)
  })

  it('adjust stock: +/- with reason and required note, audit-logged, product total kept in sync, never below zero', async () => {
    asAdmin()
    const p = await sized([3, 10])
    const v = p.variants[0]
    const post = (body: Record<string, unknown>) => stockPOST(req('http://localhost/x', { method: 'POST', body }), params({ id: p.id }))

    expect((await post({ variantId: v.id, delta: 5, reason: 'RESTOCK', note: '  ' })).status).toBe(400)
    expect((await post({ variantId: v.id, delta: 0, reason: 'RESTOCK', note: 'x' })).status).toBe(400)
    expect((await post({ variantId: v.id, delta: 5, reason: 'SALE', note: 'x' })).status).toBe(400)
    expect((await post({ delta: 5, reason: 'RESTOCK', note: 'x' })).status).toBe(400) // sized product needs a size

    const ok = await post({ variantId: v.id, delta: 5, reason: 'RESTOCK', note: 'Delivery received' })
    expect(ok.status).toBe(200)
    expect((await ok.json()).level).toBe(8)
    expect((await post({ variantId: v.id, delta: -9, reason: 'CORRECTION', note: 'Recount' })).status).toBe(409)
    expect((await post({ variantId: v.id, delta: -2, reason: 'CORRECTION', note: 'Damaged vials' })).status).toBe(200)

    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: v.id } })).inventory).toBe(6)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).inventory).toBe(16)
    const rows = await movements(p.id)
    expect(rows.map((r) => [r.delta, r.resultingLevel, r.reason, r.note, r.actorEmail])).toEqual([
      [5, 8, 'RESTOCK', 'Delivery received', admin.email],
      [-2, 6, 'CORRECTION', 'Damaged vials', admin.email],
    ])
    expect(rows[0].variantName).toBe(v.name)
    expect(await prisma.auditLog.count({ where: { action: 'stock.adjust', entityId: p.id } })).toBe(2)

    // A size of another product is refused.
    const other = await sized([1])
    expect((await post({ variantId: other.variants[0].id, delta: 1, reason: 'RESTOCK', note: 'x' })).status).toBe(404)

    const hist = await (await stockGET(req('http://localhost/x'), params({ id: p.id }))).json()
    expect(hist.total).toBe(2)
    expect(hist.movements[0].note).toBe('Damaged vials')
  })

  it('a product sold without sizes adjusts its own count', async () => {
    asAdmin()
    const p = await prisma.product.create({ data: { name: `ZZ Ledger unsized ${uniq()}`, slug: `zz-ledger-u-${uniq()}`, description: 'x', price: 100, inventory: 2 } })
    const r = await stockPOST(req('http://localhost/x', { method: 'POST', body: { delta: 4, reason: 'RETURN', note: 'Returned unopened' } }), params({ id: p.id }))
    expect(r.status).toBe(200)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).inventory).toBe(6)
    const [m] = await movements(p.id)
    expect(m).toMatchObject({ variantId: null, delta: 4, resultingLevel: 6, reason: 'RETURN' })

    // Editing the count in the product editor is on the ledger too.
    await productPATCH(req('http://localhost/x', { method: 'PATCH', body: { inventory: 1 } }), params({ id: p.id }))
    const rows = await movements(p.id)
    expect(rows[1]).toMatchObject({ delta: -5, resultingLevel: 1, reason: 'ADJUSTMENT', actorEmail: admin.email })
  })

  it('size create, stock edit and delete are recorded', async () => {
    asAdmin()
    const p = await sized([2])
    const created = await (await variantPOST(req('http://localhost/x', { method: 'POST', body: { name: '50 mg', price: 9000, inventory: 7 } }), params({ id: p.id }))).json()
    await variantPATCH(req('http://localhost/x', { method: 'PATCH', body: { inventory: 4 } }), params({ id: p.id, variantId: created.id }))
    // A price-only edit records nothing.
    await variantPATCH(req('http://localhost/x', { method: 'PATCH', body: { price: 9100 } }), params({ id: p.id, variantId: created.id }))
    await variantDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id: p.id, variantId: created.id }))
    const rows = await movements(p.id)
    expect(rows.map((r) => [r.delta, r.resultingLevel, r.note])).toEqual([
      [7, 7, 'Opening stock (size added)'],
      [-3, 4, 'Stock set in the size editor'],
      [-4, 0, 'Size deleted'],
    ])
    expect(rows.every((r) => r.variantId === created.id && r.variantName === '50 mg')).toBe(true)
  })

  it('mark-paid records one SALE row per line with the order, syncs the product total, and honours the product low-stock level', async () => {
    asAdmin()
    // Store level 5; this product alerts at 8. Size A goes 10 → 7 (alert), size B 30 → 29 (no alert).
    const p = await sized([10, 30], { lowStockThreshold: 8 })
    const [a, b] = p.variants
    const u = uniq()
    const order = await prisma.order.create({
      data: {
        orderNumber: `ZZ-LED-${u}`,
        email: `zz-led-${u}@example.invalid`,
        subtotal: 1,
        total: 1,
        items: {
          create: [
            { productId: p.id, variantId: a.id, name: 'A', price: 3000, quantity: 3, total: 9000 },
            { productId: p.id, variantId: b.id, name: 'B', price: 4000, quantity: 1, total: 4000 },
          ],
        },
      },
    })
    const r = await markPaidPOST(req(`http://localhost/api/admin/orders/${order.id}/mark-paid`, { method: 'POST' }), params({ id: order.id }))
    expect(r.status).toBe(200)
    // A second confirm (the PATCH path) must not take stock again.
    await orderPATCH(req(`http://localhost/x`, { method: 'PATCH', body: { paymentStatus: 'PAID' } }), params({ id: order.id }))

    const rows = await movements(p.id)
    expect(rows.map((m) => [m.variantId, m.delta, m.resultingLevel, m.reason, m.orderId]).sort()).toEqual(
      [
        [a.id, -3, 7, 'SALE', order.id],
        [b.id, -1, 29, 'SALE', order.id],
      ].sort(),
    )
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).inventory).toBe(36)
    const alerts = await prisma.adminNotification.findMany({ where: { type: 'LOW_STOCK', entityId: { in: [a.id, b.id] } } })
    expect(alerts.map((x) => x.entityId)).toEqual([a.id])
  })

  it('an oversell is recorded with the shortfall, level floored at zero', async () => {
    asAdmin()
    const p = await sized([1])
    const u = uniq()
    const order = await prisma.order.create({
      data: {
        orderNumber: `ZZ-LEDO-${u}`,
        email: `zz-ledo-${u}@example.invalid`,
        subtotal: 1,
        total: 1,
        items: { create: [{ productId: p.id, variantId: p.variants[0].id, name: 'A', price: 3000, quantity: 3, total: 9000 }] },
      },
    })
    await markPaidPOST(req(`http://localhost/x`, { method: 'POST' }), params({ id: order.id }))
    const [m] = await movements(p.id)
    expect(m).toMatchObject({ delta: -1, resultingLevel: 0, reason: 'SALE', note: 'Oversold: 2 of 3 not in stock' })
  })

  it('stock list filters and CSV export', async () => {
    asAdmin()
    const p = await sized([5])
    const note = `zz-note-${uniq()}`
    await stockPOST(req('http://localhost/x', { method: 'POST', body: { variantId: p.variants[0].id, delta: 3, reason: 'RESTOCK', note } }), params({ id: p.id }))
    await stockPOST(req('http://localhost/x', { method: 'POST', body: { variantId: p.variants[0].id, delta: -1, reason: 'CORRECTION', note: `${note} b` } }), params({ id: p.id }))

    const list = await (await movementsGET(req(`http://localhost/api/admin/stock-movements?productId=${p.id}&reason=RESTOCK`))).json()
    expect(list.total).toBe(1)
    expect(list.rows[0].note).toBe(note)

    const csv = parseCsv(await (await movementsGET(req(`http://localhost/api/admin/stock-movements?q=${note}&format=csv`))).text())
    expect(csv).toHaveLength(2)
    expect(csv.map((r) => r.change).sort()).toEqual(['-1', '3'])
    expect(csv.find((r) => r.change === '3')).toMatchObject({ product: p.name, size: p.variants[0].name, level_after: '8', reason: 'Restock', by: admin.email })

    const none = await (await movementsGET(req(`http://localhost/api/admin/stock-movements?q=${note}&from=2000-01-01&to=2000-01-02`))).json()
    expect(none.total).toBe(0)
  })

  it('per-product low-stock level: settable in admin, validated, drives the daily stock job', async () => {
    asAdmin()
    expect(lowStockLevel(null, 5)).toBe(5)
    expect(lowStockLevel({ lowStockThreshold: null }, 5)).toBe(5)
    expect(lowStockLevel({ lowStockThreshold: 0 }, 5)).toBe(0)
    const p = await sized([12])
    expect((await productPATCH(req('http://localhost/x', { method: 'PATCH', body: { lowStockThreshold: -1 } }), params({ id: p.id }))).status).toBe(400)
    const before = await runStockNotifications()
    const ok = await productPATCH(req('http://localhost/x', { method: 'PATCH', body: { lowStockThreshold: 12 } }), params({ id: p.id }))
    expect(ok.status).toBe(200)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).lowStockThreshold).toBe(12)
    const after = await runStockNotifications()
    expect(after.lowSkus).toBe(before.lowSkus + 1)
    // Cleared → back to the store level (5): no longer low.
    await productPATCH(req('http://localhost/x', { method: 'PATCH', body: { lowStockThreshold: null } }), params({ id: p.id }))
    expect((await runStockNotifications()).lowSkus).toBe(before.lowSkus)
    await prisma.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } })
  })
})
