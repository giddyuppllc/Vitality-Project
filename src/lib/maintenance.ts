import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { DEFAULT_SITE_NAME } from '@/lib/site-settings'

/**
 * Maintenance mode (admin → Settings → Storefront) — the STORE only
 * (vitalityproject.global). The .vip clubhouse is not affected.
 *
 * src/proxy.ts asks maintenanceOn() on every .global request, so it must not
 * cost a database round trip: the flag is kept in memory and refreshed in the
 * background at most every REFRESH_MS. The Settings save sets it at once
 * (setMaintenanceSnapshot); if the proxy runs in a separate module context,
 * it still catches up within REFRESH_MS.
 */

const REFRESH_MS = 10_000

type State = { on: boolean; siteName: string; loadedAt: number; loading: Promise<void> | null }
const g = globalThis as unknown as { __vpMaintenance?: State }
const state: State = (g.__vpMaintenance ??= { on: false, siteName: DEFAULT_SITE_NAME, loadedAt: 0, loading: null })

async function refresh(): Promise<void> {
  try {
    const rows = await prisma.siteSetting.findMany({
      where: { key: { in: ['maintenanceMode', 'siteName'] } },
      select: { key: true, value: true },
    })
    const map = new Map(rows.map((r) => [r.key, r.value]))
    state.on = map.get('maintenanceMode') === 'true'
    state.siteName = map.get('siteName')?.trim() || DEFAULT_SITE_NAME
  } catch (err) {
    // Keep the last known value; try again on the next window.
    console.error('[maintenance] could not read the setting:', err)
  } finally {
    state.loadedAt = Date.now()
    state.loading = null
  }
}

/** Synchronous: the last known flag. Starts a background refresh when stale. */
export function maintenanceOn(): boolean {
  if (!state.loading && Date.now() - state.loadedAt > REFRESH_MS) state.loading = refresh()
  return state.on
}

/** False until the flag has been read once in this process. */
export function maintenanceLoaded(): boolean {
  return state.loadedAt > 0
}

/** Await the flag fresh from the database (tests, and the first request). */
export async function loadMaintenance(): Promise<boolean> {
  state.loading ??= refresh()
  await state.loading
  return state.on
}

/** The Settings save calls this so the change applies at once. */
export function setMaintenanceSnapshot(on: boolean, siteName?: string): void {
  state.on = on
  if (siteName !== undefined) state.siteName = siteName.trim() || DEFAULT_SITE_NAME
  state.loadedAt = Date.now()
}

/**
 * Paths that keep working while the store is in maintenance: the admin, sign
 * in, health checks, scheduled jobs, payment webhooks (a payment that lands
 * must still be recorded), and static files.
 */
const EXEMPT_PREFIXES = ['/admin', '/api/admin', '/auth', '/api/auth', '/api/health', '/api/cron', '/api/webhooks']

export function isMaintenanceExempt(pathname: string): boolean {
  if (EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true
  // Static files from /public (logo, icons, manifest, robots.txt): last segment has an extension.
  const last = pathname.split('/').pop() ?? ''
  return /\.[a-z0-9]{2,5}$/i.test(last)
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The page (or JSON for /api) a visitor gets while the store is in maintenance. */
export function maintenanceResponse(pathname: string): NextResponse {
  const headers = {
    'Cache-Control': 'no-store',
    'Retry-After': '1800',
    'X-Robots-Tag': 'noindex, nofollow',
  }
  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      { error: "We're doing some maintenance. Please try again shortly." },
      { status: 503, headers },
    )
  }
  const name = escapeHtml(state.siteName)
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${name} — back shortly</title>
<style>
  html,body{margin:0;height:100%;background:#0c0e1a;color:#e5e7eb;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  main{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}
  .card{max-width:440px;text-align:center;padding:40px 32px;border-radius:20px;border:1px solid rgba(98,112,242,.35);background:linear-gradient(180deg,rgba(98,112,242,.12),rgba(98,112,242,.03))}
  img{height:40px;margin-bottom:24px}
  h1{margin:0 0 12px;font-size:26px;color:#fff}
  p{margin:0;font-size:15px;line-height:1.6;color:#9ca3af}
</style>
</head>
<body>
<main><div class="card">
  <img src="/logo-white.png" alt="${name}">
  <h1>We&rsquo;ll be back shortly</h1>
  <p>${name} is getting a quick update. Please check back in a little while.</p>
</div></main>
</body>
</html>`
  return new NextResponse(html, { status: 503, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
}
