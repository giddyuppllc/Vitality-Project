import { describe, expect, it, afterEach, beforeAll } from 'vitest'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { mintSessionToken } from '@/lib/vip/session'
import { SESSION_COOKIE_NAME } from '@/lib/auth'
import { proxy } from '@/proxy'
import { loadMaintenance } from '@/lib/maintenance'
import { isVipHost, resolveSite, routeFor } from '@/lib/vip/host'
import { metadata as vipMetadata } from '@/app/vip/layout'

// The proxy reads the maintenance flag once per process before answering
// .global requests; read it up front so `call` stays synchronous.
beforeAll(async () => {
  await loadMaintenance()
})

const isAdminPath = (p: string) => p === '/admin' || p.startsWith('/admin/')

/** Synchronous for every path except .global /admin pages (see the admin guard tests). */
function call(host: string, pathname: string, cookie?: string): NextResponse {
  const headers: Record<string, string> = { host }
  if (cookie) headers.cookie = cookie
  const res = proxy(new NextRequest(new URL(pathname, `http://${host}`), { headers }))
  if (res instanceof Promise) throw new Error(`async proxy result for ${host}${pathname}`)
  return res
}

async function callAsync(host: string, pathname: string, headers: Record<string, string> = {}) {
  return proxy(new NextRequest(new URL(pathname, `http://${host}`), { headers: { host, ...headers } }))
}

const isPassthrough = (res: Response) =>
  res.headers.get('x-middleware-next') === '1' && !res.headers.get('x-middleware-rewrite')
const rewriteTarget = (res: Response) => {
  const r = res.headers.get('x-middleware-rewrite')
  return r ? new URL(r).pathname : null
}

// Every top-level route segment of the existing .global app, read from disk
// so a new store route is covered automatically.
const appDir = path.resolve(__dirname, '../../src/app')
const globalTopLevel = readdirSync(appDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== 'vip')
  .map((d) => d.name)
