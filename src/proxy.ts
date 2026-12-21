import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { publicUrl } from '@/lib/public-url'
import { FULFILMENT_HOME, adminPageAccess } from '@/lib/admin/permissions'
import { isMaintenanceExempt, loadMaintenance, maintenanceLoaded, maintenanceOn, maintenanceResponse } from '@/lib/maintenance'
import {
  DEV_HOST_PARAM,
  DEV_SITE_COOKIE,
  SITE_HEADER,
  VIP_PREFIX,
  isVipIndexable,
  resolveSite,
  routeFor,
} from '@/lib/vip/host'
import { EDGE_CDN_HEADER, EDGE_PRIVATE_VALUE, applyEdgeHeaders, edgeCacheDecision } from '@/lib/edge-cache'

/**
 * Host-based split between the two front-ends of this one app
 * (docs/VIP_CLUBHOUSE.md §Architecture):
 *
 *  - .global hosts: passed straight through. The ONLY difference from before
 *    this file existed is that the clubhouse's internal paths (/vip…,
 *    /api/vip…, /api/sso) answer 404 here.
 *  - VIP_HOST (vitalityproject.vip + www.): every page path is rewritten into
 *    src/app/vip, store APIs are 404, and every response carries
 *    `X-Robots-Tag: noindex, nofollow` — the clubhouse is private.
 *
 * Local dev: `?__host=vip` pins the clubhouse on localhost (cookie), and
 * `?__host=global` unpins it. Ignored when NODE_ENV=production.
 */
export function proxy(request: NextRequest): NextResponse | Promise<NextResponse> {
  const { pathname } = request.nextUrl
  const site = resolveSiteFor(request)
  if (isAdminPage(pathname) && site === 'global') return guardAdmin(request)
  // Maintenance mode (admin → Settings → Storefront): the store only, never
  // the clubhouse. maintenanceOn() is an in-memory flag (lib/maintenance.ts),
  // so a request costs no database round trip; the session is decoded only
  // while maintenance is on, to let admins through.
  if (site === 'global' && !isMaintenanceExempt(pathname)) {
    // First request after a restart: read the flag before answering.
    if (!maintenanceLoaded()) return loadMaintenance().then(() => proxy(request))
    if (maintenanceOn()) return maintenanceGate(request)
  }
  return route(request)
}

// Start reading the flag as soon as the proxy loads.
if (process.env.NEXT_PHASE !== 'phase-production-build') void loadMaintenance().catch(() => undefined)

async function maintenanceGate(request: NextRequest): Promise<NextResponse> {
  if ((await sessionRole(request)) === 'ADMIN') return route(request)
  const res = maintenanceResponse(request.nextUrl.pathname)
  // Never let the edge keep the maintenance page (or an admin's view of the store).
  res.headers.set(EDGE_CDN_HEADER, EDGE_PRIVATE_VALUE)
  return res
}

function resolveSiteFor(request: NextRequest) {
  return resolveSite({
    host: request.headers.get('host'),
    devCookie: request.cookies.get(DEV_SITE_COOKIE)?.value ?? null,
    devParam: request.nextUrl.searchParams.get(DEV_HOST_PARAM),
  })
}

/**
 * /admin pages on .global: the role check in src/app/admin/layout.tsx is not
 * an access boundary on its own — for a client navigation Next renders only
 * the segments that changed, so a request that claims the admin layout is
 * already on screen (RSC: 1 + Next-Router-State-Tree) got any admin page's
 * data without the layout running (proven: anonymous requests read
 * /admin/customers and /admin/members). Same rule and destination as the
 * layout: role ADMIN on the session token, else /auth/login. /api/admin/*
 * is not touched (every handler checks for itself).
 */
const isAdminPage = (pathname: string) => pathname === '/admin' || pathname.startsWith('/admin/')

// Same name lib/auth.ts gives the next-auth session cookie (not imported:
// lib/auth pulls Prisma into the proxy bundle).
const SESSION_COOKIE = `${(process.env.NEXTAUTH_URL || '').startsWith('https://') ? '__Secure-' : ''}next-auth.session-token`

async function sessionRole(request: NextRequest): Promise<unknown> {
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    cookieName: SESSION_COOKIE,
  }).catch(() => null)
  return token?.role
}

