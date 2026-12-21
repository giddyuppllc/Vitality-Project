import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { POST as askPOST } from '@/app/api/questions/route'
import { PATCH as qaPATCH, DELETE as qaDELETE } from '@/app/api/admin/questions/[id]/route'
import { getPublishedQuestions } from '@/lib/product-questions'
import { POST as photoPOST } from '@/app/api/reviews/photos/route'
import { GET as photoGET } from '@/app/api/reviews/photos/[id]/route'
import { POST as reviewPOST } from '@/app/api/reviews/route'
import { PATCH as reviewPATCH, DELETE as reviewDELETE } from '@/app/api/admin/reviews/[id]/route'
import { getReviewExtras } from '@/lib/review-photos'
import { makeUser, params, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const photoDir = mkdtempSync(path.join(tmpdir(), 'vp-test-review-photos-'))
process.env.REVIEW_PHOTOS_DIR = photoDir
afterAll(() => rmSync(photoDir, { recursive: true, force: true }))

describe('product Q&A (moderation first)', () => {
  let admin: { id: string; email: string }
  let product: { id: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'qa-admin', role: 'ADMIN' })
    product = await prisma.product.create({ data: { name: `ZZ QA ${uniq()}`, slug: `zz-qa-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE' } })
  })
  const ask = (body: Record<string, unknown>) => askPOST(req('http://localhost/api/questions', { method: 'POST', body }))
  const mod = (id: string, body: Record<string, unknown>) => qaPATCH(req('http://localhost/x', { method: 'PATCH', body }), params({ id }))

  it('a guest asks; it stays hidden until answered AND published; asker emailed once', async () => {
    setSession(null)
    const email = `zz-qa-guest-${uniq()}@example.invalid`
    expect((await ask({ productId: product.id, question: 'short' })).status).toBe(400)
    expect((await ask({ productId: product.id, question: 'How is this shipped and stored?' })).status).toBe(400) // guest needs email
    expect((await ask({ productId: product.id, question: 'How is this shipped and stored?', email, website: 'spam' })).status).toBe(400) // honeypot
    expect((await ask({ productId: 'zz-missing', question: 'How is this shipped and stored?', email })).status).toBe(404)
    const created = await ask({ productId: product.id, question: 'How is this shipped and stored?', email, name: 'Zed Tester' })
    expect(created.status).toBe(201)
    const q = await prisma.productQuestion.findFirstOrThrow({ where: { productId: product.id, email } })
    expect(q.status).toBe('PENDING')
    await vi.waitFor(async () => expect(await prisma.adminNotification.count({ where: { entityId: q.id } })).toBe(1))

    revalidateCatalog()
    expect(await getPublishedQuestions(product.id)).toEqual([])

    setSession({ ...admin, role: 'ADMIN' })
    expect((await mod(q.id, { action: 'publish', answer: '' })).status).toBe(400) // no answer, no publish
    expect((await mod(q.id, { action: 'save', answer: 'Shipped in a padded mailer with the lot number on each vial.' })).status).toBe(200)
    expect(await getPublishedQuestions(product.id)).toEqual([]) // answered but not published
    expect(vi.mocked(sendEmail).mock.calls.filter((c) => c[0].to === email)).toHaveLength(0)

    expect((await mod(q.id, { action: 'publish' })).status).toBe(200)
    const shown = await getPublishedQuestions(product.id)
    expect(shown).toEqual([expect.objectContaining({ id: q.id, name: 'Zed', answer: expect.stringContaining('padded mailer') })])
    expect(JSON.stringify(shown)).not.toContain(email)
    await vi.waitFor(() => expect(vi.mocked(sendEmail).mock.calls.filter((c) => c[0].to === email)).toHaveLength(1))

    // unpublish + republish never emails twice
    expect((await mod(q.id, { action: 'unpublish' })).status).toBe(200)
    expect(await getPublishedQuestions(product.id)).toEqual([])
    expect((await mod(q.id, { action: 'publish' })).status).toBe(200)
    await new Promise((r) => setTimeout(r, 50))
    expect(vi.mocked(sendEmail).mock.calls.filter((c) => c[0].to === email)).toHaveLength(1)
    expect(await prisma.auditLog.count({ where: { entityType: 'ProductQuestion', entityId: q.id } })).toBe(4)

    expect((await qaDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id: q.id }))).status).toBe(200)
    expect(await getPublishedQuestions(product.id)).toEqual([])
  })

  it('signed-in shoppers use their account email; rejected questions never show; customers cannot moderate', async () => {
    const shopper = await makeUser({ tag: 'qa-shopper' })
    setSession({ ...shopper, role: 'CUSTOMER' })
    expect((await ask({ productId: product.id, question: 'Does each vial come with a lot number?' })).status).toBe(201)
    const q = await prisma.productQuestion.findFirstOrThrow({ where: { productId: product.id, userId: shopper.id } })
    expect(q.email).toBe(shopper.email.toLowerCase())
    expect((await mod(q.id, { action: 'publish', answer: 'x' })).status).toBe(401)
    setSession({ ...admin, role: 'ADMIN' })
    expect((await mod(q.id, { action: 'reject' })).status).toBe(200)
    expect((await getPublishedQuestions(product.id)).map((x) => x.id)).not.toContain(q.id)
  })

  it('is rate-limited per visitor', async () => {
    setSession(null)
    const ip = { 'x-forwarded-for': `10.99.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) {
      const r = await askPOST(new NextRequest('http://localhost/api/questions', { method: 'POST', headers: { ...ip, 'content-type': 'application/json' }, body: JSON.stringify({ productId: 'zz-missing', question: 'Is this question long enough?', email: 'zz-rl@example.invalid' }) }))
      statuses.push(r.status)
    }
    expect(statuses.slice(0, 5).every((s) => s === 404)).toBe(true)
    expect(statuses[5]).toBe(429)
  })
})

