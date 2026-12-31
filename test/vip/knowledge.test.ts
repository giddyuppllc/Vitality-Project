import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { makeUser, params, req, setSession } from '../helpers'
import * as synopsesApi from '@/app/api/admin/vip/knowledge/synopses/route'
import * as topicsApi from '@/app/api/admin/vip/knowledge/topics/route'
import * as videosApi from '@/app/api/admin/vip/knowledge/videos/route'
import * as uploadsApi from '@/app/api/admin/vip/knowledge/uploads/route'
import * as chunkApi from '@/app/api/admin/vip/knowledge/uploads/[id]/route'
import * as adminStream from '@/app/api/admin/vip/knowledge/videos/[id]/stream/route'
import * as memberStream from '@/app/api/vip/videos/[id]/stream/route'
import PeptidePage from '@/app/vip/(club)/peptides/[slug]/page'
import PeptideIndex from '@/app/vip/(club)/peptides/page'
import ResearchIndex from '@/app/vip/(club)/research/page'
import ResearchTopic from '@/app/vip/(club)/research/[slug]/page'
import VideosIndex from '@/app/vip/(club)/videos/page'
import VideoPage from '@/app/vip/(club)/videos/[id]/page'
import SynopsesAdmin from '@/app/admin/vip/knowledge/page'
import SynopsisEditor from '@/app/admin/vip/knowledge/synopses/[id]/page'
import TopicsAdmin from '@/app/admin/vip/knowledge/topics/page'
import TopicEditor from '@/app/admin/vip/knowledge/topics/[id]/page'
import VideosAdmin from '@/app/admin/vip/knowledge/videos/page'
import VideoEditor from '@/app/admin/vip/knowledge/videos/[id]/page'
import { parseRange, sniffVideo } from '@/lib/vip/knowledge/storage'
import { synopsisStatusList } from '@/lib/vip/knowledge/synopses'
import { cleanReferences, parseDuration, formatDuration } from '@/lib/vip/knowledge/shared'

// Page banners use next/image with build-time blur data; render a plain <img> under test.
vi.mock('next/image', () => ({
  default: (p: { src: string | { src: string }; alt?: string }) => createElement('img', { src: typeof p.src === 'string' ? p.src : p.src.src, alt: p.alt ?? '' }),
}))

const videoDir = mkdtempSync(path.join(tmpdir(), 'vp-test-videos-'))
process.env.VIP_VIDEO_DIR = videoDir
afterAll(() => rmSync(videoDir, { recursive: true, force: true }))

const html = (el: unknown) => renderToStaticMarkup(el as React.ReactElement)

type U = Awaited<ReturnType<typeof makeUser>>
let admin: U, club: U, plus: U, premium: U, outsider: U
let product: { id: string; slug: string }

const post = async (mod: { POST: (r: NextRequest) => Promise<Response> }, url: string, body: unknown) => {
  const res = await mod.POST(req(url, { body }))
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}
const as = (u: U | null) => setSession(u ? { id: u.id, email: u.email, role: u.role } : null)

/** A tiny stand-in "MP4": a real ftyp box header then deterministic bytes. */
function fakeMp4(size: number): Buffer {
  const b = Buffer.alloc(size)
  for (let i = 0; i < size; i++) b[i] = (i * 31 + 7) % 251
  b.writeUInt32BE(24, 0)
  b.write('ftyp', 4, 'latin1')
  b.write('isom', 8, 'latin1')
  return b
}

async function uploadBytes(bytes: Buffer, chunk = 4000, name = 'clip.mp4') {
  const init = await post(uploadsApi, '/api/admin/vip/knowledge/uploads', { op: 'init', fileName: name, sizeBytes: bytes.length })
  expect(init.status).toBe(201)
  const uploadId = init.body.uploadId as string
  for (let off = 0; off < bytes.length; off += chunk) {
    const r = await chunkApi.PUT(
      new NextRequest(new URL(`/api/admin/vip/knowledge/uploads/${uploadId}?offset=${off}`, 'http://vitalityproject.global'), {
        method: 'PUT',
        body: new Uint8Array(bytes.subarray(off, off + chunk)),
        headers: { 'content-type': 'application/octet-stream' },
      }),
      params({ id: uploadId }),
    )
    expect(r.status).toBe(200)
  }
  return { uploadId, complete: await post(uploadsApi, '/api/admin/vip/knowledge/uploads', { op: 'complete', uploadId }) }
}

