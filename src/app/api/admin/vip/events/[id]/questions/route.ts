import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { listQuestionsForTeam, setQuestionStatus } from '@/lib/vip/event-questions'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/admin/vip/events/:id/questions — every question for the session, level first, then oldest. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const { id } = await params
  return NextResponse.json({ questions: await listQuestionsForTeam(id) }, { headers: noStore })
}

const schema = z.object({ questionId: z.string().min(1).max(64), status: z.enum(['OPEN', 'ANSWERED', 'HIDDEN']) })

/** POST /api/admin/vip/events/:id/questions {questionId, status} — mark answered (member notified in-app), hide or reopen. Audit-logged. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const r = await setQuestionStatus(gate.userId, id, parsed.data.questionId, parsed.data.status)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true }, { headers: noStore })
}
