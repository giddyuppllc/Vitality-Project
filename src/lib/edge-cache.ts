/**
 * Cloudflare edge caching for public, session-independent HTML.
 *
 * The origin is one box in Germany and most shoppers are in the US, so every
 * page view used to cross the Atlantic twice. For a page that is the same for
 * every anonymous visitor, src/proxy.ts now adds
 *
 *   Cloudflare-CDN-Cache-Control: public, max-age=60, stale-while-revalidate=600, stale-if-error=86400
 *   Cache-Tag: vp-html
 *
 * Cloudflare-CDN-Cache-Control is read by Cloudflare only (never forwarded to
 * the browser, and it takes precedence over Cache-Control at the edge), so
 * browsers keep Next's `private, no-store` and never keep a page themselves.
 * Cloudflare caches HTML only when a Cache Rule makes it eligible. The rule
 * (Caching → Cache Rules, on each zone):
 *   When: (http.request.method in {"GET" "HEAD"}) and
 *         not starts_with(http.request.uri.path, "/api/") and
 *         not starts_with(http.request.uri.path, "/admin") and
 *         not http.cookie contains "next-auth.session-token"
 *   Then: Eligible for cache · Edge TTL "Use cache-control header if present,
 *         bypass cache if not" · Browser TTL "Respect origin" ·
 *         Status code TTL 500-599 → No store.
 * The cookie condition matters: a cached page is the anonymous one, and a
 * signed-in visitor must always reach the origin.
 * Every admin save that changes what these pages show purges the tag
 * (lib/cloudflare-purge purgeEdgeHtml), so max-age is only a backstop.
 *
 * A request is edge-cacheable only when ALL of these hold:
 *   - GET or HEAD, a full document (no RSC / router-prefetch request);
 *   - no next-auth session cookie (signed-in pages can differ: the product
 *     page's "Write a review", the clubhouse landing redirecting members);
 *   - the path is on the allow-list below (per site) and every query
 *     parameter is one the page reads (anything else — ?ref=, utm_… — goes to
 *     the origin, uncached).
 * Everything private — /admin, /account, /checkout, /cart, /auth, /api,
 * /wholesale, the clubhouse members' area — is never on the list, and gets
 * `Cloudflare-CDN-Cache-Control: no-store` whatever the CDN rules say, plus
 * `Cache-Control: private, no-store` on pages (API routes keep their own).
 *
 * Pure: imported by the proxy (edge bundle) and the tests. No Prisma here.
 */

export const EDGE_HTML_TAG = 'vp-html'
export const EDGE_CDN_HEADER = 'Cloudflare-CDN-Cache-Control'
export const EDGE_PUBLIC_VALUE = 'public, max-age=60, stale-while-revalidate=600, stale-if-error=86400'
export const EDGE_PRIVATE_VALUE = 'no-store'
export const PRIVATE_CACHE_CONTROL = 'private, no-store'

/** Store (.global) pages that render the same for every anonymous visitor. */
const STORE_PUBLIC: RegExp[] = [
  /^\/$/,
  /^\/products$/,
  /^\/products\/[^/]+$/, // NOT /products/<slug>/review
  /^\/shop$/,
  /^\/shop\/[^/]+$/,
  /^\/stacks$/,
  /^\/stacks\/[^/]+$/,
  /^\/coa$/,
  /^\/learn(?:\/[^/]+){1,2}$/,
  /^\/membership$/,
  /^\/blog$/,
  /^\/blog\/[^/]+$/,
  /^\/(?:about|faq|shipping|privacy|terms|contact|research)$/,
  /^\/(?:what-are-peptides|how-peptides-work|bioactive-peptides|peptide-signaling-explained|peptides-benefits|peptides-legality|peptides-safety|synthetic-vs-natural-peptides)$/,
]

/** Clubhouse (.vip) pages a visitor sees signed out. */
const VIP_PUBLIC: RegExp[] = [/^\/$/, /^\/research-hygiene$/, /^\/research-hygiene\/[^/]+$/, /^\/guidelines$/, /^\/privacy$/]

/** Query parameters the public pages read (/products, /coa, /blog). */
const ALLOWED_QUERY = new Set(['category', 'sort', 'search', 'q', 'page'])