const streamReq = (id: string, headers: Record<string, string> = {}, method = 'GET') =>
  new NextRequest(new URL(`/api/vip/videos/${id}/stream`, 'http://vitalityproject.vip'), { method, headers })

beforeAll(async () => {
  admin = await makeUser({ tag: 'kn-admin', role: 'ADMIN' })
  club = await makeUser({ tag: 'kn-club', tier: 'CLUB' })
  plus = await makeUser({ tag: 'kn-plus', tier: 'PLUS' })
  premium = await makeUser({ tag: 'kn-prem', tier: 'PREMIUM' })
  outsider = await makeUser({ tag: 'kn-none' })
  product = await prisma.product.create({
    data: { name: 'ZZ Knowledge Compound', slug: `zz-knowledge-${Date.now().toString(36)}`, description: 'zz', price: 5000, status: 'ACTIVE' },
    select: { id: true, slug: true },
  })
})

describe('pure helpers', () => {
  it('parseRange: single ranges, suffix, open-ended, unsatisfiable, malformed', () => {
    expect(parseRange(null, 100)).toBeNull()
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 })
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRange('bytes=50-500', 100)).toEqual({ start: 50, end: 99 })
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable')
    expect(parseRange('bytes=-0', 100)).toBe('unsatisfiable')
    expect(parseRange('bytes=0-1,5-6', 100)).toBeNull()
    expect(parseRange('items=0-1', 100)).toBeNull()
    expect(parseRange('bytes=9-2', 100)).toBeNull()
  })

  it('sniffVideo decides by content: mp4, mov, webm; refuses audio-only and non-video', () => {
    expect(sniffVideo(fakeMp4(64))?.ext).toBe('mp4')
    const mov = fakeMp4(64)
    mov.write('qt  ', 8, 'latin1')
    expect(sniffVideo(mov)?.ext).toBe('mov')
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('....B\u0082\u0084webm'.padEnd(40, '.'), 'latin1')])
    expect(sniffVideo(webm)?.ext).toBe('webm')
    const m4a = fakeMp4(64)
    m4a.write('M4A ', 8, 'latin1')
    expect(sniffVideo(m4a)).toBeNull()
    expect(sniffVideo(Buffer.from('%PDF-1.7 not a video at all'))).toBeNull()
  })

  it('references accept https links and DOIs only; durations round-trip', () => {
    expect(cleanReferences([{ title: 'A', url: '10.1000/xyz123' }, { title: 'B', url: 'http://insecure.test/x' }, { title: '', url: 'https://pubmed.ncbi.nlm.nih.gov/1/' }])).toEqual([
      { title: 'A', url: 'https://doi.org/10.1000/xyz123' },
      { title: 'https://pubmed.ncbi.nlm.nih.gov/1/', url: 'https://pubmed.ncbi.nlm.nih.gov/1/' },
    ])
    expect(parseDuration('1:02:03')).toBe(3723)
    expect(formatDuration(3723)).toBe('1:02:03')
    expect(formatDuration(754)).toBe('12:34')
    expect(parseDuration('abc')).toBeNull()
  })
})

describe('admin auth', () => {
  it('every knowledge admin API refuses members and signed-out visitors', async () => {
    for (const u of [null, premium]) {
      as(u)
      expect((await post(synopsesApi, '/api/admin/vip/knowledge/synopses', { op: 'delete', productId: product.id })).status).toBe(401)
      expect((await post(topicsApi, '/api/admin/vip/knowledge/topics', { op: 'delete', id: 'x' })).status).toBe(401)
      expect((await post(videosApi, '/api/admin/vip/knowledge/videos', { op: 'delete', id: 'x' })).status).toBe(401)
      expect((await post(uploadsApi, '/api/admin/vip/knowledge/uploads', { op: 'init', fileName: 'a.mp4', sizeBytes: 10 })).status).toBe(401)
      const put = await chunkApi.PUT(new NextRequest(new URL('/api/admin/vip/knowledge/uploads/x?offset=0', 'http://vitalityproject.global'), { method: 'PUT', body: 'zz' }), params({ id: 'x' }))
      expect(put.status).toBe(401)
      expect((await adminStream.GET(streamReq('x'), params({ id: 'x' }))).status).toBe(401)
    }
    as(premium)
    await expect(SynopsesAdmin({ searchParams: Promise.resolve({}) })).rejects.toThrow()
  })
})

