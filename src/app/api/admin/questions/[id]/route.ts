import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { QuestionError, deleteQuestion, moderateQuestion } from '@/lib/product-questions'

export const dynamic = 'force-dynamic'

const schema = z.object({
  action: z.enum(['save', 'publish', 'unpublish', 'reject']),
  answer: z.string().max(4000).optional().nullable(),
})

/** PATCH { action: save | publish | unpublish | reject, answer? } — owner only. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Send { action, answer? }' }, { status: 400 })
  try {
    const q = await moderateQuestion(id, parsed.data.action, admin, parsed.data.answer)
    return NextResponse.json({ id: q.id, status: q.status })
  } catch (err) {
    if (err instanceof QuestionError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[admin/questions] failed:', err)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  try {
    await deleteQuestion(id, admin)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof QuestionError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[admin/questions] delete failed:', err)
    return NextResponse.json({ error: 'Delete failed' }, { status: 500 })
  }
}
