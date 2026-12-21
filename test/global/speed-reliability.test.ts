import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { cached, clearDataCache, dataCacheStats, invalidateTags, registerWarmer, setDataCacheEnabled } from '@/lib/data-cache'
import {
  EDGE_CDN_HEADER,
  EDGE_PUBLIC_VALUE,
  edgeCacheDecision,
  hasSessionCookie,
  type EdgeRequest,
  type EdgeSite,
} from '@/lib/edge-cache'
import { proxy } from '@/proxy'
import { loadMaintenance } from '@/lib/maintenance'
import { getFeaturedProducts, getProductDetail, getProductList, getProductsBySlugs, getShopCategoryCards } from '@/lib/catalog'
import { getVipLandingData } from '@/lib/vip/landing-data'
import { cleanPath, errorFingerprint, recordServerError, resetServerErrorThrottle } from '@/lib/server-errors'
import { alertOverdueCrons, cronStatuses, type CronRunLite } from '@/lib/system-health'
import { getNotificationDef } from '@/lib/notify/catalog'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ─── stale-while-revalidate ───────────────────────────────────────────────

describe('data cache — stale-while-revalidate (no visitor waits on an aged entry)', () => {
  beforeEach(() => {
    setDataCacheEnabled(true)
    clearDataCache()
  })
  afterAll(() => setDataCacheEnabled(null))

  it('after the TTL the last value is served at once and ONE background load refreshes it', async () => {
    let n = 0
    const load = async () => {
      await sleep(20)
      return ++n
    }
    expect(await cached('swr1', ['s1'], 1, load, { staleMs: 60_000 })).toBe(1)
    await sleep(5)
    // Aged: both callers get the old value immediately; one refresh starts.
    const [a, b] = await Promise.all([
      cached('swr1', ['s1'], 1, load, { staleMs: 60_000 }),
      cached('swr1', ['s1'], 1, load, { staleMs: 60_000 }),
    ])
    expect([a, b]).toEqual([1, 1])
    await sleep(40)
    expect(n).toBe(2)
    expect(await cached('swr1', ['s1'], 60_000, load, { staleMs: 60_000 })).toBe(2)
    expect(dataCacheStats().stale).toBeGreaterThanOrEqual(2)
  })

  it('an invalidated entry is NEVER served stale, whatever staleMs says', async () => {
    let n = 0
    await cached('swr2', ['s2'], 60_000, async () => ++n, { staleMs: 60_000 })
    invalidateTags('s2')
    expect(await cached('swr2', ['s2'], 60_000, async () => ++n, { staleMs: 60_000 })).toBe(2)
  })

  it('past the stale window the read waits for fresh data', async () => {
    let n = 0
    await cached('swr3', ['s3'], 1, async () => ++n, { staleMs: 1 })
    await sleep(10)
    expect(await cached('swr3', ['s3'], 1, async () => ++n, { staleMs: 1 })).toBe(2)
  })

  it('a failed background refresh keeps serving the last value (database blip)', async () => {
    await cached('swr4', ['s4'], 1, async () => 'good', { staleMs: 60_000 })
    await sleep(5)
    const failing = async (): Promise<string> => {
      throw new Error('db down')
    }
    expect(await cached('swr4', ['s4'], 1, failing, { staleMs: 60_000 })).toBe('good')
    await sleep(10)
    expect(await cached('swr4', ['s4'], 1, failing, { staleMs: 60_000 })).toBe('good')
    expect(dataCacheStats().refreshErrors).toBeGreaterThanOrEqual(1)
  })

  it('a refresh that raced a write is not kept', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    await cached('swr5', ['s5'], 1, async () => 'v1', { staleMs: 60_000 })
    await sleep(5)
    expect(
      await cached(
        'swr5',
        ['s5'],
        1,
        async () => {
          await gate
          return 'raced'
        },
        { staleMs: 60_000 },
      ),
    ).toBe('v1')
    invalidateTags('s5')
    release()
    await sleep(5)
    expect(await cached('swr5', ['s5'], 60_000, async () => 'fresh', { staleMs: 60_000 })).toBe('fresh')
  })

  it('invalidating a tag re-fills it in the background through its warmer', async () => {
    let warmed = 0
    registerWarmer('s6', 'test-warmer', async () => {
      warmed++
      return cached('swr6', ['s6'], 60_000, async () => 'warm')
    })
    invalidateTags('s6')
    invalidateTags('s6') // debounced: one reload for a burst of saves
    await sleep(400)
    expect(warmed).toBe(1)
    let loads = 0
    expect(await cached('swr6', ['s6'], 60_000, async () => (loads++, 'cold'))).toBe('warm')
    expect(loads).toBe(0)
  })
})

