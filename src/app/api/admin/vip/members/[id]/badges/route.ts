import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { teamAwardBadge, teamRevokeBadge } from '@/lib/vip/badge-admin'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('award'), badgeKey: z.string().max(120).nullish(), label: z.string().max(80).nullish() }),
  z.object({ op: z.literal('revoke'), badgeKey: z.string().min(1).max(200) }),
])

/** POST /api/admin/vip/members/:id/badges {op: award|revoke} — the team awards or takes back a badge. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid badge request' }, { status: 400 })
  const { id } = await params
  const d = parsed.data
  const r =
    d.op === 'award'
      ? await teamAwardBadge({ userId: id, actorId: gate.userId, badgeKey: d.badgeKey, label: d.label })
      : await teamRevokeBadge({ userId: id, actorId: gate.userId, badgeKey: d.badgeKey })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r)
}
