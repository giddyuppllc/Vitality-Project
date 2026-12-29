import { NextRequest, NextResponse } from 'next/server'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { getVolumeConfig, saveVolumeConfig, volumeConfigProblem, volumeConfigSchema } from '@/lib/volume-tiers'
import { DEFAULT_VOLUME_CONFIG } from '@/lib/bundle-discount'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ config: await getVolumeConfig(), defaults: DEFAULT_VOLUME_CONFIG }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PUT — the whole table: { tiers: [{ atLeast, pct }], qualifyingCategorySlugs }. */
export async function PUT(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = volumeConfigSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Some tiers are not valid.' }, { status: 400 })
  const problem = volumeConfigProblem(parsed.data)
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })
  const before = await getVolumeConfig()
  const config = await saveVolumeConfig(parsed.data)
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'pricing.volume-tiers.update',
    entityType: 'SiteSetting',
    entityId: 'pricing.volumeTiers',
    metadata: { from: before, to: config },
  })
  return NextResponse.json({ config })
}