// ─── Cloudflare edge caching ──────────────────────────────────────────────

function edgeReq(pathname: string, opts: { method?: string; headers?: Record<string, string>; cookies?: string[] } = {}): EdgeRequest {
  const url = new URL(pathname, 'http://x')
  const h = new Headers(opts.headers ?? {})
  return {
    method: opts.method ?? 'GET',
    pathname: url.pathname,
    searchParams: url.searchParams,
    header: (n) => h.get(n),
    cookieNames: opts.cookies ?? [],
  }
}
const decide = (site: EdgeSite, p: string, o?: Parameters<typeof edgeReq>[1]) => edgeCacheDecision(site, edgeReq(p, o))

describe('edge cache decision', () => {
  it('public store pages are edge-cacheable for anonymous visitors', () => {
    for (const p of ['/', '/products', '/products/bpc-157', '/products?category=x&sort=price-asc', '/shop', '/shop/longevity', '/coa', '/coa?q=bpc', '/learn/research-hygiene', '/learn/research-hygiene/storage', '/membership', '/stacks', '/blog', '/blog/a-post', '/faq', '/what-are-peptides']) {
      expect(decide('global', p), p).toBe('public')
    }
    for (const p of ['/', '/research-hygiene', '/research-hygiene/storage', '/guidelines', '/privacy']) expect(decide('vip', p), p).toBe('public')
  })

  it('admin, account, checkout, cart, auth, API and wholesale are private on both sites', () => {
    for (const site of ['global', 'vip'] as const) {
      for (const p of ['/admin', '/admin/orders', '/account', '/account/orders/1', '/checkout', '/checkout/confirmation', '/cart', '/auth/login', '/api/health', '/api/checkout', '/api/membership/pricing', '/api/admin/products', '/wholesale', '/wholesale/portal']) {
        expect(decide(site, p), `${site}${p}`).toBe('private')
      }
    }
  })

  it('the clubhouse members area is private', () => {
    for (const p of ['/feed', '/dashboard', '/messages', '/profile/x', '/vip/feed', '/signin']) expect(decide('vip', p), p).toBe('private')
  })

  it('a signed-in visitor, an RSC request, a POST or an unknown query parameter is never edge-cached', () => {
    expect(decide('global', '/products/bpc-157', { cookies: ['next-auth.session-token'] })).toBe('default')
    expect(decide('global', '/', { cookies: ['__Secure-next-auth.session-token'] })).toBe('default')
    expect(decide('global', '/', { cookies: ['__Secure-next-auth.session-token.0'] })).toBe('default')
    expect(decide('vip', '/', { cookies: ['__Secure-next-auth.session-token'] })).toBe('default')
    expect(decide('global', '/', { cookies: ['aff_code', 'session_id', 'vp_cart'] })).toBe('public')
    expect(decide('global', '/products', { headers: { rsc: '1' } })).toBe('default')
    expect(decide('global', '/products?_rsc=abc')).toBe('default')
    expect(decide('global', '/products', { headers: { 'next-router-prefetch': '1' } })).toBe('default')
    expect(decide('global', '/products', { method: 'POST' })).toBe('default')
    expect(decide('global', '/products?ref=abc')).toBe('default')
    expect(decide('global', '/?utm_source=x')).toBe('default')
    expect(decide('global', '/products/bpc-157/review')).toBe('default')
  })

  it('files keep the headers their route sets', () => {
    expect(decide('global', '/robots.txt')).toBe('asset')
    expect(decide('vip', '/manifest.webmanifest')).toBe('asset')
    expect(decide('global', '/images/products/x.png')).toBe('asset')
  })

  it('recognises the session cookie in all its forms only', () => {
    expect(hasSessionCookie(['next-auth.session-token'])).toBe(true)
    expect(hasSessionCookie(['next-auth.session-token.1'])).toBe(true)
    expect(hasSessionCookie(['next-auth.csrf-token', 'next-auth.callback-url'])).toBe(false)
  })
})

