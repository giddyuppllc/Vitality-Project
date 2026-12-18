import { beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { POST } from '@/app/api/admin/coa/route'
import { PATCH } from '@/app/api/admin/coa/[id]/route'
import { COA_DIR } from '@/lib/coa-files'
import { makeUser, params, setSession } from '../helpers'

function form(method: 'POST' | 'PATCH', fields: Record<string, string>, file?: { name: string; body: string; type: string }) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  if (file) fd.set('file', new File([file.body], file.name, { type: file.type }))
  return new NextRequest('http://localhost/api/admin/coa/x', { method, body: fd })
}
const onDisk = (url: string) => path.resolve(COA_DIR, url.replace(/^\/coa\//, ''))
const exists = (p: string) => fs.access(p).then(() => true, () => false)

describe('admin COA edit (phone management)', () => {
  let admin: { id: string; email: string }
  let slug: string
  beforeAll(async () => {
    admin = await makeUser({ tag: 'coa-edit', role: 'ADMIN' })
    slug = `zz-coa-${Date.now().toString(36)}`
    await prisma.product.create({ data: { name: 'ZZ CoA Product', slug, price: 1000, description: 'zz test product' } })
  })
  const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
  const make = async () => {
    asAdmin()
    const res = await POST(form('POST', { productName: 'ZZ-EDIT', lotNumber: 'ZZ-L1' }, { name: 'first.png', body: 'png-1', type: 'image/png' }))
    expect(res.status).toBe(201)
    return (await res.json()).record as { id: string; documentUrl: string }
  }

  it('non-admins cannot edit', async () => {
    const rec = await make()
    const u = await makeUser({ tag: 'coa-cust' })
    setSession(u)
    expect((await PATCH(form('PATCH', { lotNumber: 'X' }), params({ id: rec.id }))).status).toBe(401)
  })

  it('edits fields, clears an emptied one, and leaves unsent ones alone', async () => {
    const rec = await make()
    asAdmin()
    await PATCH(form('PATCH', { purity: '99.1%', testingLab: 'ZZ Lab' }), params({ id: rec.id }))
    const res = await PATCH(form('PATCH', { lotNumber: 'ZZ-L2', purity: '', testDate: '2026-09-04' }), params({ id: rec.id }))
    expect(res.status).toBe(200)
    const r = await prisma.certificateOfAnalysis.findUniqueOrThrow({ where: { id: rec.id } })
    expect(r).toMatchObject({ lotNumber: 'ZZ-L2', purity: null, testingLab: 'ZZ Lab', productName: 'ZZ-EDIT' })
    expect(r.testDate?.toISOString().slice(0, 10)).toBe('2026-09-04')
    expect(await prisma.auditLog.count({ where: { action: 'coa.update', entityId: rec.id } })).toBe(2)
  })

  it('links only to a product that exists (no free-typed slugs)', async () => {
    const rec = await make()
    asAdmin()
    expect((await PATCH(form('PATCH', { productSlug: 'no-such-product' }), params({ id: rec.id }))).status).toBe(400)
    expect((await PATCH(form('PATCH', { productSlug: slug }), params({ id: rec.id }))).status).toBe(200)
    expect((await prisma.certificateOfAnalysis.findUniqueOrThrow({ where: { id: rec.id } })).productSlug).toBe(slug)
    expect((await POST(form('POST', { productName: 'ZZ', lotNumber: 'Z', productSlug: 'nope', documentUrl: 'https://example.invalid/a.pdf' }))).status).toBe(400)
  })

  it('a new file replaces the document and removes the old file', async () => {
    const rec = await make()
    expect(await exists(onDisk(rec.documentUrl))).toBe(true)
    asAdmin()
    const res = await PATCH(form('PATCH', {}, { name: 'second.pdf', body: '%PDF-zz', type: 'application/pdf' }), params({ id: rec.id }))
    expect(res.status).toBe(200)
    const r = (await res.json()).record
    expect(r.documentUrl).not.toBe(rec.documentUrl)
    expect(r.fileName).toBe('second.pdf')
    expect(await exists(onDisk(r.documentUrl))).toBe(true)
    expect(await exists(onDisk(rec.documentUrl))).toBe(false)
    await fs.unlink(onDisk(r.documentUrl)).catch(() => {})
  })

  it('a refused replacement keeps the old document', async () => {
    const rec = await make()
    asAdmin()
    const res = await PATCH(form('PATCH', {}, { name: 'x.html', body: '<script>', type: 'text/html' }), params({ id: rec.id }))
    expect(res.status).toBe(400)
    expect((await prisma.certificateOfAnalysis.findUniqueOrThrow({ where: { id: rec.id } })).documentUrl).toBe(rec.documentUrl)
    expect(await exists(onDisk(rec.documentUrl))).toBe(true)
  })

  it('accepts a phone camera photo whose name has no extension', async () => {
    asAdmin()
    const res = await POST(form('POST', { productName: 'ZZ-CAM', lotNumber: 'ZZ-C' }, { name: 'image', body: 'jpg', type: 'image/jpeg' }))
    expect(res.status).toBe(201)
    const r = (await res.json()).record
    expect(r.documentUrl).toMatch(/\.jpg$/)
    await fs.unlink(onDisk(r.documentUrl)).catch(() => {})
  })
})
