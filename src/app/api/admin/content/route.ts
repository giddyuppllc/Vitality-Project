import { NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { getContentAdmin } from '@/lib/site-content'

export const dynamic = 'force-dynamic'

/** GET /api/admin/content — every page-copy block with its live values. */
export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ blocks: await getContentAdmin() })
}
