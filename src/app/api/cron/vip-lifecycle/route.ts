import { NextRequest, NextResponse } from 'next/server'
import { trackCronRun } from '@/lib/cron-tracker'
import { runVipLifecycle } from '@/lib/vip/notification-sweeps'

// Cron — clubhouse lifecycle notifications (docs/NOTIFICATIONS_VIP.md).
// Run every 15 minutes, next to vip-notify:
//   • every run: membership changes, RSVPs, events, rewards, badges,
//     referrals, Academy, fitness challenges, new content
//   • daily from `vip.digestHourUtc`: renewals, overdue, perks, expiring
//     credit/points, milestones, points today, first-week nudges, failed sends
//   • Mondays the weekly digest, Thursdays Library what's new, the 1st the
//     leaderboard finish and the monthly points statement
// Every delivery is claimed (unique key) before it is sent, so overlapping or
// repeated runs never double-send. Each type is switched on/off at
// /admin/vip/notifications (new emails start OFF until reviewed).
// `&dryRun=1` reports what would happen and writes/sends nothing.
// `&only=events,rsvps` runs just those parts (any day/time).
// Auth: Bearer <CRON_SECRET> or ?secret=<CRON_SECRET> (same as every cron here).

function authorize(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return process.env.NODE_ENV !== 'production' // fail closed in prod; bypass only in dev
  const url = new URL(req.url)
  const querySecret = url.searchParams.get('secret')
  const headerSecret = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  return querySecret === secret || headerSecret === secret
}

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  if (!authorize(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const dryRun = req.nextUrl.searchParams.get('dryRun') === '1'
  const only = req.nextUrl.searchParams.get('only')?.split(',').map((s) => s.trim()).filter(Boolean)
  return trackCronRun(
    dryRun ? 'VIP lifecycle (dry run)' : 'VIP lifecycle',
    () => runVipLifecycle({ dryRun, only }),
    (r) => `ran=${r.ran.join('+')} ${Object.entries(r.counts).map(([k, v]) => `${k}=${v}`).join(' ')}`.slice(0, 500),
  )
}
