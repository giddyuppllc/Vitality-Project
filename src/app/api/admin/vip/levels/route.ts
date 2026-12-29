import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import {
  LEVEL_EXTRA_MAX_CHARS,
  LEVEL_EXTRA_MAX_LINES,
  LEVEL_TIERS,
  TEAM_LINE_KEY,
  getLevelExtras,
  getLevelInclusions,
  getTeamLineSetting,
  levelExtraKey,
  parseExtraLines,
} from '@/lib/vip/levels'
import { invalidateVipPublic } from '@/lib/vip/landing-data'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/admin/vip/levels — what each level opens in the Clubhouse, the Team line level and the extra lines. */
export async function GET() {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const [inclusions, teamLine, extras] = await Promise.all([getLevelInclusions(), getTeamLineSetting(), getLevelExtras()])
  return NextResponse.json({ inclusions, teamLine, extras }, { headers: noStore })
}

const lines = z.array(z.string().max(LEVEL_EXTRA_MAX_CHARS)).max(LEVEL_EXTRA_MAX_LINES)
const schema = z.object({
  teamLine: z.enum(['OFF', 'CLUB', 'PLUS', 'PREMIUM']).optional(),
  extras: z.object({ CLUB: lines, PLUS: lines, PREMIUM: lines }).partial().optional(),
})

/** PUT /api/admin/vip/levels {teamLine?, extras?} — saved to site_settings; audit-logged; the landing re-reads at once. */
export async function PUT(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: `Up to ${LEVEL_EXTRA_MAX_LINES} lines per level, ${LEVEL_EXTRA_MAX_CHARS} characters each.` }, { status: 400 })
  const d = parsed.data
  const writes: Array<{ key: string; value: string }> = []
  if (d.teamLine) writes.push({ key: TEAM_LINE_KEY, value: d.teamLine })
  for (const t of LEVEL_TIERS) {
    const v = d.extras?.[t]
    if (v) writes.push({ key: levelExtraKey(t), value: parseExtraLines(v.join('\n')).join('\n') })
  }
  for (const w of writes) await prisma.siteSetting.upsert({ where: { key: w.key }, update: { value: w.value }, create: w })
  await logAudit({ userId: gate.userId, action: 'vip.levels.update', entityType: 'SiteSetting', entityId: 'vip.levels', metadata: Object.fromEntries(writes.map((w) => [w.key, w.value])) })
  invalidateVipPublic()
  purgeEdgeHtml('vip-levels')
  return NextResponse.json({ ok: true }, { headers: noStore })
}
