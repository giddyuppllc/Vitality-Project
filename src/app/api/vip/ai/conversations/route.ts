import { requireVipApi, vipJson } from '@/lib/vip/access'
import { deleteAllConversations, listConversations } from '@/lib/ai/clubhouse'

export const dynamic = 'force-dynamic'

export async function GET() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  return vipJson({ conversations: await listConversations(gate.viewer.userId) })
}

/** DELETE — the member deletes every assistant conversation of theirs. */
export async function DELETE() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  return vipJson({ deleted: await deleteAllConversations(gate.viewer.userId) })
}
