import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { listReferrals, parseReferralStatus, referralCounts, referralsCsv } from '@/lib/admin/referrals-admin'

export const dynamic = 'force-dynamic'

/** GET ?status=PENDING|REWARDED|BLOCKED|NO_REWARD&page=&format=csv */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const status = parseReferralStatus(sp.get('status'))
  if (sp.get('format') === 'csv') {
    return csvResponse(await referralsCsv({ status }), `referrals-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  const page = Number.parseInt(sp.get('page') ?? '1', 10) || 1
  const [list, counts] = await Promise.all([listReferrals({ status, page }), referralCounts()])
  return NextResponse.json({ ...list, counts })
}
