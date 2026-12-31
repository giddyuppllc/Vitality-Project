import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { optionalUrl, parseAdmin } from '@/lib/vip/fitness/admin-api'
import { AGENDA_MAX, NOTES_MAX, adminBook, adminSaveNotes, adminSetStatus, listAdminBookings } from '@/lib/vip/coaching/bookings'
import { getCoachingSettings } from '@/lib/vip/coaching/settings'
import { localToUtc, parseHm } from '@/lib/vip/coaching/slots'

export const dynamic = 'force-dynamic'

const id = z.string().min(1).max(64)

/** GET /api/admin/vip/coaching/bookings?filter=upcoming|pending|past|cancelled|all&coachId= */
export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const f = req.nextUrl.searchParams.get('filter')
  const filter = f === 'pending' || f === 'past' || f === 'cancelled' || f === 'all' ? f : 'upcoming'
  const coachId = req.nextUrl.searchParams.get('coachId') || undefined
  return NextResponse.json({ bookings: await listAdminBookings({ filter, coachId }) })
}

const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('status'), id, action: z.enum(['confirm', 'cancel', 'complete', 'no_show']), reason: z.string().max(600).nullish() }),
  z.object({ op: z.literal('notes'), id, memberNotes: z.string().max(NOTES_MAX).nullish(), privateNotes: z.string().max(NOTES_MAX).nullish(), meetingUrl: optionalUrl }),
  z.object({
    op: z.literal('book'),
    email: z.string().trim().email().max(200),
    coachId: id,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().refine((v) => parseHm(v) !== null, 'Use HH:MM'),
    minutes: z.number().int().min(5).max(240).optional(),
    extra: z.boolean(),
    agenda: z.string().max(AGENDA_MAX).nullish(),
    meetingUrl: optionalUrl,
  }),
])

/** POST /api/admin/vip/coaching/bookings — confirm / cancel / complete / no-show, notes, or book a call for a member. */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  if (d.op === 'status') {
    const r = await adminSetStatus(gate.userId, d.id, d.action, d.reason)
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
  }
  if (d.op === 'notes') {
    const r = await adminSaveNotes(gate.userId, d.id, {
      ...(d.memberNotes !== undefined ? { memberNotes: d.memberNotes } : {}),
      ...(d.privateNotes !== undefined ? { privateNotes: d.privateNotes } : {}),
      ...(d.meetingUrl !== undefined ? { meetingUrl: d.meetingUrl } : {}),
    })
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
  }
  const user = await prisma.user.findFirst({ where: { email: { equals: d.email, mode: 'insensitive' } }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'No account with that email.' }, { status: 404 })
  const { timeZone } = await getCoachingSettings()
  const r = await adminBook(gate.userId, {
    userId: user.id,
    coachId: d.coachId,
    startsAt: localToUtc(d.date, parseHm(d.time)!, timeZone),
    minutes: d.minutes,
    extra: d.extra,
    agenda: d.agenda,
    meetingUrl: d.meetingUrl,
  })
  return r.ok ? NextResponse.json(r, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status })
}
