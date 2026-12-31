import { requireVipApi, vipJson } from '@/lib/vip/access'
import { clubhouseState, listConversations, publicAssistant } from '@/lib/ai/clubhouse'

export const dynamic = 'force-dynamic'

/** GET — the member's assistant: name/avatar, whether they can use it, this month's allowance, and their conversations. */
export async function GET() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const v = gate.viewer
  const [{ assistant, access }, conversations] = await Promise.all([clubhouseState(v), listConversations(v.userId)])
  return vipJson({ assistant: publicAssistant(assistant), allowed: access.allowed, reason: access.reason, allowance: access.allowance, conversations })
}
