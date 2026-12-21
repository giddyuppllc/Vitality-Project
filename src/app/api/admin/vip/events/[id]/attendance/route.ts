import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { eventRoster, markAttendance } from '@/lib/vip/attendance'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/admin/vip/events/:id/attendance — the roster (RSVPs, joins, the team's calls, points). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const { id } = await params
  return NextResponse.json({ roster: await eventRoster(id) }, { headers: noStore })
}

const schema = z.object({
  userId: z.string().min(1).max(64),
  // null = back to "not reviewed" (the join decides)
  status: z.enum(['ATTENDED', 'ABSENT']).nullable(),
})

/**
 * POST /api/admin/vip/events/:id/attendance {userId, status} — mark a member
 * attended or absent. Attendance points follow, exactly once
 * (lib/vip/attendance.ts markAttendance).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid attendance' }, { status: 400, headers: noStore })
  const { id } = await params
  const r = await markAttendance({ eventId: id, userId: parsed.data.userId, status: parsed.data.status, actorId: gate.userId })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: noStore })
  return NextResponse.json(r, { headers: noStore })
}
