import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cardImage, getProductDetail } from '@/lib/catalog'
import { clearDataCache } from '@/lib/data-cache'

// 012b_catalog_data.sql against shapes like production's (fake prices).
const run012b = async () => {
  const sql = readFileSync('prisma/migrations-manual/012b_catalog_data.sql', 'utf8').replace(/^\s*(BEGIN|COMMIT);\s*$/gm, '')
  for (const stmt of sql.split(/;\s*\n/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean)) await prisma.$executeRawUnsafe(stmt)
}

describe('012b catalogue data', () => {
  const ids: Record<string, string> = {}
  beforeAll(async () => {
    const mk = async (slug: string, data: Record<string, unknown>, sizes: Array<[string, number]>) => {
      await prisma.product.deleteMany({ where: { slug } })
      const p = await prisma.product.create({
        data: { slug, name: slug, description: 'zz', status: 'ACTIVE', price: sizes[0]?.[1] ?? 1000, ...data, variants: { create: sizes.map(([name, price]) => ({ name, price })) } },
        include: { variants: true },
      })
      ids[slug] = p.id
      for (const v of p.variants) ids[`${slug}:${v.name}`] = v.id
      return p
    }
    await mk('retatrutide', { comparePrice: 30000, sku: 'VP-RETA-5' }, [['10 mg', 8800], ['20 mg', 9500]])
    await mk('mots-c', {}, [['10 mg', 6300], ['40 mg', 8800]])
    await mk('glutathione', { comparePrice: 7900 }, [['1500 mg', 6300]])
    await mk('zz-cheap-compare', { comparePrice: 900 }, [['5 mg', 1000]])
    await mk('zz-real-compare', { comparePrice: 2000, status: 'DRAFT' }, [['5 mg', 1000]])
    await mk('reconstitution-kit', { description: '10-Syringes\n10ml Bacteriostatic Water\n10 Alchohol Pads', shortDesc: '10-Syringes 10ml-Bacteriostatic Water 100-Alchohol Pads' }, [['Standard', 1999]])
    // 011's product-level photos.
    await prisma.productImage.createMany({ data: [
      { id: 'vpimg_retatrutide', productId: ids.retatrutide, url: '/images/products/vp-retatrutide-20mg.webp', position: 0 },
      { id: 'vpimg_mots-c', productId: ids['mots-c'], url: '/images/products/vp-mots-c-10mg.webp', position: 0 },
    ], skipDuplicates: true })
    await run012b()
    await run012b() // idempotent
  })

  it('adds one photo per size, tied to that size; product photo untouched', async () => {
    const imgs = await prisma.productImage.findMany({ where: { productId: { in: [ids.retatrutide, ids['mots-c']] } }, orderBy: { id: 'asc' } })
    const by = Object.fromEntries(imgs.map((i) => [i.id, i]))
    expect(imgs).toHaveLength(6)
    expect(by['vpimg_retatrutide_10mg']).toMatchObject({ variantId: ids['retatrutide:10 mg'], url: '/images/products/vp-retatrutide-10mg.webp' })
    expect(by['vpimg_retatrutide_20mg']).toMatchObject({ variantId: ids['retatrutide:20 mg'], url: '/images/products/vp-retatrutide-20mg.webp' })
    expect(by['vpimg_mots-c_10mg']).toMatchObject({ variantId: ids['mots-c:10 mg'], url: '/images/products/vp-mots-c-10mg.webp' })
    expect(by['vpimg_mots-c_40mg']).toMatchObject({ variantId: ids['mots-c:40 mg'], url: '/images/products/vp-mots-c-40mg.webp' })
    expect(by['vpimg_retatrutide'].variantId).toBeNull()
  })

  it('the product page swaps per size; the card shows the cheapest size’s photo', async () => {
    clearDataCache()
    const d = await getProductDetail('retatrutide')
    expect(d!.sizeImages[ids['retatrutide:10 mg']].url).toBe('/images/products/vp-retatrutide-10mg.webp')
    expect(d!.sizeImages[ids['retatrutide:20 mg']].url).toBe('/images/products/vp-retatrutide-20mg.webp')
    expect(d!.images.map((i) => i.url)).toEqual(['/images/products/vp-retatrutide-20mg.webp']) // gallery = product-level
    const imgs = await prisma.productImage.findMany({ where: { productId: ids.retatrutide }, orderBy: { position: 'asc' } })
    const variants = await prisma.productVariant.findMany({ where: { productId: ids.retatrutide } })
    expect(cardImage(imgs, variants)?.url).toBe('/images/products/vp-retatrutide-10mg.webp')
    expect(cardImage(imgs.filter((i) => !i.variantId), variants)?.url).toBe('/images/products/vp-retatrutide-20mg.webp')
  })

  it('archives the Reconstitution Kit and fixes its copy', async () => {
    const k = await prisma.product.findUniqueOrThrow({ where: { slug: 'reconstitution-kit' } })
    expect(k.status).toBe('ARCHIVED')
    expect(`${k.description} ${k.shortDesc}`).not.toMatch(/Alchohol|100/)
    expect(k.shortDesc).toContain('10 alcohol pads')
  })

  it('clears stale compare-at prices (logged once each), keeps real ones', async () => {
    const p = Object.fromEntries((await prisma.product.findMany({ where: { id: { in: Object.values(ids) } }, select: { slug: true, comparePrice: true } })).map((x) => [x.slug, x.comparePrice]))
    expect(p.retatrutide).toBeNull()
    expect(p.glutathione).toBeNull()
    expect(p['zz-cheap-compare']).toBeNull()
    expect(p['zz-real-compare']).toBe(2000)
    const logs = await prisma.auditLog.findMany({ where: { id: { startsWith: 'al012b_cmp_' }, entityId: { in: [ids.retatrutide, ids.glutathione, ids['zz-cheap-compare']] } } })
    expect(logs).toHaveLength(3)
    expect(JSON.parse(logs.find((l) => l.entityId === ids.retatrutide)!.metadata!)).toMatchObject({ field: 'comparePrice', from: 30000, to: null })
  })
})