// plus the store's own top-level pages inside the (store) group
const storeTopLevel = readdirSync(path.join(appDir, '(store)'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)

describe('host routing — .global is untouched', () => {
  const hosts = ['vitalityproject.global', 'www.vitalityproject.global', 'localhost:3000', 'some-tenant.vitalityproject.global']

  it('found the existing store route segments', () => {
    expect(globalTopLevel).toEqual(expect.arrayContaining(['(store)', 'admin', 'api', 'auth', 'clubhouse']))
    expect(storeTopLevel).toEqual(expect.arrayContaining(['shop', 'products', 'membership', 'account', 'checkout']))
  })

  for (const host of hosts) {
    it(`passes every existing path straight through on ${host}`, () => {
      const paths = [
        '/', '/shop', '/products/x', '/membership', '/account/credits', '/checkout', '/auth/login',
        '/admin', '/admin/vip', '/admin/members', '/clubhouse', '/api/checkout', '/api/checkout-zelle',
        '/api/auth/session', '/api/admin/vip/moderation', '/api/cron/vip-member-rewards',
        '/robots.txt', '/sitemap.xml', '/service-worker.js', '/manifest.json', '/logo.png', '/uploads/2026-01/a.jpg',
        '/feed', '/members', // paths that exist on .vip must NOT be rewritten on .global
        ...[...globalTopLevel, ...storeTopLevel]
          .filter((s) => !s.startsWith('(') && !s.startsWith('[') && !s.includes('.'))
          .map((s) => `/${s}`),
      ]
      for (const p of paths) {
        if (isAdminPath(p)) continue // covered by the admin guard tests below
        const res = call(host, p)
        expect(isPassthrough(res), `${host}${p}`).toBe(true)
        expect(res.headers.get('x-robots-tag'), `${host}${p}`).toBeNull()
        expect(res.headers.get('set-cookie'), `${host}${p}`).toBeNull()
        // request headers untouched (no x-middleware-request-* overrides)
        expect(res.headers.get('x-middleware-override-headers'), `${host}${p}`).toBeNull()
      }
    })
  }

  it('hides the clubhouse internals on .global (404)', () => {
    for (const p of ['/vip', '/vip/feed', '/api/vip/posts', '/api/sso']) {
      const res = call('vitalityproject.global', p)
      expect(isPassthrough(res), p).toBe(false)
      if (p.startsWith('/api/')) expect(res.status, p).toBe(404)
      else expect(rewriteTarget(res), p).toBe('/__not-found')
    }
  })
})

describe('.global /admin pages are guarded in the proxy (not only by the layout)', () => {
  const host = 'vitalityproject.global'
  const adminPages = ['/admin', '/admin/customers', '/admin/members', '/admin/vip', '/admin/vip/members', '/admin/orders/abc']
  const rscHeaders = {
    RSC: '1',
    'Next-Router-State-Tree': encodeURIComponent(JSON.stringify(['', { children: ['admin', { children: ['__PAGE__', {}] }] }])),
  }
  const session = async (role: string) =>
    `${SESSION_COOKIE_NAME}=${await mintSessionToken({ id: `zz-${role}`, email: `zz-${role}@example.invalid`, name: null, role })}`

  it('anonymous and non-admin sessions are sent to /auth/login, even with a crafted RSC request', async () => {
    const member = await session('CUSTOMER')
    for (const p of adminPages) {
      for (const headers of [{} as Record<string, string>, rscHeaders, { cookie: member }, { cookie: member, ...rscHeaders }, { cookie: `${SESSION_COOKIE_NAME}=forged` }]) {
        const res = await callAsync(host, p, headers)
        expect(res.status, `${p} ${JSON.stringify(headers).slice(0, 40)}`).toBe(307)
        expect(new URL(res.headers.get('location')!).pathname).toBe('/auth/login')
      }
    }
  })

  it('an admin session passes straight through, untouched', async () => {
    const admin = await session('ADMIN')
    for (const p of adminPages) {
      const res = await callAsync(host, p, { cookie: admin, ...rscHeaders })
      expect(isPassthrough(res), p).toBe(true)
      expect(res.headers.get('x-middleware-override-headers'), p).toBeNull()
    }
  })

  it('leaves /api/admin (handlers check for themselves) and look-alike paths synchronous', () => {
    for (const p of ['/api/admin/vip/moderation', '/administrator', '/admins']) {
      expect(isPassthrough(call(host, p)), p).toBe(true)
    }
  })
})

describe('host routing — .vip serves the clubhouse', () => {
  const hosts = ['vitalityproject.vip', 'www.vitalityproject.vip', 'VitalityProject.VIP:443']

  for (const host of hosts) {
    it(`rewrites pages into /vip on ${host}`, () => {
      expect(rewriteTarget(call(host, '/'))).toBe('/vip')
      expect(rewriteTarget(call(host, '/feed'))).toBe('/vip/feed')
      expect(rewriteTarget(call(host, '/posts/abc'))).toBe('/vip/posts/abc')
      expect(rewriteTarget(call(host, '/robots.txt'))).toBe('/vip/robots.txt')
      // store pages don't exist here → clubhouse 404 via the catch-all
      expect(rewriteTarget(call(host, '/shop'))).toBe('/vip/shop')
      expect(rewriteTarget(call(host, '/admin'))).toBe('/vip/admin')
    })
  }

  it('flags clubhouse requests for the root layout, and strips a spoofed flag on .global', () => {
    for (const p of ['/', '/feed', '/api/vip/posts', '/does-not-exist']) {
      expect(call('vitalityproject.vip', p).headers.get('x-middleware-request-x-vp-site'), p).toBe('vip')
    }
    const spoofed = (proxy(
      new NextRequest(new URL('/', 'http://vitalityproject.global'), {
        headers: { host: 'vitalityproject.global', 'x-vp-site': 'vip' },
      }),
    ) as NextResponse)
    expect(spoofed.headers.get('x-middleware-override-headers') ?? '').not.toContain('x-vp-site=')
    expect(spoofed.headers.get('x-middleware-request-x-vp-site')).toBeNull()
    expect(spoofed.headers.get('x-middleware-override-headers')).not.toBeNull() // header list rewritten without it
  })

  it('sends noindex on every clubhouse response', () => {
    for (const p of ['/', '/feed', '/api/vip/posts', '/api/sso', '/robots.txt', '/logo.png', '/_next/data/x.json']) {
      expect(call('vitalityproject.vip', p).headers.get('x-robots-tag'), p).toContain('noindex')
    }
  })

  it('only the clubhouse + auth APIs answer on .vip; store APIs are 404', () => {
    for (const p of ['/api/vip/posts', '/api/vip/auth/login', '/api/auth/session', '/api/sso']) {
      expect(isPassthrough(call('vitalityproject.vip', p)), p).toBe(true)
    }
    for (const p of ['/api/checkout', '/api/checkout-zelle', '/api/products', '/api/admin/vip/moderation', '/api/cron/vip-member-rewards']) {
      const res = call('vitalityproject.vip', p)
      expect(res.status, p).toBe(404)
    }
  })

  it("never serves the store's public files or store-only auth APIs on .vip", () => {
    // public/ holds product photos, COA files, the store logo and hero video —
    // none of it belongs to the clubhouse (whose own files live under /vip/).
    const publicDir = path.resolve(__dirname, '../../public')
    const storeFiles = readdirSync(publicDir, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => `/${path.relative(publicDir, path.join(d.parentPath, d.name)).split(path.sep).join('/')}`)
    expect(storeFiles.length).toBeGreaterThan(5)
    for (const p of [...storeFiles, '/uploads/2026-01/a.jpg', '/favicon.png']) {
      expect(rewriteTarget(call('vitalityproject.vip', encodeURI(p))), p).toBe('/vip/__not-found')
    }
    for (const p of ['/api/auth/register', '/api/auth/post-login']) {
      expect(call('vitalityproject.vip', p).status, p).toBe(404)
    }
    // the clubhouse's own files still load
    expect(isPassthrough(call('vitalityproject.vip', '/vip/icon.svg'))).toBe(true)
    expect(isPassthrough(call('vitalityproject.vip', '/_next/static/chunks/a.js'))).toBe(true)
  })

  it("never serves the store's PWA files on .vip", () => {
    for (const p of ['/service-worker.js', '/manifest.json']) {
      expect(rewriteTarget(call('vitalityproject.vip', p)), p).toBe('/vip/__not-found')
    }
    // /sitemap.xml is the clubhouse's OWN sitemap (vip/sitemap.ts), never the store's
    expect(rewriteTarget(call('vitalityproject.vip', '/sitemap.xml'))).toBe('/vip/sitemap.xml')
  })

  it('only the public research-hygiene guides and their sitemap are indexable on .vip', () => {
    for (const p of ['/research-hygiene', '/research-hygiene/sharps-disposal', '/sitemap.xml']) {
      const res = call('vitalityproject.vip', p)
      expect(res.headers.get('x-robots-tag'), p).toBeNull()
    }
    expect(rewriteTarget(call('vitalityproject.vip', '/research-hygiene/aseptic-technique'))).toBe('/vip/research-hygiene/aseptic-technique')
    for (const p of ['/', '/supplies', '/feed', '/research-hygiene-x', '/research', '/api/vip/posts', '/robots.txt']) {
      expect(call('vitalityproject.vip', p).headers.get('x-robots-tag'), p).toContain('noindex')
    }
  })

  it('clubhouse metadata is noindex/nofollow with no store manifest', () => {
    const robots = vipMetadata.robots as { index: boolean; follow: boolean }
    expect(robots.index).toBe(false)
    expect(robots.follow).toBe(false)
    // The clubhouse's own manifest (vip/academy PWA), never the store's /manifest.json.
    expect(vipMetadata.manifest).toBe('/manifest.webmanifest')
  })

  it("serves the clubhouse's own PWA files on .vip only", () => {
    for (const p of ['/manifest.webmanifest', '/clubhouse-sw.js', '/app-icon-192.png', '/app-icon-512.png', '/app-icon-maskable-512.png', '/apple-touch-icon.png']) {
      expect(rewriteTarget(call('vitalityproject.vip', p)), p).toBe(`/vip/pwa${p}`)
      // on .global these names are not the clubhouse's (store files or 404) and /vip/pwa is unreachable
      expect(rewriteTarget(call('vitalityproject.global', `/vip/pwa${p}`)), p).toBe('/__not-found')
    }
  })
})

describe('.vip icons — /favicon.ico, /icon and /apple-icon are the clubhouse monogram', () => {
  const ICONS = ['/favicon.ico', '/icon', '/icon.png', '/apple-icon', '/apple-icon.png']

  it('are rewritten to the clubhouse icon route on .vip (they were 404)', () => {
    for (const p of ICONS) {
      for (const host of ['vitalityproject.vip', 'www.vitalityproject.vip']) {
        expect(rewriteTarget(call(host, p)), `${host}${p}`).toBe(`/vip/pwa${p}`)
      }
    }
  })

  it('pass straight through on .global (the store keeps its own icons)', () => {
    for (const p of ICONS) expect(isPassthrough(call('vitalityproject.global', p)), p).toBe(true)
  })

  it('the proxy runs for /favicon.ico (no longer excluded by the matcher)', async () => {
    const { config } = await import('@/proxy')
    const re = new RegExp(`^${config.matcher[0]}$`)
    expect(re.test('/favicon.ico')).toBe(true)
    expect(re.test('/_next/static/chunks/a.js')).toBe(false)
  })

  it('the icon route answers with real images', async () => {
    const { GET } = await import('@/app/vip/pwa/[file]/route')
    const get = (file: string) => GET(new NextRequest(`http://vitalityproject.vip/vip/pwa/${file}`), { params: Promise.resolve({ file }) })

    const ico = await get('favicon.ico')
    expect(ico.status).toBe(200)
    expect(ico.headers.get('content-type')).toBe('image/x-icon')
    const buf = Buffer.from(await ico.arrayBuffer())
    expect([buf.readUInt16LE(0), buf.readUInt16LE(2), buf.readUInt16LE(4)]).toEqual([0, 1, 3]) // ICO header, 3 sizes
    expect(buf.subarray(6 + 3 * 16, 6 + 3 * 16 + 4).toString('latin1')).toBe('\x89PNG')

    for (const f of ['icon', 'icon.png', 'apple-icon', 'apple-icon.png']) {
      const res = await get(f)
      expect(res.status, f).toBe(200)
      expect(res.headers.get('content-type'), f).toBe('image/png')
      expect(Buffer.from(await res.arrayBuffer()).subarray(1, 4).toString(), f).toBe('PNG')
    }
  })

  it('the clubhouse <head> points at them', () => {
    const icons = vipMetadata.icons as { icon: { url: string }[]; apple: { url: string }[] }
    expect(icons.icon.map((i) => i.url)).toEqual(expect.arrayContaining(['/favicon.ico', '/icon.png']))
    expect(icons.apple.map((i) => i.url)).toContain('/apple-icon.png')
  })
})

describe('VIP_HOST config + dev override', () => {
  const origEnv = process.env.NODE_ENV
  afterEach(() => {
    ;(process.env as Record<string, string | undefined>).NODE_ENV = origEnv
  })

  it('VIP_HOST is configurable (comma list, www added)', () => {
    const env = { VIP_HOST: 'club.example.test, other.example.test' }
    expect(isVipHost('club.example.test', env)).toBe(true)
    expect(isVipHost('www.club.example.test', env)).toBe(true)
    expect(isVipHost('other.example.test:8080', env)).toBe(true)
    expect(isVipHost('vitalityproject.vip', env)).toBe(false)
  })

  it('?__host=vip / cookie pins the clubhouse on localhost in dev only', () => {
    const dev = { NODE_ENV: 'development', VIP_HOST: 'vitalityproject.vip' }
    const prod = { NODE_ENV: 'production', VIP_HOST: 'vitalityproject.vip' }
    expect(resolveSite({ host: 'localhost:3000', devParam: 'vip', env: dev })).toBe('vip')
    expect(resolveSite({ host: 'localhost:3000', devCookie: 'vip', env: dev })).toBe('vip')
    expect(resolveSite({ host: 'localhost:3000', devCookie: 'vip', devParam: 'global', env: dev })).toBe('global')
    expect(resolveSite({ host: 'vitalityproject.global', devParam: 'vip', env: prod })).toBe('global')
    expect(resolveSite({ host: 'vitalityproject.global', devCookie: 'vip', env: prod })).toBe('global')
  })

  it('proxy sets / clears the dev cookie, and ignores it in production', () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'development'
    const pin = call('localhost:3000', '/feed?__host=vip')
    expect(rewriteTarget(pin)).toBe('/vip/feed')
    expect(pin.headers.get('set-cookie')).toContain('vp_dev_site=vip')
    expect(rewriteTarget(call('localhost:3000', '/feed', 'vp_dev_site=vip'))).toBe('/vip/feed')

    ;(process.env as Record<string, string>).NODE_ENV = 'production'
    const res = call('vitalityproject.global', '/feed?__host=vip', 'vp_dev_site=vip')
    expect(isPassthrough(res)).toBe(true)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('routeFor is a pure function of site + path', () => {
    expect(routeFor('global', '/feed')).toEqual({ kind: 'next' })
    expect(routeFor('vip', '/feed')).toEqual({ kind: 'rewrite', path: '/vip/feed' })
  })
})
