import { NextRequest } from 'next/server'
import { logAudit } from '@/lib/audit'
import { getTierAllowances, saveTierAllowances } from '@/lib/ai/allowance'
import { aiAdmin, aiJson, readJson } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

/** GET — monthly token allowance per tier. */
export async function GET() {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  return aiJson({ tiers: await getTierAllowances() })
}

/** PUT { CLUB?: { monthlyTokens, unlimited }, PLUS?: …, PREMIUM?: … } */
export async function PUT(req: NextRequest) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const body = await readJson(req)
  if (!body) return aiJson({ error: 'Invalid request' }, 400)
  const r = await saveTierAllowances(body.tiers ?? body)
  if (!r.ok) return aiJson({ error: r.error }, 400)
  if (Object.keys(r.changed).length) {
    await logAudit({ userId: gate.admin.id, userEmail: gate.admin.email, action: 'ai.allowance.tiers', entityType: 'AiTierAllowance', metadata: r.changed })
  }
  return aiJson({ tiers: await getTierAllowances() })
}
