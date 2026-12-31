import { NextRequest } from 'next/server'
import { logAudit } from '@/lib/audit'
import { getProviderRow, providerView, saveProvider } from '@/lib/ai/config'
import { aiAdmin, aiJson, readJson } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

/** GET — provider settings. The key is never returned: only keySet + its last four characters. */
export async function GET() {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  return aiJson({ provider: providerView(await getProviderRow()) })
}

/** PUT — save provider settings. `apiKey` (write-only) replaces the stored key; `clearKey: true` removes it. */
export async function PUT(req: NextRequest) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const body = await readJson(req)
  if (!body) return aiJson({ error: 'Invalid request' }, 400)
  const r = await saveProvider(body, gate.admin.id)
  if (!r.ok) return aiJson({ error: r.error }, 400)
  let host: string | null = null
  try {
    host = r.view.baseUrl ? new URL(r.view.baseUrl).host : null
  } catch {
    host = null
  }
  // Never the key: only whether it was replaced or cleared.
  await logAudit({
    userId: gate.admin.id,
    userEmail: gate.admin.email,
    action: 'ai.provider.update',
    entityType: 'AiProviderConfig',
    entityId: 'default',
    metadata: { provider: r.view.provider, model: r.view.model, baseUrlHost: host, keyChange: r.keyChange },
  })
  if (r.keyChange) {
    await logAudit({
      userId: gate.admin.id,
      userEmail: gate.admin.email,
      action: r.keyChange === 'replaced' ? 'ai.provider.key_replaced' : 'ai.provider.key_cleared',
      entityType: 'AiProviderConfig',
      entityId: 'default',
      metadata: { provider: r.view.provider },
    })
  }
  return aiJson({ provider: r.view })
}
