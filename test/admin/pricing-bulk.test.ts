import { beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { PATCH } from '@/app/api/admin/pricing/route'
import { PRICING_CHUNK_ROWS, STALE_ROW_MESSAGE, applyPricing } from '@/lib/admin/pricing-grid'
import { makeUser, setSession } from '../helpers'

// Obviously fake money only (the repo is public).
const json = (body: unknown) => new NextRequest('http://x/api/admin/pricing', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('pricing sheet bulk save (batched, chunked, stale-safe)', () => {
  let admin: { id: string; email: string }
  const tag = `zz-bulk-${Date.now().toString(36)}`
  let sizes: Array<{ productId: string; variantId: string }> = []
  let bare: string

  beforeAll(async () => {
    admin = await makeUser({ tag: 'bulk-admin', role: 'ADMIN' })
    // 60 products × 4 sizes = 240 rows → 3 chunks.
    for (let i = 0; i < 60; i++) {
      const p = await prisma.product.create({
        data: {
          name: `ZZ Bulk ${i}`, slug: `${tag}-${i}`, description: 'zz', price: 1000, status: 'DRAFT',
          variants: { create: [1, 2, 3, 4].map((n) => ({ name: `${n * 5} mg`, price: 1000 * n })) },
        },
        include: { variants: true },
      })
      sizes.push(...p.variants.map((v) => ({ productId: p.id, variantId: v.id })))
    }
    bare = (await prisma.product.create({ data: { name: 'ZZ Bare', slug: `${tag}-bare`, description: 'zz', price: 2500, status: 'DRAFT' } })).id
  })

  it('saves 240 rows in chunks of 100, one audit row per change, Product.price derived', async () => {
    expect(PRICING_CHUNK_ROWS).toBe(100)
    const before = await prisma.auditLog.count({ where: { action: 'price.change' } })
    const res = await applyPricing(
      sizes.map((s, i) => ({ ...s, price: 2000 + i, supplierCost: 300 + i })),
      { actor: { userId: admin.id, userEmail: admin.email }, source: 'test' },
    )
    expect(res.chunks.map((c) => [c.fromRow, c.toRow, c.ok])).toEqual([[1, 100, true], [101, 200, true], [201, 240, true]])
    expect(res.changed).toBe(480)
    const v = await prisma.productVariant.findUniqueOrThrow({ where: { id: sizes[5].variantId } })
    expect(v.price).toBe(2005)
    const e = await prisma.productEconomics.findUniqueOrThrow({ where: { productId_variantKey: { productId: sizes[5].productId, variantKey: sizes[5].variantId } } })
    expect(e.supplierCost).toBe(305)
    // 480 changes + 60 derived Product.price rows
    expect((await prisma.auditLog.count({ where: { action: 'price.change' } })) - before).toBe(480 + 60)
    const p0 = await prisma.product.findUniqueOrThrow({ where: { id: sizes[0].productId } })
    expect(p0.price).toBe(2000) // cheapest of its 4 sizes
  })

  it('dry run changes nothing', async () => {
    const res = await applyPricing(sizes.slice(0, 150).map((s) => ({ ...s, price: 7777 })), { dryRun: true })
    expect(res.changed).toBe(150)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: sizes[0].variantId } })).price).toBe(2000)
  })

  it('a bad row anywhere refuses the whole save before any chunk is written', async () => {
    const rows = sizes.map((s) => ({ ...s, price: 5555 }))
    rows[230] = { ...rows[230], price: 0 }
    await expect(applyPricing(rows)).rejects.toThrow(/above \$0/)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: sizes[0].variantId } })).price).toBe(2000)
  })

  it('refuses a row someone saved since the sheet was opened; saves the rest', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const [a, b] = sizes
    // Someone else saves size a after our sheet loaded it at 2000.
    await prisma.productVariant.update({ where: { id: a.variantId }, data: { price: 2100 } })
    const res = await PATCH(json({ rows: [
      { ...a, price: 2500, expected: { price: 2000 } },
      { ...b, price: 2600, expected: { price: 2001 } },
    ] }))
    expect(res.status).toBe(200)
    const d = await res.json()
    expect(d.refused).toHaveLength(1)
    expect(d.refused[0]).toMatchObject({ key: `${a.productId}:${a.variantId}`, fields: ['price'], reason: STALE_ROW_MESSAGE })
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: a.variantId } })).price).toBe(2100)
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: b.variantId } })).price).toBe(2600)
  })

  it('stale check covers economics and treats blank as empty', async () => {
    const s = sizes[10]
    const res = await applyPricing([{ ...s, wholesalePrice: 900, expected: { wholesalePrice: null } }])
    expect(res.refused).toHaveLength(0)
    const res2 = await applyPricing([{ ...s, wholesalePrice: 950, expected: { wholesalePrice: null } }])
    expect(res2.refused[0]?.fields).toEqual(['wholesalePrice'])
  })

  it('a product with no size gets its Standard size, priced', async () => {
    const res = await applyPricing([{ productId: bare, variantId: null, price: 3100, memberPrice: 2900 }])
    expect(res.changed).toBe(2)
    const p = await prisma.product.findUniqueOrThrow({ where: { id: bare }, include: { variants: true } })
    expect(p.variants).toHaveLength(1)
    expect(p.variants[0]).toMatchObject({ name: 'Standard', price: 3100, memberPrice: 2900 })
    expect(p.price).toBe(3100)
  })
})
