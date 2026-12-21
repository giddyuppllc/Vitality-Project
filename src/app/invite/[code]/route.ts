import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { publicUrl } from '@/lib/public-url'
import { getSiteConfig } from '@/lib/site-settings'
import { REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE_S, normalizeReferralCode } from '@/lib/customer-referral'

export const dynamic = 'force-dynamic'

/**
 * /invite/<code> — a customer's refer-a-friend link (lib/customer-referral).
 * Remembers the code for 30 days and opens account creation. While the
 * programme is off, or for an unknown code, it just opens the store.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = normalizeReferralCode((await params).code)
  const go = (path: string) => NextResponse.redirect(publicUrl(req, path), { headers: { 'Cache-Control': 'no-store' } })
  if (!code || !(await getSiteConfig()).referral.enabled) return go('/products')
  const owner = await prisma.customerReferralCode.findUnique({ where: { code }, select: { userId: true } })
  if (!owner) return go('/products')
  const res = go('/auth/register?invited=1')
  res.cookies.set(REFERRAL_COOKIE, code, {
    maxAge: REFERRAL_COOKIE_MAX_AGE_S,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: (process.env.NEXTAUTH_URL || '').startsWith('https://'),
  })
  return res
}