describe('product synopses', () => {
  it('draft is invisible to members; publishing shows it on the product page with the RUO line; status list tracks it', async () => {
    as(admin)
    let list = await synopsisStatusList()
    expect(list.find((r) => r.id === product.id)?.status).toBe('missing')

    const draft = await post(synopsesApi, '/api/admin/vip/knowledge/synopses', {
      op: 'upsert',
      productId: product.id,
      overview: 'ZZ overview paragraph about laboratory findings.',
      background: 'ZZ background on how the compound was first described.',
      researchAreas: ['ZZ tissue models', '  ', 'ZZ cell signalling'],
      references: [{ title: 'ZZ study', url: '10.1000/zz.1' }],
      published: false,
      lastReviewedAt: '2026-12-01',
    })
    expect(draft.status).toBe(200)
    list = await synopsisStatusList()
    expect(list.find((r) => r.id === product.id)?.status).toBe('draft')

    as(club)
    await expect(PeptidePage({ params: Promise.resolve({ slug: product.slug }) })).rejects.toThrow() // notFound: no entry, no published synopsis

    as(admin)
    const pub = await post(synopsesApi, '/api/admin/vip/knowledge/synopses', {
      op: 'upsert',
      productId: product.id,
      overview: 'ZZ overview paragraph about laboratory findings.',
      background: 'ZZ background on how the compound was first described.',
      researchAreas: ['ZZ tissue models', 'ZZ cell signalling'],
      references: [{ title: 'ZZ study', url: '10.1000/zz.1' }],
      published: true,
      lastReviewedAt: '2026-12-01',
    })
    expect(pub.status).toBe(200)
    expect((await synopsisStatusList()).find((r) => r.id === product.id)?.status).toBe('published')
    const audit = await prisma.auditLog.findFirst({ where: { action: 'vip.knowledge.synopsis.upsert', entityId: pub.body.id as string }, orderBy: { createdAt: 'desc' } })
    expect(audit?.userId).toBe(admin.id)

    as(club)
    const page = html(await PeptidePage({ params: Promise.resolve({ slug: product.slug }) }))
    expect(page).toContain('ZZ overview paragraph')
    expect(page).toContain('Research background')
    expect(page).toContain('ZZ tissue models')
    expect(page).toContain('https://doi.org/10.1000/zz.1')
    expect(page).toContain('Last reviewed December 1, 2026')
    expect(page).toContain('data-testid="ruo-line"')
    expect(page).toContain('For research use only')
    // and it is listed in the library index
    expect(html(await PeptideIndex({ searchParams: Promise.resolve({}) }))).toContain('ZZ Knowledge Compound')
  })

  it('a built-in library entry with no synopsis still renders as before (with the RUO line)', async () => {
    as(club)
    const { PEPTIDES } = await import('@/lib/vip/peptides')
    const e = PEPTIDES[0]
    const page = html(await PeptidePage({ params: Promise.resolve({ slug: e.slug }) }))
    expect(page).toContain('Published studies')
    expect(page).toContain('What research has studied')
    expect(page).toContain('data-testid="ruo-line"')
  })

  it('publishing wording that reads like use instructions needs an explicit confirmation', async () => {
    as(admin)
    const body = { op: 'upsert', productId: product.id, overview: 'Take 250 mcg daily before bed.', background: '', researchAreas: [], references: [], published: true }
    const r = await post(synopsesApi, '/api/admin/vip/knowledge/synopses', body)
    expect(r.status).toBe(409)
    expect(r.body.compliance).toBeTruthy()
    // a draft with the same text saves (the check is on publishing)
    expect((await post(synopsesApi, '/api/admin/vip/knowledge/synopses', { ...body, published: false })).status).toBe(200)
    expect((await post(synopsesApi, '/api/admin/vip/knowledge/synopses', { ...body, complianceAck: true })).status).toBe(200)
    // bad references are refused, not silently dropped
    expect((await post(synopsesApi, '/api/admin/vip/knowledge/synopses', { ...body, published: false, references: [{ title: 'x', url: 'ftp://nope' }] })).status).toBe(400)
  })
})

