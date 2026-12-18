import { NextRequest, NextResponse } from 'next/server'
import { consumeSsoToken, safeCallbackPath } from '@/lib/vip/sso-consume'
import { setSessionCookie } from '@/lib/vip/session'
import { logAudit } from '@/lib/audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/store-sso?token=<jwt>&callbackUrl=/products/<slug>   (.global)
 *
 * Consume side of the clubhouse → store hand-off (/api/vip/shop): a valid,
 * unexpired, never-used token signs the member in on the store with the same
 * session cookie next-auth issues, then continues to the page. Anything else
 * continues to the page signed out (the store login is one click away).
 * The clubhouse host 404s this path (src/lib/vip/host.ts).
 */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('callbackUrl')
  const dest = raw && safeCallbackPath(raw) === raw ? raw : '/products'
  const redirectTo = (path: string) =>
    new NextResponse(null, { status: 307, headers: { Location: path, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })

  const result = await consumeSsoToken(req.nextUrl.searchParams.get('token'))
  if (!result.ok) {
    await logAudit({ action: 'store.sso.rejected', metadata: { reason: result.reason } })
    return redirectTo(dest)
  }
  const res = redirectTo(dest)
  await setSessionCookie(res, result.user)
  await logAudit({ userId: result.user.id, userEmail: result.user.email, action: 'store.sso.success' })
  return res
}
