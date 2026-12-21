import { NextRequest, NextResponse } from 'next/server'
import { optOutOfInvites } from '@/lib/vip/invites'

export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }

/**
 * POST /api/vip/invites/optout — "Don't send me invites" from a member
 * invite email. Signed (h = address hash, t = HMAC), no sign-in. Accepts the
 * confirm page's JSON body and the mail provider's RFC 8058 one-click POST
 * (h and t in the query). A GET changes nothing.
 */
export async function POST(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  let h = sp.get('h') ?? ''
  let t = sp.get('t') ?? ''
  if (!h || !t) {
    const body = await req.json().catch(() => null)
    h = typeof body?.h === 'string' ? body.h : ''
    t = typeof body?.t === 'string' ? body.t : ''
  }
  const ok = await optOutOfInvites(h, t)
  if (!ok) return NextResponse.json({ error: 'This link is not valid.' }, { status: 400, headers })
  return NextResponse.json({ ok: true }, { headers })
}