describe('research topics: tier gating', () => {
  it('a Plus topic shows locked to Vital and open to Plus; drafts are hidden; search + tag filter', async () => {
    as(admin)
    const t = await post(topicsApi, '/api/admin/vip/knowledge/topics', {
      op: 'upsert',
      title: 'ZZ Sleep architecture',
      summary: 'ZZ what studies measure overnight',
      body: '# ZZ Heading\n\nZZ secret body **bold** <script>alert(1)</script>',
      tags: 'Sleep, Recovery',
      minTier: 'PLUS',
      published: true,
      productIds: [product.id],
    })
    expect(t.status).toBe(200)
    expect(t.body.slug).toBe('zz-sleep-architecture')
    await post(topicsApi, '/api/admin/vip/knowledge/topics', { op: 'upsert', title: 'ZZ Hidden draft', minTier: 'CLUB', published: false })

    as(club)
    const locked = html(await ResearchTopic({ params: Promise.resolve({ slug: 'zz-sleep-architecture' }) }))
    expect(locked).toContain('data-testid="topic-locked"')
    expect(locked).not.toContain('ZZ secret body')
    const idx = html(await ResearchIndex({ searchParams: Promise.resolve({}) }))
    expect(idx).toContain('ZZ Sleep architecture')
    expect(idx).not.toContain('ZZ Hidden draft')
    expect(html(await ResearchIndex({ searchParams: Promise.resolve({ tag: 'sleep' }) }))).toContain('ZZ Sleep architecture')
    expect(html(await ResearchIndex({ searchParams: Promise.resolve({ tag: 'nutrition' }) }))).not.toContain('ZZ Sleep architecture')
    expect(html(await ResearchIndex({ searchParams: Promise.resolve({ q: 'overnight' }) }))).toContain('ZZ Sleep architecture')

    as(plus)
    const open = html(await ResearchTopic({ params: Promise.resolve({ slug: 'zz-sleep-architecture' }) }))
    expect(open).toContain('ZZ secret body')
    expect(open).toContain('<strong>bold</strong>')
    expect(open).not.toContain('<script>')
    expect(open).toContain('ZZ Knowledge Compound') // linked product

    // the topic shows on the product's synopsis page
    expect(html(await PeptidePage({ params: Promise.resolve({ slug: product.slug }) }))).toContain('ZZ Sleep architecture')
  })
})

