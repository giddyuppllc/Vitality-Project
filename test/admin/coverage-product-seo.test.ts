import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { PATCH as productPATCH } from '@/app/api/admin/products/[id]/route'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('product search title/description (admin edit)', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'seo-admin', role: 'ADMIN' })
  })

  it('saves, clears with a blank box, and refuses over-long values', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const p = await prisma.product.create({ data: { name: `ZZ-TEST seo ${uniq()}`, slug: `zz-seo-${uniq()}`, description: 'x', price: 100 } })
    const patch = (body: unknown) => productPATCH(req('http://localhost/x', { method: 'PATCH', body }), params({ id: p.id }))

    expect((await patch({ seoTitle: 'ZZ Title', seoDesc: 'ZZ description' })).status).toBe(200)
    let row = await prisma.product.findUniqueOrThrow({ where: { id: p.id } })
    expect([row.seoTitle, row.seoDesc]).toEqual(['ZZ Title', 'ZZ description'])

    expect((await patch({ seoTitle: '', expected: { seoTitle: 'ZZ Title' } })).status).toBe(200)
    row = await prisma.product.findUniqueOrThrow({ where: { id: p.id } })
    expect(row.seoTitle).toBeNull()

    expect((await patch({ seoDesc: 'x'.repeat(171) })).status).toBe(400)
    const log = await prisma.auditLog.findFirst({ where: { action: 'product.update', entityId: p.id }, orderBy: { createdAt: 'desc' } })
    expect(JSON.parse(String(log!.metadata)).changes).toContain('seoTitle')
  })
})
