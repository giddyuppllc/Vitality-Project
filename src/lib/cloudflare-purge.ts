/**
 * Cloudflare edge-cache purge.
 *
 * When an admin saves a product (status, price, name, image, …), we call
 * this helper with the product's slug. Cloudflare immediately drops its
 * cached HTML for that product's listing + detail URLs at every edge
 * worldwide. The next visitor anywhere gets fresh HTML from our server.
 *
 * Requires env vars on Hetzner:
 *   CLOUDFLARE_API_TOKEN   — API token with "Zone.Cache Purge" perm only
 *   CLOUDFLARE_ZONE_ID     — the zone id for vitalityproject.global
 *
 * If either env var is missing, this function is a silent no-op — admin
 * saves still work, but the edge will eventually flush on its own TTL.
 * That keeps local dev + half-configured prod from breaking.
 *
 * Fire-and-forget. We never block an admin save on the purge call. If
 * the purge fails (network blip, Cloudflare 5xx), we log and move on.
 */

export type PurgeResult = {
  attempted: boolean
  ok: boolean
  status?: number
  error?: string
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'

/**
 * Build the list of URLs that should be flushed when a product changes.
 * Includes the product detail page + the storefront listing + any obvious
 * category page (admin-supplied) the product appears on.
 */
export function urlsForProduct(opts: {
  slug: string
  categorySlug?: string | null
}): string[] {
  const urls = [
    `${APP_URL}/products`,
    `${APP_URL}/products/${opts.slug}`,
  ]
  if (opts.categorySlug) {
    urls.push(`${APP_URL}/products?category=${encodeURIComponent(opts.categorySlug)}`)
  }
  return urls
}

/**
 * Purge by URL list. Cloudflare's free plan accepts up to 30 URLs per
 * call; 1,200 calls per 5-min window per zone. We're nowhere near either
 * limit at this site's edit frequency.
 *
 * Docs: https://developers.cloudflare.com/api/operations/zone-purge
 */
export async function purgeCloudflareCache(urls: string[]): Promise<PurgeResult> {
  const token = process.env.CLOUDFLARE_API_TOKEN
  const zoneId = process.env.CLOUDFLARE_ZONE_ID
  if (!token || !zoneId) {
    return { attempted: false, ok: false, error: 'CLOUDFLARE_API_TOKEN or CLOUDFLARE_ZONE_ID not set' }
  }
  if (urls.length === 0) {
    return { attempted: false, ok: true }
  }
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files: urls.slice(0, 30) }),
        signal: AbortSignal.timeout(4000),
      },
    )
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      console.error('[cloudflare-purge] HTTP', res.status, data)
      return { attempted: true, ok: false, status: res.status, error: JSON.stringify(data).slice(0, 300) }
    }
    return { attempted: true, ok: true, status: res.status }
  } catch (err) {
    console.error('[cloudflare-purge] fetch failed:', err)
    return {
      attempted: true,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Convenience: purge the URLs derived from a product's slug. Caller
 * passes the slug only; we build the URL list internally.
 */
export async function purgeProductCache(opts: {
  slug: string
  categorySlug?: string | null
}): Promise<PurgeResult> {
  return purgeCloudflareCache(urlsForProduct(opts))
}

// ─── Whole-site HTML (edge-cached pages, lib/edge-cache.ts) ──────────────────

const VIP_URL = process.env.NEXT_PUBLIC_VIP_URL || 'https://vitalityproject.vip'
const EDGE_HTML_TAG = 'vp-html' // = lib/edge-cache EDGE_HTML_TAG (kept import-free for the edge bundle)
const EDGE_PURGE_DEBOUNCE_MS = 1500

export interface EdgePurgeStatus {
  at: string
  ok: boolean
  reasons: string[]
  detail: string
}

interface EdgePurgeState {
  timer: ReturnType<typeof setTimeout> | null
  reasons: Set<string>
  last: EdgePurgeStatus | null
}

const gp = globalThis as unknown as { __vpEdgePurge?: EdgePurgeState }
const purgeState: EdgePurgeState = (gp.__vpEdgePurge ??= { timer: null, reasons: new Set(), last: null })

/** The zones to purge: the store's, and the clubhouse's when it has its own (CLOUDFLARE_ZONE_ID_VIP). */
function edgeZones(): Array<{ zoneId: string; fallbackUrls: string[] }> {
  const out: Array<{ zoneId: string; fallbackUrls: string[] }> = []
  const store = process.env.CLOUDFLARE_ZONE_ID
  const vip = process.env.CLOUDFLARE_ZONE_ID_VIP
  if (store) {
    out.push({
      zoneId: store,
      fallbackUrls: ['/', '/products', '/shop', '/stacks', '/coa', '/membership', '/blog'].map((p) => `${APP_URL}${p}`),
    })
  }
  if (vip && vip !== store) out.push({ zoneId: vip, fallbackUrls: [`${VIP_URL}/`] })
  return out
}

async function purgeZone(zoneId: string, body: Record<string, unknown>): Promise<{ ok: boolean; detail: string }> {
  const token = process.env.CLOUDFLARE_API_TOKEN
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, detail: res.ok ? `HTTP ${res.status}` : `HTTP ${res.status} ${JSON.stringify(data).slice(0, 200)}` }
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Drop every edge-cached page (Cache-Tag vp-html) now. Falls back to purging
 * the main listing URLs when the zone refuses tag purges. Never throws.
 */
export async function purgeEdgeHtmlNow(reasons: string[] = []): Promise<EdgePurgeStatus | null> {
  const zones = edgeZones()
  if (!process.env.CLOUDFLARE_API_TOKEN || zones.length === 0) return null
  const parts: string[] = []
  let ok = true
  for (const z of zones) {
    const byTag = await purgeZone(z.zoneId, { tags: [EDGE_HTML_TAG] })
    if (byTag.ok) {
      parts.push(`tag ${byTag.detail}`)
      continue
    }
    const byUrl = await purgeZone(z.zoneId, { files: z.fallbackUrls })
    parts.push(`tag ${byTag.detail}; urls ${byUrl.detail}`)
    if (!byUrl.ok) ok = false
  }
  const status = { at: new Date().toISOString(), ok, reasons, detail: parts.join(' | ') }
  purgeState.last = status
  if (!ok) console.error('[cloudflare-purge] edge HTML purge failed:', status.detail)
  return status
}

/**
 * Schedule an edge purge of the public pages after a save that changes what
 * they show (catalogue, settings, tier names/prices). Debounced, so a bulk
 * edit purges once. A no-op without CLOUDFLARE_API_TOKEN + CLOUDFLARE_ZONE_ID
 * (pages then refresh at the edge within their 60 s max-age).
 */
export function purgeEdgeHtml(reason: string): void {
  if (process.env.NODE_ENV === 'test' || process.env.NEXT_PHASE === 'phase-production-build') return
  if (!process.env.CLOUDFLARE_API_TOKEN || edgeZones().length === 0) return
  purgeState.reasons.add(reason)
  if (purgeState.timer) return
  purgeState.timer = setTimeout(() => {
    purgeState.timer = null
    const reasons = [...purgeState.reasons]
    purgeState.reasons.clear()
    void purgeEdgeHtmlNow(reasons)
  }, EDGE_PURGE_DEBOUNCE_MS)
  ;(purgeState.timer as { unref?: () => void }).unref?.()
}

/** Last edge purge outcome in this process (admin System health). */
export function lastEdgePurge(): EdgePurgeStatus | null {
  return purgeState.last
}
