import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { prisma } from '@/lib/prisma'
import { scanContent } from '@/lib/community-compliance'

/**
 * Link previews for posts: the title, description and site name of the first
 * ordinary link in a post (YouTube / Vimeo already embed), cached in
 * vip_link_previews.
 *
 * Fetched by the server, so it is built against server-side request forgery:
 *   • https only, default port, no user:pass@, no IP-literal hosts;
 *   • every address the name resolves to must be public — enforced in the
 *     socket's own DNS lookup, so a rebinding answer between check and connect
 *     can't reach a private address;
 *   • at most 3 redirects, each re-checked the same way;
 *   • 4 s per request, 256 KB read, text/html only.
 * No remote images are stored or shown (members' browsers never call out to
 * the linked site), and the preview text goes through the same content
 * filter as member text: anything it would block is not shown.
 */

const MAX_BYTES = 256 * 1024
const TIMEOUT_MS = 4000
const MAX_REDIRECTS = 3
const REFRESH_MS = 7 * 86400e3
const URL_RE = /\bhttps:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/i
const EMBED_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/i

export interface LinkPreview {
  url: string
  host: string
  title: string
  description: string | null
  siteName: string | null
}

/** The first link in a post that should get a preview (not a video embed). */
export function previewUrlOf(body: string): string | null {
  for (const m of body.matchAll(new RegExp(URL_RE.source, 'gi'))) {
    const u = safeUrl(m[0])
    if (u && !EMBED_HOSTS.test(u.hostname)) return u.toString()
  }
  return null
}

export function safeUrl(raw: string): URL | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password) return null
  if (u.port && u.port !== '443') return null
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (!host || isIP(host) || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.')) return null
  u.hash = ''
  return u
}

/** Is this resolved address on the public internet? */
export function isPublicAddress(address: string): boolean {
  const v = isIP(address)
  if (v === 4) {
    const [a, b] = address.split('.').map(Number)
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a === 192 && b === 0) return false
    if (a === 198 && (b === 18 || b === 19)) return false
    return true
  }
  if (v === 6) {
    const x = address.toLowerCase()
    if (x === '::' || x === '::1') return false
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x)
    if (mapped) return isPublicAddress(mapped[1])
    if (/^(fc|fd)/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff')) return false
    return true
  }
  return false
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void

/** DNS lookup for the socket itself: refuses if ANY answer is not public. */
function safeLookup(hostname: string, options: object, cb: LookupCb): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err, '')
    const list = addresses as LookupAddress[]
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      return cb(Object.assign(new Error('blocked address'), { code: 'EBLOCKED' }), '')
    }
    if ((options as { all?: boolean }).all) return cb(null, list)
    cb(null, list[0].address, list[0].family)
  })
}

