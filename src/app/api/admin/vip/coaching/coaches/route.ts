import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { optionalImage, optionalUrl, parseAdmin } from '@/lib/vip/fitness/admin-api'
import { addBlackout, addExtra, addWindow, deleteCoach, removeAvailability, upsertCoach } from '@/lib/vip/coaching/coaches'
import { parseHm } from '@/lib/vip/coaching/slots'

export const dynamic = 'force-dynamic'

const id = z.string().min(1).max(64)
const hm = z.string().refine((v) => parseHm(v) !== null, 'Use HH:MM')
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

const schema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('coach.upsert'),
    id: id.optional(),
    name: z.string().trim().min(1).max(120),
    headline: z.string().trim().max(160).nullish(),
    bio: z.string().max(8000).default(''),
    photoUrl: optionalImage,
    userId: z.string().trim().max(64).nullish(),
    meetingUrl: optionalUrl,
    active: z.boolean(),
    sortOrder: z.number().int().min(-1000).max(1000).optional(),
    slotMinutes: z.number().int().min(10).max(240),
    bufferMinutes: z.number().int().min(0).max(120),
    minNoticeHours: z.number().int().min(0).max(24 * 30),
    horizonDays: z.number().int().min(1).max(180),
    cancelCutoffHours: z.number().int().min(0).max(24 * 14),
    autoConfirm: z.boolean(),
  }),
  z.object({ op: z.literal('coach.delete'), id }),
  z.object({ op: z.literal('window.add'), coachId: id, weekday: z.number().int().min(0).max(6), start: hm, end: hm }),
  z.object({ op: z.literal('extra.add'), coachId: id, date, start: hm, end: hm, note: z.string().max(200).nullish() }),
  z.object({ op: z.literal('blackout.add'), coachId: id, date, note: z.string().max(200).nullish() }),
  z.object({ op: z.literal('availability.remove'), kind: z.enum(['window', 'extra', 'blackout']), id }),
])

/** POST /api/admin/vip/coaching/coaches — coach profiles and availability (audit-logged). */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const body = await parseAdmin(req, schema)
  if ('error' in body) return body.error
  const d = body.data
  const a = gate.userId
  const r =
    d.op === 'coach.upsert'
      ? await upsertCoach(a, { ...d, photoUrl: d.photoUrl ?? null, meetingUrl: d.meetingUrl ?? null })
      : d.op === 'coach.delete'
        ? await deleteCoach(a, d.id)
        : d.op === 'window.add'
          ? await addWindow(a, d.coachId, { weekday: d.weekday, startMinute: parseHm(d.start)!, endMinute: parseHm(d.end)! })
          : d.op === 'extra.add'
            ? await addExtra(a, d.coachId, { date: d.date, startMinute: parseHm(d.start)!, endMinute: parseHm(d.end)!, note: d.note })
            : d.op === 'blackout.add'
              ? await addBlackout(a, d.coachId, d.date, d.note)
              : await removeAvailability(a, d.kind, d.id)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r)
}
