import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminApi } from '@/lib/vip/access'
import { logAudit } from '@/lib/audit'
import { cleanTerms, getFilterTerms, saveFilterTerms, syncFilterTerms } from '@/lib/vip/filters'
import { scanContent } from '@/lib/community-compliance'

export const dynamic = 'force-dynamic'

/** GET /api/admin/vip/filters — the team's block and review lists. */
export async function GET() {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  return NextResponse.json(await getFilterTerms())
}

const putSchema = z.object({ block: z.string().max(20_000), review: z.string().max(20_000) })

/** PUT /api/admin/vip/filters {block, review} — one term per line; replaces both lists. */
export async function PUT(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = putSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid lists' }, { status: 400 })
  const block = cleanTerms(parsed.data.block)
  if (!block.ok) return NextResponse.json({ error: `Block list: ${block.error}` }, { status: 400 })
  const review = cleanTerms(parsed.data.review)
  if (!review.ok) return NextResponse.json({ error: `Review list: ${review.error}` }, { status: 400 })
  await saveFilterTerms({ block: block.terms, review: review.terms })
  await logAudit({ userId: gate.userId, action: 'vip.filters.update', entityType: 'SiteSetting', entityId: 'vip.filters', metadata: { block: block.terms.length, review: review.terms.length } })
  return NextResponse.json({ ok: true, block: block.terms, review: review.terms })
}

const testSchema = z.object({ text: z.string().min(1).max(5000) })

/** POST /api/admin/vip/filters {text} — what the filter would do with this text (built-in + team rules). */
export async function POST(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const parsed = testSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter some text to test' }, { status: 400 })
  await syncFilterTerms(true)
  const r = scanContent(parsed.data.text)
  return NextResponse.json({ action: r.action, category: r.category ?? null, matched: r.matched ?? null })
}