function getOnce(url: URL): Promise<{ status: number; location?: string; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: 'GET',
        lookup: safeLookup as never,
        timeout: TIMEOUT_MS,
        headers: { 'User-Agent': 'VitalityClubhouseLinkPreview/1.0', Accept: 'text/html', 'Accept-Language': 'en' },
      },
      (res) => {
        const status = res.statusCode ?? 0
        const type = String(res.headers['content-type'] ?? '')
        if (status >= 300 && status < 400) {
          res.resume()
          return resolve({ status, location: String(res.headers.location ?? ''), type, body: '' })
        }
        if (status !== 200 || !/text\/html|application\/xhtml/i.test(type)) {
          res.resume()
          return resolve({ status, type, body: '' })
        }
        let size = 0
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => {
          size += c.length
          chunks.push(c)
          if (size >= MAX_BYTES) res.destroy()
        })
        const done = () => resolve({ status, type, body: Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8') })
        res.on('end', done)
        res.on('close', done)
        res.on('error', done)
      },
    )
    const timer = setTimeout(() => req.destroy(new Error('timeout')), TIMEOUT_MS)
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    req.on('close', () => clearTimeout(timer))
    req.end()
  })
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' }
function decode(s: string): string {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ''
      }
      return ENT[e.toLowerCase()] ?? m
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function meta(html: string, names: string[]): string | null {
  for (const n of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*>`, 'i')
    const tag = re.exec(html)?.[0]
    const content = tag ? /content=["']([^"']*)["']/i.exec(tag)?.[1] : null
    if (content) return decode(content)
  }
  return null
}

/** Title / description / site from an HTML document (exported for tests). */
export function parsePreview(html: string): { title: string | null; description: string | null; siteName: string | null } {
  const head = html.slice(0, MAX_BYTES)
  const title = meta(head, ['og:title', 'twitter:title']) ?? (/<title[^>]*>([^<]{1,300})<\/title>/i.exec(head)?.[1] ? decode(/<title[^>]*>([^<]{1,300})<\/title>/i.exec(head)![1]) : null)
  const description = meta(head, ['og:description', 'twitter:description', 'description'])
  const siteName = meta(head, ['og:site_name'])
  return {
    title: title ? title.slice(0, 140) : null,
    description: description ? description.slice(0, 280) : null,
    siteName: siteName ? siteName.slice(0, 60) : null,
  }
}

/** Fetch a page through the SSRF guards (redirects re-checked) and parse it; null when nothing usable. */
export async function fetchPreviewDocument(start: URL): Promise<ReturnType<typeof parsePreview> | null> {
  let current = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const page = await getOnce(current)
    if (page.status >= 300 && page.status < 400 && page.location) {
      const next = safeUrl(new URL(page.location, current).toString())
      if (!next) return null
      current = next
      continue
    }
    return page.body ? parsePreview(page.body) : null
  }
  return null
}

/** Fetch and cache a preview. Never throws; FAILED rows aren't retried for a week. */
export async function ensureLinkPreview(rawUrl: string): Promise<void> {
  // The test suite never reaches the network.
  if (process.env.NODE_ENV === 'test' && !process.env.VIP_LINK_PREVIEW_NETWORK) return
  const start = safeUrl(rawUrl)
  if (!start) return
  const url = start.toString()
  try {
    const cached = await prisma.vipLinkPreview.findUnique({ where: { url }, select: { fetchedAt: true } })
    if (cached && Date.now() - cached.fetchedAt.getTime() < REFRESH_MS) return
    const parsed = await fetchPreviewDocument(start)
    const blocked = parsed ? scanContent(parsed.title, parsed.description, parsed.siteName).action === 'block' : true
    const ok = !!parsed?.title && !blocked
    const data = ok
      ? { status: 'OK', title: parsed!.title, description: parsed!.description, siteName: parsed!.siteName, fetchedAt: new Date() }
      : { status: 'FAILED', title: null, description: null, siteName: null, fetchedAt: new Date() }
    await prisma.vipLinkPreview.upsert({ where: { url }, create: { url, ...data }, update: data })
  } catch {
    await prisma.vipLinkPreview
      .upsert({ where: { url }, create: { url, status: 'FAILED', fetchedAt: new Date() }, update: { status: 'FAILED', fetchedAt: new Date() } })
      .catch(() => {})
  }
}

/** Cached previews for a page of posts (one query). */
export async function previewsFor(bodies: Array<{ id: string; body: string }>): Promise<Map<string, LinkPreview>> {
  const out = new Map<string, LinkPreview>()
  const urls = new Map<string, string>()
  for (const b of bodies) {
    const u = previewUrlOf(b.body)
    if (u) urls.set(b.id, u)
  }
  if (!urls.size) return out
  const rows = await prisma.vipLinkPreview.findMany({ where: { url: { in: [...new Set(urls.values())] }, status: 'OK' } })
  const byUrl = new Map(rows.map((r) => [r.url, r]))
  for (const [id, u] of urls) {
    const r = byUrl.get(u)
    if (r?.title) out.set(id, { url: u, host: new URL(u).hostname.replace(/^www\./, ''), title: r.title, description: r.description, siteName: r.siteName })
  }
  return out
}
