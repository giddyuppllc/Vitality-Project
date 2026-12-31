import { NextRequest, NextResponse } from 'next/server'
import { requireVipApi } from '@/lib/vip/access'
import { prisma } from '@/lib/prisma'
import { bookingIcs } from '@/lib/vip/coaching/ics'
import { bookingHref } from '@/lib/vip/coaching/notices'
import { vipUrl } from '@/lib/vip/links'

export const dynamic = 'force-dynamic'

/** GET /api/vip/coaching/bookings/:id/ics — calendar file for one of the member's own calls. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { id } = await params
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id } })
  if (!b || b.userId !== gate.viewer.userId) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } })
  const coach = await prisma.vipCoachingCoach.findUnique({ where: { id: b.coachId }, select: { name: true } })
  return new NextResponse(bookingIcs(b, coach?.name ?? 'your coach', vipUrl(bookingHref(b.id))), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="coaching-call.ics"',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
