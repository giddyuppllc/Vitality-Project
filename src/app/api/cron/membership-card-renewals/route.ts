import { NextRequest, NextResponse } from 'next/server'
import { trackCronRun } from '@/lib/cron-tracker'
import { renewDueCardMemberships } from '@/lib/membership-card'

/**
 * Cron — charge card members (QuickBooks Payments) whose renewal date has
 * passed, retry declines on schedule, replay attempts whose answer was lost,
 * and book any captured charge QuickBooks has not got yet. lib/membership-card.ts.
 *
 * Inert (does nothing, reports inert=true) until QuickBooks is configured and
 * connected. Each run also refreshes the QuickBooks token, which keeps the
 * connection alive.
 *
 * Schedule: daily (hourly is fine too: every attempt is idempotent).
 * Auth: Bearer <CRON_SECRET> or ?secret=<CRON_SECRET>.
 */

function authorize(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return process.env.NODE_ENV !== 'production' // fail closed in prod
  const url = new URL(req.url)
  return (
    url.searchParams.get('secret') === secret ||
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') === secret
  )
}

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  if (!authorize(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  return trackCronRun(
    'Membership card renewals',
    async () => ({ ok: true as const, ...(await renewDueCardMemberships()) }),
    (r) =>
      r.inert
        ? 'inert (QuickBooks not connected)'
        : `examined=${r.examined} charged=${r.charged} declined=${r.declined} unknown=${r.unknown} skipped=${r.skipped} booked=${r.booked}`,
  )
}
