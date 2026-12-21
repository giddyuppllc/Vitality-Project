import { NextRequest, NextResponse } from 'next/server'
import { publicUrl } from '@/lib/public-url'
import { prisma } from '@/lib/prisma'
import { getSiteConfig } from '@/lib/site-settings'

/**
 * Records an affiliate click + sets the tracking cookies, then returns a
 * redirect response to the destination URL. Used by every affiliate landing
 * route (`/r/<code>`, `/ref/<code>`, `/api/affiliate/track`, `/r/<code>/<slug>`).
 *
 * Behavior:
 *  - Unknown/inactive code → still redirects (so a bad link doesn't 404 a
 *    visitor) but skips click recording.
 *  - Records AffiliateClick row + bumps AffiliateLink.clicks for the matched
 *    slug (when present).
 *  - Sets `aff_code` (JS-readable, used by checkout to attach commission)
 *    and `session_id` (httpOnly, used for de-dup on conversion).
 */
export async function recordClickAndRedirect(
  req: NextRequest,
  code: string,
  destination: string,
  opts: { slug?: string | null } = {},
) {
  const normalized = code.toUpperCase()
  // Absolute redirect URL on the visitor's public host (lib/public-url.ts):
  // inside Docker `req.url` resolves to `http://0.0.0.0:3000`.
  const dest = publicUrl(req, destination)
  const sessionId = req.cookies.get('session_id')?.value ?? crypto.randomUUID()

  const affiliate = await prisma.affiliate.findUnique({
    where: { code: normalized },
  })

  // Truly unknown code — just redirect (nothing to attribute).
  if (!affiliate) {
    return NextResponse.redirect(dest)
  }

  // Record the click only for ACTIVE affiliates — but the cookie below is set
  // for ANY existing affiliate, so a PENDING affiliate approved before the
  // visitor checks out still earns the attribution. Checkout only CREDITS
  // active affiliates, so this can never over-attribute.
  if (affiliate.status === 'ACTIVE') {
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      req.headers.get('x-real-ip') ??
      'unknown'
    const userAgent = req.headers.get('user-agent') ?? ''
    const referrer = req.headers.get('referer') ?? ''

    try {
      await prisma.affiliateClick.create({
        data: { affiliateId: affiliate.id, ip, userAgent, referrer, sessionId, landingPath: landingPathOf(destination) },
      })

      if (opts.slug) {
        await prisma.affiliateLink.updateMany({
          where: { affiliateId: affiliate.id, slug: opts.slug },
          data: { clicks: { increment: 1 } },
        })
      } else {
        // No slug supplied — bump the base affiliate's first link if one exists.
        await prisma.affiliateLink.updateMany({
          where: { affiliateId: affiliate.id },
          data: { clicks: { increment: 1 } },
        })
      }
    } catch (err) {
      console.error('[affiliate-tracking] click record failed:', err)
    }
  }

  // Admin → Settings → Affiliate Program, then AFFILIATE_COOKIE_DAYS, then 30.
  const days = (await getSiteConfig()).affiliateCookieDays
  const response = NextResponse.redirect(dest)
  response.cookies.set('aff_code', normalized, {
    maxAge: days * 24 * 60 * 60,
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
  })
  response.cookies.set('session_id', sessionId, {
    maxAge: days * 24 * 60 * 60,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  })
  return response
}

/**
 * Resolve an affiliate code to the ACTIVE affiliate who should earn on this
 * order — or null. An affiliate never earns commission on their own order
 * (signed-in as themselves, or a guest order placed with their own email):
 * otherwise an affiliate's own shopping paid them a cut of every purchase.
 */
export async function resolveOrderAffiliate(
  code: string | null | undefined,
  buyer: { userId: string | null; email: string | null },
): Promise<{ id: string; code: string; commissionRate: number } | null> {
  const normalized = code?.trim().toUpperCase()
  if (!normalized) return null
  const aff = await prisma.affiliate.findUnique({
    where: { code: normalized },
    select: { id: true, code: true, status: true, commissionRate: true, userId: true, user: { select: { email: true } } },
  })
  if (!aff || aff.status !== 'ACTIVE') return null
  if (buyer.userId && aff.userId === buyer.userId) return null
  const buyerEmail = buyer.email?.trim().toLowerCase()
  if (buyerEmail && aff.user.email.trim().toLowerCase() === buyerEmail) return null
  return { id: aff.id, code: aff.code, commissionRate: aff.commissionRate }
}

/** Path + query of a landing destination ("/products/x?y=1"), capped; null if unparseable. */
export function landingPathOf(destination: string): string | null {
  try {
    const u = new URL(destination, 'http://local.invalid')
    return `${u.pathname}${u.search}`.slice(0, 500)
  } catch {
    return null
  }
}
