import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { computeRFMDistribution, type RFMSegment } from '@/lib/rfm-scoring'
import { csvResponse } from '@/lib/csv'
import { rfmCsv } from '@/lib/admin/segment-export'
import { logAudit } from '@/lib/audit'

const SEGMENTS: RFMSegment[] = ['CHAMPION', 'LOYAL', 'POTENTIAL', 'AT_RISK', 'LOST', 'NEW']

export const dynamic = 'force-dynamic'

/** GET — distribution JSON; ?format=csv[&segment=AT_RISK] — per-customer scores (Insights page export). */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const data = await computeRFMDistribution()

  const sp = req.nextUrl.searchParams
  if (sp.get('format') === 'csv') {
    const raw = sp.get('segment')
    const segment = SEGMENTS.includes(raw as RFMSegment) ? (raw as RFMSegment) : null
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'insights.rfm_export',
      entityType: 'RFM',
      metadata: { segment },
    })
    return csvResponse(rfmCsv(data.customers, segment), `rfm-${(segment ?? 'all').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  return NextResponse.json({
    distribution: data.distribution,
    totalCustomers: data.totalCustomers,
    top: data.top,
    atRisk: data.atRisk,
  })
}