describe('video library: chunked upload, tier gating, HTTP Range', () => {
  const bytes = fakeMp4(10_000)
  let videoId = ''

  it('uploads in chunks to disk, refuses gaps, and checks the content', async () => {
    as(admin)
    // a gap in the offsets is refused
    const init = await post(uploadsApi, '/api/admin/vip/knowledge/uploads', { op: 'init', fileName: 'gap.mp4', sizeBytes: 100 })
    const gap = await chunkApi.PUT(
      new NextRequest(new URL(`/api/admin/vip/knowledge/uploads/${init.body.uploadId}?offset=50`, 'http://vitalityproject.global'), { method: 'PUT', body: new Uint8Array(10) }),
      params({ id: init.body.uploadId as string }),
    )
    expect(gap.status).toBe(409)
    expect((await post(uploadsApi, '/api/admin/vip/knowledge/uploads', { op: 'abort', uploadId: init.body.uploadId })).status).toBe(200)
    // too big / wrong extension
    expect((await post(uploadsApi, '/api/admin/vip/knowledge/uploads', { op: 'init', fileName: 'x.mp4', sizeBytes: 3 * 1024 ** 3 })).status).toBe(413)
    expect((await post(uploadsApi, '/api/admin/vip/knowledge/uploads', { op: 'init', fileName: 'x.exe', sizeBytes: 10 })).status).toBe(415)
    // not a video by content
    const bad = await uploadBytes(Buffer.from('%PDF-1.7 '.repeat(50)), 200, 'fake.mp4')
    expect(bad.complete.status).toBe(415)

    const ok = await uploadBytes(bytes, 3000)
    expect(ok.complete.status).toBe(200)
    expect((ok.complete.body.upload as { mimeType: string }).mimeType).toBe('video/mp4')
    expect(readdirSync(videoDir).some((f) => f.endsWith('.mp4'))).toBe(true)

    const v = await post(videosApi, '/api/admin/vip/knowledge/videos', {
      op: 'upsert',
      title: 'ZZ Recovery walk-through',
      description: 'ZZ a look at the research',
      source: 'FILE',
      uploadId: ok.uploadId,
      durationSeconds: 95,
      category: 'ZZ Explainers',
      tags: 'recovery',
      minTier: 'PREMIUM',
      published: true,
      productIds: [product.id],
    })
    expect(v.status).toBe(200)
    videoId = v.body.id as string
    expect(await prisma.knowledgeUpload.findUnique({ where: { id: ok.uploadId } })).toBeNull()
  })

  it('members below the level, non-members and signed-out visitors cannot stream; the level can', async () => {
    as(null)
    expect((await memberStream.GET(streamReq(videoId), params({ id: videoId }))).status).toBe(401)
    as(outsider)
    expect((await memberStream.GET(streamReq(videoId), params({ id: videoId }))).status).toBe(403)
    as(club)
    expect((await memberStream.GET(streamReq(videoId), params({ id: videoId }))).status).toBe(404)
    const page = html(await VideoPage({ params: Promise.resolve({ id: videoId }) }))
    expect(page).toContain('data-testid="knowledge-video-locked"')
    expect(page).not.toContain(`/api/vip/videos/${videoId}/stream`)
    as(premium)
    const full = await memberStream.GET(streamReq(videoId), params({ id: videoId }))
    expect(full.status).toBe(200)
    expect(full.headers.get('accept-ranges')).toBe('bytes')
    expect(full.headers.get('content-type')).toBe('video/mp4')
    expect(Buffer.from(await full.arrayBuffer()).equals(bytes)).toBe(true)
    const vp = html(await VideoPage({ params: Promise.resolve({ id: videoId }) }))
    expect(vp).toContain(`/api/vip/videos/${videoId}/stream`)
    expect(vp).toContain('ZZ Knowledge Compound')
  })

  it('answers Range requests with 206 + Content-Range, suffix ranges, 416 past the end, HEAD without a body', async () => {
    as(premium)
    const r = await memberStream.GET(streamReq(videoId, { range: 'bytes=100-199' }), params({ id: videoId }))
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe(`bytes 100-199/${bytes.length}`)
    expect(r.headers.get('content-length')).toBe('100')
    expect(Buffer.from(await r.arrayBuffer()).equals(bytes.subarray(100, 200))).toBe(true)

    const tail = await memberStream.GET(streamReq(videoId, { range: 'bytes=-10' }), params({ id: videoId }))
    expect(tail.status).toBe(206)
    expect(Buffer.from(await tail.arrayBuffer()).equals(bytes.subarray(bytes.length - 10))).toBe(true)

    const open = await memberStream.GET(streamReq(videoId, { range: `bytes=${bytes.length - 5}-` }), params({ id: videoId }))
    expect(open.status).toBe(206)
    expect((await open.arrayBuffer()).byteLength).toBe(5)

    const past = await memberStream.GET(streamReq(videoId, { range: `bytes=${bytes.length}-` }), params({ id: videoId }))
    expect(past.status).toBe(416)
    expect(past.headers.get('content-range')).toBe(`bytes */${bytes.length}`)

    // If-Range with a stale ETag → the whole file
    const stale = await memberStream.GET(streamReq(videoId, { range: 'bytes=0-9', 'if-range': '"stale"' }), params({ id: videoId }))
    expect(stale.status).toBe(200)

    const head = await memberStream.HEAD(streamReq(videoId, { range: 'bytes=0-9' }, 'HEAD'), params({ id: videoId }))
    expect(head.status).toBe(206)
    expect(head.headers.get('content-length')).toBe('10')

    // admin preview route also supports Range
    as(admin)
    const a = await adminStream.GET(streamReq(videoId, { range: 'bytes=0-3' }), params({ id: videoId }))
    expect(a.status).toBe(206)
  })

  it('a draft video streams to nobody but admins; the grid filters and shows it embedded on the product page', async () => {
    as(admin)
    const d = await post(videosApi, '/api/admin/vip/knowledge/videos', {
      op: 'upsert', id: videoId, title: 'ZZ Recovery walk-through', source: 'FILE', minTier: 'PREMIUM', published: false, productIds: [product.id],
    })
    expect(d.status).toBe(200)
    as(premium)
    expect((await memberStream.GET(streamReq(videoId), params({ id: videoId }))).status).toBe(404)
    as(admin)
    expect((await memberStream.GET(streamReq(videoId), params({ id: videoId }))).status).toBe(200)
    await post(videosApi, '/api/admin/vip/knowledge/videos', {
      op: 'upsert', id: videoId, title: 'ZZ Recovery walk-through', source: 'FILE', category: 'ZZ Explainers', minTier: 'PREMIUM', published: true, productIds: [product.id],
    })

    as(premium)
    expect(html(await VideosIndex({ searchParams: Promise.resolve({ c: 'ZZ Explainers' }) }))).toContain('ZZ Recovery walk-through')
    expect(html(await VideosIndex({ searchParams: Promise.resolve({ c: 'Nope' }) }))).not.toContain('ZZ Recovery walk-through')
    const pp = html(await PeptidePage({ params: Promise.resolve({ slug: product.slug }) }))
    expect(pp).toContain('data-testid="video-embeds"')
    expect(pp).toContain(`/api/vip/videos/${videoId}/stream`)
    as(club)
    const locked = html(await PeptidePage({ params: Promise.resolve({ slug: product.slug }) }))
    expect(locked).toContain('data-testid="knowledge-video-locked"')
    expect(locked).not.toContain(`/api/vip/videos/${videoId}/stream`)
  })

  it('an external link video embeds privately; deleting a file video removes the file and its links', async () => {
    as(admin)
    const ext = await post(videosApi, '/api/admin/vip/knowledge/videos', {
      op: 'upsert', title: 'ZZ Linked talk', source: 'URL', externalUrl: 'https://www.youtube.com/watch?v=abcdefghijk', minTier: 'CLUB', published: true,
    })
    expect(ext.status).toBe(200)
    as(club)
    expect(html(await VideoPage({ params: Promise.resolve({ id: ext.body.id as string }) }))).toContain('youtube-nocookie.com/embed/abcdefghijk')

    as(admin)
    const before = readdirSync(videoDir).filter((f) => f.endsWith('.mp4')).length
    expect((await post(videosApi, '/api/admin/vip/knowledge/videos', { op: 'delete', id: videoId })).status).toBe(200)
    expect(readdirSync(videoDir).filter((f) => f.endsWith('.mp4')).length).toBe(before - 1)
    expect(await prisma.knowledgeLink.count({ where: { sourceType: 'VIDEO', sourceId: videoId } })).toBe(0)
    expect(await prisma.auditLog.count({ where: { action: 'vip.knowledge.video.delete', entityId: videoId } })).toBe(1)
  })
})

describe('admin pages render for an admin', () => {
  it('synopses list + editor, topics list + editor, videos list + editor', async () => {
    as(admin)
    const list = html(await SynopsesAdmin({ searchParams: Promise.resolve({}) }))
    expect(list).toContain('ZZ Knowledge Compound')
    expect(html(await SynopsesAdmin({ searchParams: Promise.resolve({ s: 'missing' }) }))).not.toContain('ZZ Knowledge Compound')
    // Editors hold client forms (app router hooks): check they resolve, not their markup.
    expect(await SynopsisEditor({ params: Promise.resolve({ id: product.id }) })).toBeTruthy()
    expect(await TopicsAdmin()).toBeTruthy()
    const topic = await prisma.knowledgeTopic.findUniqueOrThrow({ where: { slug: 'zz-sleep-architecture' } })
    expect(await TopicEditor({ params: Promise.resolve({ id: topic.id }) })).toBeTruthy()
    expect(await VideosAdmin()).toBeTruthy()
    const v = await prisma.knowledgeVideo.findFirstOrThrow({ where: { title: 'ZZ Linked talk' } })
    expect(await VideoEditor({ params: Promise.resolve({ id: v.id }) })).toBeTruthy()
  })
})
