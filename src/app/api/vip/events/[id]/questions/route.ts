import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { eventAccess } from '@/lib/vip/classroom'
import { QUESTION_MAX, askQuestion, myQuestions, withdrawQuestion } from '@/lib/vip/event-questions'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/vip/events/:id/questions — the viewer's own questions for a session (only they and the team see them). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { id } = await params
  const access = await eventAccess(id, gate.viewer.accessTier)
  if (!access) return vipJson({ error: 'Not found' }, { status: 404 })
  if (!access.allowed) return vipJson({ error: 'tier_required', minTier: access.event.minTier }, { status: 403 })
  return vipJson({ questions: (await myQuestions(gate.viewer.userId, [id])).get(id) ?? [] })
}

const askSchema = z.object({ body: z.string().max(QUESTION_MAX * 2) })

/** POST /api/vip/events/:id/questions {body} — send a question ahead of the session. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'question', gate.viewer.userId)
  if (wait) return vipJson({ error: 'Too many questions. Try again later.', retryAfter: wait }, { status: 429 })
  const { id } = await params
  const parsed = askSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Write your question first.' }, { status: 400 })
  const r = await askQuestion(gate.viewer, id, parsed.data.body)
  if (!r.ok) return vipJson(r.error === 'tier_required' ? { error: 'tier_required' } : { error: r.error }, { status: r.status })
  return vipJson({ question: r.question }, { status: 201 })
}

const delSchema = z.object({ questionId: z.string().min(1).max(64) })

/** DELETE /api/vip/events/:id/questions {questionId} — withdraw one of your own questions while it is still open. */
export async function DELETE(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const parsed = delSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Not found' }, { status: 404 })
  const r = await withdrawQuestion(gate.viewer.userId, parsed.data.questionId)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson({ ok: true })
}
