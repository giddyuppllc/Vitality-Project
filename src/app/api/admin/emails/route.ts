import { NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { getEmailCopyAdmin } from '@/lib/email-copy'

export const dynamic = 'force-dynamic'

/** GET /api/admin/emails — every editable email with its live wording. */
export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ emails: await getEmailCopyAdmin() })
}
