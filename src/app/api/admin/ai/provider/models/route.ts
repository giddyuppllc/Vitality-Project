import { NextRequest } from 'next/server'
import { checkRateLimitKey } from '@/lib/rate-limit'
import { draftConnection } from '@/lib/ai/config'
import { AiError, listModels } from '@/lib/ai/providers'
import { aiAdmin, aiJson, readJson } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

/** POST — "Fetch models": the model ids the provider lists for this key (form values, stored key unless a new one is typed). */
export async function POST(req: NextRequest) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  if (!checkRateLimitKey(`ai-admin-models:${gate.admin.id}`, { limit: 10, windowMs: 60_000 }).allowed) {
    return aiJson({ ok: false, code: 'rate_limited', error: 'Too many requests — wait a minute.' }, 429)
  }
  const body = (await readJson(req)) ?? {}
  const d = await draftConnection(body)
  if (!d.ok) return aiJson({ ok: false, code: 'bad_request', error: d.error }, 400)
  try {
    return aiJson({ ok: true, models: await listModels(d.conn) })
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError('bad_response')
    return aiJson({ ok: false, code: err.code, error: err.message, detail: err.detail })
  }
}