describe('proxy — the headers Cloudflare sees', () => {
  beforeAll(async () => {
    await loadMaintenance()
  })
  const call = async (host: string, pathname: string, headers: Record<string, string> = {}) =>
    proxy(new NextRequest(new URL(pathname, `http://${host}`), { headers: { host, ...headers } }))

  it('public store pages carry the edge header and the purge tag', async () => {
    for (const p of ['/', '/products', '/products/bpc-157', '/shop', '/coa', '/membership']) {
      const res = await call('vitalityproject.global', p)
      expect(res.headers.get(EDGE_CDN_HEADER), p).toBe(EDGE_PUBLIC_VALUE)
      expect(res.headers.get('Cache-Tag'), p).toContain('vp-html')
    }
  })

  it('admin, account, checkout, cart and API responses are private / no-store', async () => {
    for (const p of ['/admin', '/admin/orders', '/account', '/account/orders', '/checkout', '/cart', '/api/checkout', '/api/account/settings', '/api/admin/products', '/api/membership/pricing', '/api/health']) {
      const res = await call('vitalityproject.global', p)
      expect(res.headers.get(EDGE_CDN_HEADER), p).toBe('no-store')
      expect(res.headers.get('Cache-Tag'), p).toBeNull()
      if (!p.startsWith('/api/')) expect(res.headers.get('Cache-Control'), p).toMatch(/no-store/)
    }
  })

  it('a signed-in shopper is never served from or stored at the edge', async () => {
    const res = await call('vitalityproject.global', '/products/bpc-157', { cookie: 'next-auth.session-token=abc' })
    expect(res.headers.get(EDGE_CDN_HEADER)).toBe('no-store')
  })

  it('clubhouse: the landing is public, the members area is private', async () => {
    const vipHost = process.env.VIP_HOST || 'vitalityproject.vip'
    expect((await call(vipHost, '/')).headers.get(EDGE_CDN_HEADER)).toBe(EDGE_PUBLIC_VALUE)
    for (const p of ['/feed', '/dashboard', '/messages']) {
      const res = await call(vipHost, p)
      expect(res.headers.get(EDGE_CDN_HEADER), p).toBe('no-store')
      expect(res.headers.get('Cache-Control'), p).toMatch(/private, no-store/)
    }
  })
})

// ─── no cost of goods in cached / public data ─────────────────────────────

describe('cached and public responses contain no cost fields', () => {
  let slug: string
  beforeAll(async () => {
    setDataCacheEnabled(true)
    clearDataCache()
    slug = `zz-speed-${uniq()}`
    const cat = await prisma.category.create({ data: { name: `ZZ Speed ${slug}`, slug: `zz-speed-cat-${uniq()}` } })
    await prisma.product.create({
      data: {
        name: `ZZ Speed ${slug}`,
        slug,
        description: 'zz',
        price: 9100,
        cost: 4321,
        featured: true,
        status: 'ACTIVE',
        categoryId: cat.id,
        variants: { create: [{ name: '5 mg', price: 9100, inventory: 3 }] },
      },
    })
  })
  afterAll(() => setDataCacheEnabled(null))

  it('no catalogue entry, page shape or clubhouse landing entry carries cost / economics', async () => {
    const out = JSON.stringify([
      await getProductDetail(slug),
      await getProductList({}),
      await getFeaturedProducts(),
      await getShopCategoryCards(),
      await getProductsBySlugs([slug]),
      await getVipLandingData(),
    ])
    expect(out).toContain(slug)
    expect(out).not.toMatch(/"cost"|supplierCost|wholesalePrice|economics|4321/i)
  })

  it('/shop counts come from the catalogue: only categories with an active product', async () => {
    const cards = await getShopCategoryCards()
    const mine = cards.find((c) => c.name === `ZZ Speed ${slug}`)
    expect(mine?.productCount).toBe(1)
    const counted = await prisma.category.findMany({
      where: { products: { some: { status: 'ACTIVE' } } },
      include: { _count: { select: { products: { where: { status: 'ACTIVE' } } } } },
      orderBy: { name: 'asc' },
    })
    expect(cards.map((c) => [c.slug, c.productCount])).toEqual(counted.map((c) => [c.slug, c._count.products]))
  })
})

// ─── server error log ─────────────────────────────────────────────────────

