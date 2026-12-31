import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { deleteConversation, getConversation } from '@/lib/ai/clubhouse'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET — one of the member's own conversations (anyone else's is a 404). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const c = await getConversation(gate.viewer.userId, (await params).id)
  if (!c) return vipJson({ error: 'not_found' }, { status: 404 })
  return vipJson({ conversation: c })
}

/** DELETE — the member deletes one of their conversations. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const ok = await deleteConversation(gate.viewer.userId, (await params).id)
  if (!ok) return vipJson({ error: 'not_found' }, { status: 404 })
  return vipJson({ deleted: true })
}
