import { NextRequest } from 'next/server'
import { logAudit } from '@/lib/audit'
import { getAssistant, isAssistantKey, saveAssistant } from '@/lib/ai/config'
import { aiAdmin, aiJson, readJson } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ key: string }> }

/** GET — one assistant ("store" = Vita on the store, "clubhouse" = the members' assistant). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const { key } = await params
  if (!isAssistantKey(key)) return aiJson({ error: 'Not found' }, 404)
  return aiJson({ assistant: await getAssistant(key) })
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const { key } = await params
  if (!isAssistantKey(key)) return aiJson({ error: 'Not found' }, 404)
  const body = await readJson(req)
  if (!body) return aiJson({ error: 'Invalid request' }, 400)
  const r = await saveAssistant(key, body)
  if (!r.ok) return aiJson({ error: r.error }, 400)
  await logAudit({
    userId: gate.admin.id,
    userEmail: gate.admin.email,
    action: 'ai.assistant.update',
    entityType: 'AiAssistant',
    entityId: key,
    metadata: { changed: r.changed, enabled: r.assistant.enabled, tiers: r.assistant.tiers },
  })
  return aiJson({ assistant: r.assistant })
}
