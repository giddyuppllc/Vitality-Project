import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { memberRateLimit } from '@/lib/vip/guard'
import { getSpaceCard, isSpaceModerator, spaceAction, spaceMembers } from '@/lib/vip/spaces'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ slug: string }> }

/** GET /api/vip/spaces/:slug — the space, its members, and (moderators) pending requests. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const { slug } = await params
  const space = await getSpaceCard(gate.viewer, slug)
  if (!space) return vipJson({ error: 'Not found' }, { status: 404 })
  const mod = await isSpaceModerator(gate.viewer, space.id)
  const [members, pending] = await Promise.all([
    spaceMembers(gate.viewer, space.id),
    mod ? spaceMembers(gate.viewer, space.id, { pending: true }) : Promise.resolve([]),
  ])
  return vipJson({ space, members, pending, canModerate: mod })
}

const schema = z.object({
  action: z.enum(['join', 'leave', 'approve', 'decline', 'remove', 'promote', 'demote']),
  userId: z.string().max(64).nullish(),
})

/**
 * POST /api/vip/spaces/:slug {action, userId?} — join / leave; moderators
 * approve, decline or remove; the team promotes or demotes moderators.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const gate = await requireVipApi('community')
  if (gate.response) return gate.response
  const wait = memberRateLimit(req, 'follow', gate.viewer.userId)
  if (wait) return vipJson({ error: 'Slow down a little.', retryAfter: wait }, { status: 429 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Invalid request' }, { status: 400 })
  const { slug } = await params
  const r = await spaceAction(gate.viewer, slug, parsed.data.action, parsed.data.userId)
  if (!r.ok) return vipJson({ error: r.error }, { status: r.status })
  return vipJson(r)
}
