import { NextRequest, NextResponse } from 'next/server'
import { trackCronRun } from '@/lib/cron-tracker'
import { runStoreNotificationJobs } from '@/lib/notify/jobs'

// Cron — scheduled store notifications (lib/notify/jobs.ts):
//   • paid orders not shipped after N days      → owner (admin.order_stuck)
//   • pay-link orders unpaid after 24h          → owner (admin.paylink_pending)
//   • daily low-stock digest + sold-out alerts  → owner (admin.low_stock / admin.out_of_stock)
//   • wishlist items back in stock              → customers (stock.back_in_stock)
//   • review requests after delivery            → customers (review.request)
//
// Safe to run as often as you like — every notice is keyed on its event in
// NotificationLog, so re-runs never send twice. Suggested: hourly.
//
// Auth: Bearer <CRON_SECRET> or ?secret=<CRON_SECRET> (same as every cron).
//   GET /api/cron/store-notifications?secret=<CRON_SECRET>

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
  return trackCronRun('Store notifications', () => runStoreNotificationJobs(), (r) => JSON.stringify(r).slice(0, 500))
}
