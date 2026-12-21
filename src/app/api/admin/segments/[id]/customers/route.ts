import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { findCustomersBySegment, parseSegmentFilters } from '@/lib/segments'
import { csvResponse } from '@/lib/csv'
import { segmentCustomersCsv } from '@/lib/admin/segment-export'
import { logAudit } from '@/lib/audit'

async function guard() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') return null
  return session
}

export const dynamic = 'force-dynamic'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await guard()
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { id } = await params

  const seg = await prisma.savedSegment.findUnique({ where: { id } })
  if (!seg) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const url = new URL(req.url)
  if (url.searchParams.get('format') === 'csv') {
    // ?format=csv — every customer in the segment (Segments page "Export CSV").
    const csv = await segmentCustomersCsv(parseSegmentFilters(seg.filters))
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'segment.export',
      entityType: 'SavedSegment',
      entityId: seg.id,
      metadata: { name: seg.name },
    })
    const slug = seg.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'segment'
    return csvResponse(csv, `segment-${slug}-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') ?? '50', 10)))
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') ?? '0', 10))

  const filters = parseSegmentFilters(seg.filters)
  const { users, total } = await findCustomersBySegment(filters, { limit, offset })

  return NextResponse.json({
    total,
    limit,
    offset,
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      createdAt: u.createdAt,
    })),
  })
}