/** Never cached anywhere, on either site. */
const PRIVATE_PREFIXES = [
  '/admin',
  '/account',
  '/checkout',
  '/cart',
  '/auth',
  '/api',
  '/wholesale',
  '/affiliate',
  '/business',
  '/kiosk',
  '/k/',
  '/join',
  '/r/',
  '/ref/',
  '/signin',
  '/verify',
  '/suspended',
  '/unsubscribed',
]

export type EdgeSite = 'global' | 'vip'

export interface EdgeRequest {
  method: string
  pathname: string
  searchParams: URLSearchParams
  /** Request header lookup (case-insensitive, as Headers.get). */
  header: (name: string) => string | null
  /** Names of the cookies on the request. */
  cookieNames: string[]
}

/** next-auth's session cookie, either prefix, including chunked `.0`/`.1` parts. */
export function hasSessionCookie(cookieNames: string[]): boolean {
  return cookieNames.some((n) => /^(?:__Secure-|__Host-)?next-auth\.session-token(?:\.\d+)?$/.test(n))
}

export function isPrivatePath(pathname: string): boolean {
  return PRIVATE_PREFIXES.some((p) => (p.endsWith('/') ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)))
}

/** Is this an RSC / client-router request rather than a full document? */
export function isRscRequest(req: Pick<EdgeRequest, 'header' | 'searchParams'>): boolean {
  return (
    req.searchParams.has('_rsc') ||
    req.header('rsc') !== null ||
    req.header('next-router-prefetch') !== null ||
    req.header('next-router-state-tree') !== null ||
    req.header('next-router-segment-prefetch') !== null
  )
}

export type EdgeDecision = 'public' | 'private' | 'default' | 'asset'

/** A file (icon, manifest, robots.txt, sitemap.xml, images): its route sets its own caching. */
const isAssetPath = (pathname: string) => /\.[a-z0-9]{2,12}$/i.test(pathname)

/**
 * 'public'  → may be kept at the edge (EDGE_PUBLIC_VALUE).
 * 'private' → must never be kept by any cache (EDGE_PRIVATE_VALUE + private Cache-Control).
 * 'default' → any other page: never kept at the edge; the page's own headers stand.
 * 'asset'   → a file outside the private areas: headers left exactly as the route sets them.
 */
export function edgeCacheDecision(site: EdgeSite, req: EdgeRequest): EdgeDecision {
  if (isPrivatePath(req.pathname)) return 'private'
  if (isAssetPath(req.pathname)) return 'asset'
  // The clubhouse is private except its signed-out pages.
  const allow = site === 'vip' ? VIP_PUBLIC : STORE_PUBLIC
  const listed = allow.some((re) => re.test(req.pathname))
  if (site === 'vip' && !listed) return 'private'
  if (!listed) return 'default'
  if (req.method !== 'GET' && req.method !== 'HEAD') return 'default'
  if (isRscRequest(req)) return 'default'
  if (hasSessionCookie(req.cookieNames)) return 'default'
  for (const key of req.searchParams.keys()) if (!ALLOWED_QUERY.has(key)) return 'default'
  return 'public'
}

/**
 * Apply a decision to response headers (mutates `headers`). A header set here
 * replaces the one the page/route sets, so API routes keep their own
 * Cache-Control (some allow private browser caching, e.g. member photos) and
 * get only the edge no-store.
 */
export function applyEdgeHeaders(site: EdgeSite, decision: EdgeDecision, headers: Headers, pathname = ''): void {
  if (decision === 'asset') return
  if (decision === 'public') {
    headers.set(EDGE_CDN_HEADER, EDGE_PUBLIC_VALUE)
    headers.set('Cache-Tag', `${EDGE_HTML_TAG},${EDGE_HTML_TAG}-${site}`)
    return
  }
  headers.set(EDGE_CDN_HEADER, EDGE_PRIVATE_VALUE)
  if (decision === 'private' && !pathname.startsWith('/api/') && !headers.has('Cache-Control')) {
    headers.set('Cache-Control', PRIVATE_CACHE_CONTROL)
  }
}
