import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { csvResponse } from '@/lib/csv'
import { listSubscribers, parseSubscriberStatus, subscriberCounts, subscribersCsv } from '@/lib/admin/newsletter-admin'

export const dynamic = 'force-dynamic'

/** GET ?q=&status=confirmed|pending|unsubscribed&page=&format=csv */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const f = { q: sp.get('q'), status: parseSubscriberStatus(sp.get('status')) }
  if (sp.get('format') === 'csv') {
    return csvResponse(await subscribersCsv(f), `newsletter-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  const page = Number.parseInt(sp.get('page') ?? '1', 10) || 1
  const [list, counts] = await Promise.all([listSubscribers({ ...f, page }), subscriberCounts()])
  return NextResponse.json({ ...list, counts })
}