describe('server error log', () => {
  beforeEach(() => resetServerErrorThrottle())

  it('groups repeats of one error into one row with a count; keeps the path, never the query', async () => {
    const msg = `ZZ speed test failure ${uniq()}`
    await recordServerError({ source: 'request', error: new Error(msg), path: '/products/x?token=secret', method: 'GET' })
    resetServerErrorThrottle()
    await recordServerError({ source: 'request', error: new Error(msg), path: '/products/x?token=other', method: 'GET' })
    const rows = await prisma.serverError.findMany({ where: { message: { contains: msg } } })
    expect(rows).toHaveLength(1)
    expect(rows[0].count).toBe(2)
    expect(rows[0].path).toBe('/products/x')
    expect(JSON.stringify(rows)).not.toContain('secret')
  })

  it('throttles writes for a burst of the same error but still counts them', async () => {
    const msg = `ZZ burst ${uniq()}`
    for (let i = 0; i < 5; i++) await recordServerError({ source: 'background', error: new Error(msg) })
    expect((await prisma.serverError.findFirstOrThrow({ where: { message: { contains: msg } } })).count).toBe(1)
    resetServerErrorThrottle() // next write (a later window) carries nothing over after a reset
    await recordServerError({ source: 'background', error: new Error(msg) })
    expect((await prisma.serverError.findFirstOrThrow({ where: { message: { contains: msg } } })).count).toBe(2)
  })

  it('fingerprints ignore ids and numbers that vary per occurrence', () => {
    const a = errorFingerprint('request', 'Order 123 for zz-a@example.invalid not found')
    const b = errorFingerprint('request', 'Order 987 for zz-b@example.invalid not found')
    expect(a).toBe(b)
    expect(errorFingerprint('cron', 'Order 1 not found')).not.toBe(errorFingerprint('request', 'Order 1 not found'))
    expect(cleanPath('/a/b?x=1#y')).toBe('/a/b')
  })
})

// ─── scheduled jobs: status + overdue alert ───────────────────────────────

describe('scheduled jobs — status and the overdue alert', () => {
  const now = new Date('2026-12-21T12:00:00Z')
  const run = (job: string, minutesAgo: number, status = 'OK', id = uniq()): CronRunLite => {
    const startedAt = new Date(now.getTime() - minutesAgo * 60_000)
    return { id, job, startedAt, finishedAt: startedAt, durationMs: 10, status, result: null }
  }
  const jobs = [{ name: 'ZZ Hourly', endpoint: '/api/cron/zz', intervalMinutes: 60, schedule: 'Hourly' }]

  it('healthy / failed / overdue / never — overdue at twice the interval', () => {
    expect(cronStatuses([run('ZZ Hourly', 30)], now, jobs)[0].state).toBe('healthy')
    expect(cronStatuses([run('ZZ Hourly', 30, 'FAILED'), run('ZZ Hourly', 90)], now, jobs)[0].state).toBe('failed')
    expect(cronStatuses([run('ZZ Hourly', 119)], now, jobs)[0].state).toBe('healthy')
    expect(cronStatuses([run('ZZ Hourly', 121)], now, jobs)[0].state).toBe('overdue')
    expect(cronStatuses([], now, jobs)[0].state).toBe('never')
    // A dry run shows as the last run but is not a success.
    const s = cronStatuses([run('ZZ Hourly (dry run)', 5)], now, jobs)[0]
    expect(s.state).toBe('never')
    expect(s.lastRun?.job).toBe('ZZ Hourly (dry run)')
  })

  it('the alert type exists and starts switched off', () => {
    const def = getNotificationDef('admin.cron_overdue')!
    expect(def).toBeTruthy()
    expect(def.defaultOff).toEqual(['email', 'inapp'])
  })

  it('off by default: no alert; switched on: one alert per overdue episode', async () => {
    // "Abandoned carts" runs every 30 min: last success 2 h ago = overdue.
    const t = new Date(Date.now())
    const ok = await prisma.cronRun.create({
      data: { job: 'Abandoned carts', startedAt: new Date(t.getTime() - 120 * 60_000), finishedAt: new Date(t.getTime() - 119 * 60_000), status: 'OK' },
    })
    const count = () => prisma.adminNotification.count({ where: { entityId: ok.id } })
    const r1 = await alertOverdueCrons(t)
    expect(r1.overdue).toContain('Abandoned carts')
    expect(await count()).toBe(0)

    await prisma.siteSetting.upsert({
      where: { key: 'notify.admin.cron_overdue.inapp' },
      update: { value: 'on' },
      create: { key: 'notify.admin.cron_overdue.inapp', value: 'on' },
    })
    try {
      await alertOverdueCrons(t)
      await alertOverdueCrons(t)
      expect(await count()).toBe(1)
    } finally {
      await prisma.siteSetting.delete({ where: { key: 'notify.admin.cron_overdue.inapp' } })
      await prisma.cronRun.delete({ where: { id: ok.id } })
    }
  })
})