async function guardAdmin(request: NextRequest): Promise<NextResponse> {
  // ADMIN: every page. FULFILMENT staff: orders + fulfilments only, anything
  // else sends them to their start page (lib/admin/permissions.ts).
  const access = adminPageAccess(await sessionRole(request), request.nextUrl.pathname)
  if (access === 'login') {
    return NextResponse.redirect(publicUrl(request, '/auth/login'), {
      headers: { 'Cache-Control': 'no-store', [EDGE_CDN_HEADER]: EDGE_PRIVATE_VALUE },
    })
  }
  if (access === 'home') {
    return NextResponse.redirect(publicUrl(request, FULFILMENT_HOME), {
      headers: { 'Cache-Control': 'no-store', [EDGE_CDN_HEADER]: EDGE_PRIVATE_VALUE },
    })
  }
  return route(request)
}

function route(request: NextRequest): NextResponse {
  const { pathname, searchParams } = request.nextUrl
  const devParam = searchParams.get(DEV_HOST_PARAM)
  const site = resolveSite({
    // Host only (nginx forwards it as `proxy_set_header Host $host`).
    host: request.headers.get('host'),
    devCookie: request.cookies.get(DEV_SITE_COOKIE)?.value ?? null,
    devParam,
  })
  const decision = routeFor(site, pathname)

  // Tell the root layout which site this is (it renders a bare document for
  // the clubhouse). Never trust a client-sent value: strip it, then set it
  // only on the clubhouse host. .global requests without the header are
  // passed through untouched.
  let forward: { request: { headers: Headers } } | undefined
  if (site === 'vip' || request.headers.has(SITE_HEADER)) {
    const h = new Headers(request.headers)
    h.delete(SITE_HEADER)
    if (site === 'vip') h.set(SITE_HEADER, 'vip')
    forward = { request: { headers: h } }
  }

  let response: NextResponse
  if (decision.kind === 'next') {
    response = forward ? NextResponse.next(forward) : NextResponse.next()
  } else if (decision.kind === 'rewrite') {
    const url = request.nextUrl.clone()
    url.pathname = decision.path
    response = forward ? NextResponse.rewrite(url, forward) : NextResponse.rewrite(url)
  } else if (pathname.startsWith('/api/')) {
    response = NextResponse.json({ error: 'Not found' }, { status: 404 })
  } else {
    // Rewrite to a path no route matches → the site's own 404 page + status.
    const url = request.nextUrl.clone()
    url.pathname = site === 'vip' ? `${VIP_PREFIX}/__not-found` : '/__not-found'
    response = forward ? NextResponse.rewrite(url, forward) : NextResponse.rewrite(url)
  }

  // The clubhouse is private, except its public research-hygiene guides and
  // the sitemap listing them (lib/vip/host.ts isVipIndexable).
  if (site === 'vip' && !(decision.kind === 'rewrite' && isVipIndexable(pathname))) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
  }

  // Cloudflare edge caching (lib/edge-cache.ts): public, session-independent
  // pages may be kept at the edge; private areas never. Off for the 404
  // rewrite, and in dev while a ?__host= pin is in play.
  if (decision.kind !== 'not-found' && !devParam) {
    applyEdgeHeaders(
      site,
      edgeCacheDecision(site, {
        method: request.method,
        pathname,
        searchParams,
        header: (name) => request.headers.get(name),
        cookieNames: request.cookies.getAll().map((c) => c.name),
      }),
      response.headers,
      pathname,
    )
  } else {
    response.headers.set(EDGE_CDN_HEADER, EDGE_PRIVATE_VALUE)
  }

  if (process.env.NODE_ENV !== 'production' && devParam) {
    if (devParam === 'vip') response.cookies.set(DEV_SITE_COOKIE, 'vip', { path: '/', sameSite: 'lax' })
    if (devParam === 'global') response.cookies.delete(DEV_SITE_COOKIE)
  }
  return response
}

export const config = {
  // /favicon.ico is NOT skipped: on .vip it must be rewritten to the
  // clubhouse's own icon (lib/vip/host.ts VIP_PWA_FILES); on .global it
  // passes straight through as before.
  matcher: ['/((?!_next/static|_next/image).*)'],
}
