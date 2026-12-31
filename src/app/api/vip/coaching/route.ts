import { requireVipApi, vipJson } from '@/lib/vip/access'
import { listActiveCoaches, listMemberBookings, monthUsage } from '@/lib/vip/coaching/bookings'

export const dynamic = 'force-dynamic'

/** GET /api/vip/coaching — this month's calls left, the coaches, and the member's upcoming + past calls. */
export async function GET() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { userId, accessTier } = gate.viewer
  const [usage, coaches, bookings] = await Promise.all([monthUsage(userId, accessTier), listActiveCoaches(), listMemberBookings(userId)])
  return vipJson({ usage, coaches, ...bookings })
}