describe('review photos + verified buyer', () => {
  let admin: { id: string; email: string }
  let buyer: { id: string; email: string }
  let stranger: { id: string; email: string }
  let product: { id: string }
  const jpeg = () =>
    sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 200, g: 40, b: 40 } } })
      .withMetadata({ exif: { IFD0: { Make: 'ZZCam', Model: 'ZZ-GPS-Test' } } })
      .jpeg()
      .toBuffer()
  const upload = (bytes: Buffer | Uint8Array, name = 'p.jpg', type = 'image/jpeg') => {
    const fd = new FormData()
    fd.append('file', new File([new Uint8Array(bytes)], name, { type }))
    return photoPOST(new NextRequest('http://localhost/api/reviews/photos', { method: 'POST', body: fd }))
  }

  beforeAll(async () => {
    admin = await makeUser({ tag: 'rp-admin', role: 'ADMIN' })
    buyer = await makeUser({ tag: 'rp-buyer' })
    stranger = await makeUser({ tag: 'rp-stranger' })
    product = await prisma.product.create({ data: { name: `ZZ RP ${uniq()}`, slug: `zz-rp-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE' } })
    await prisma.order.create({
      data: {
        orderNumber: `ZZ-RP-${uniq()}`, email: buyer.email, userId: buyer.id, subtotal: 1000, total: 1000, paymentStatus: 'PAID',
        items: { create: [{ productId: product.id, name: 'ZZ RP', price: 1000, quantity: 1, total: 1000 }] },
      },
    })
  })

  it('only buyers may upload; images only; size cap; EXIF stripped', async () => {
    setSession(null)
    expect((await upload(await jpeg())).status).toBe(401)
    setSession({ ...stranger, role: 'CUSTOMER' })
    expect((await upload(await jpeg())).status).toBe(403)

    setSession({ ...buyer, role: 'CUSTOMER' })
    expect((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg', 'image/svg+xml')).status).toBe(415)
    expect((await upload(Buffer.from('%PDF-1.4 not an image'), 'x.jpg')).status).toBe(415)
    expect((await upload(Buffer.alloc(11 * 1024 * 1024, 1), 'big.jpg')).status).toBe(413)

    const ok = await upload(await jpeg())
    expect(ok.status).toBe(201)
    const { id } = await ok.json()
    const row = await prisma.reviewPhoto.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ userId: buyer.id, reviewId: null })
    const stored = readdirSync(path.join(photoDir, row.bucket))
    expect(stored).toContain(row.file)
    const meta = await sharp(path.join(photoDir, row.bucket, row.file)).metadata()
    expect(meta.exif).toBeUndefined()
    expect(meta.format).toBe('jpeg')
  })

  it('photos stay private until the review is approved; verified-buyer flag; delete removes them', async () => {
    setSession({ ...buyer, role: 'CUSTOMER' })
    const ids: string[] = []
    for (let i = 0; i < 2; i++) ids.push((await (await upload(await jpeg())).json()).id)
    // someone else's upload can't be attached
    const other = await makeUser({ tag: 'rp-other' })
    const foreign = await prisma.reviewPhoto.create({ data: { userId: other.id, bucket: '2026-01', file: '00000000-0000-0000-0000-000000000000.jpg' } })

    const res = await reviewPOST(req('http://localhost/api/reviews', { method: 'POST', body: { productId: product.id, rating: 5, title: 'Clean labels', photoIds: [...ids, foreign.id] } }))
    expect(res.status).toBe(201)
    const review = await res.json()
    expect(await prisma.reviewPhoto.count({ where: { reviewId: review.id } })).toBe(2)
    expect((await prisma.reviewPhoto.findUniqueOrThrow({ where: { id: foreign.id } })).reviewId).toBeNull()

    const get = (id: string) => photoGET(req(`http://localhost/api/reviews/photos/${id}`), params({ id }))
    setSession(null)
    expect((await get(ids[0])).status).toBe(404) // pending: hidden from the public
    setSession({ ...stranger, role: 'CUSTOMER' })
    expect((await get(ids[0])).status).toBe(404)
    setSession({ ...buyer, role: 'CUSTOMER' })
    expect((await get(ids[0])).status).toBe(200) // uploader sees their own
    setSession({ ...admin, role: 'ADMIN' })
    const adminView = await get(ids[0])
    expect(adminView.status).toBe(200)
    expect(adminView.headers.get('cache-control')).toContain('no-store')

    revalidateCatalog()
    expect((await getReviewExtras(product.id)).photos[review.id]).toBeUndefined()

    expect((await reviewPATCH(req('http://localhost/x', { method: 'PATCH', body: { approved: true } }), params({ id: review.id }))).status).toBe(200)
    setSession(null)
    const pub = await get(ids[1])
    expect(pub.status).toBe(200)
    expect(pub.headers.get('content-type')).toBe('image/jpeg')
    const extras = await getReviewExtras(product.id)
    expect(extras.photos[review.id]).toEqual(ids)
    expect(extras.verified).toContain(review.id)

    setSession({ ...admin, role: 'ADMIN' })
    expect((await reviewDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id: review.id }))).status).toBe(200)
    expect(await prisma.reviewPhoto.count({ where: { id: { in: ids } } })).toBe(0)
    setSession(null)
    expect((await get(ids[1])).status).toBe(404)
  })

  it('a review without a qualifying paid order is not marked verified', async () => {
    const r = await prisma.review.create({ data: { productId: product.id, userId: stranger.id, rating: 4, approved: true } })
    revalidateCatalog()
    expect((await getReviewExtras(product.id)).verified).not.toContain(r.id)
  })
})
