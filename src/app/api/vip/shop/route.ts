import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { mintSsoToken } from '@/lib/sso'
import { safeCallbackPath } from '@/lib/vip/sso-consume'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'

/**
 * GET /api/vip/shop?to=/products/<slug>   (vitalityproject.vip)
 *
 * "View at The Vitality Project": the member's ONE account works on both
 * sites, so a signed-in member arrives at .global already signed in (and sees
 * member prices). Mints the same single-use, 120-second hand-off token
 * .global uses for the clubhouse, consumed by .global's /api/store-sso.
 * Signed out (or no SSO secret) → the plain store page.
 */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('to')
  const to = safeCallbackPath(raw) === raw && raw ? raw : '/products'
  const session = await getServerSession(authOptions)
  const plain = NextResponse.redirect(`${APP_URL}${to}`, { headers: { 'Cache-Control': 'no-store' } })
  if (!session?.user?.id) return plain
  let token: string
  try {
    token = mintSsoToken({ sub: session.user.id, email: session.user.email ?? undefined })
  } catch {
    return plain
  }
  return NextResponse.redirect(
    `${APP_URL}/api/store-sso?token=${encodeURIComponent(token)}&callbackUrl=${encodeURIComponent(to)}`,
    { headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } },
  )
}
