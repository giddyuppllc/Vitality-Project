import { NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'

/** Admin gate + private JSON for /api/admin/ai/*. */
export async function aiAdmin(): Promise<{ admin: { id: string; email: string | null }; response?: undefined } | { admin?: undefined; response: NextResponse }> {
  const admin = await adminSession()
  if (!admin) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  return { admin }
}

export function aiJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const b = await req.json().catch(() => null)
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null
}
