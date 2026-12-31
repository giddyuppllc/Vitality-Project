import { NextRequest } from 'next/server'
import { checkRateLimitKey } from '@/lib/rate-limit'
import { draftConnection } from '@/lib/ai/config'
import { AiError, chat } from '@/lib/ai/providers'
import { aiAdmin, aiJson, readJson } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

/**
 * POST — "Test connection": one tiny request with the form's values (the
 * stored key unless a new one is typed). Answers ok + the reply and token
 * counts, or the mapped error. Not counted against any member.
 */
export async function POST(req: NextRequest) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  if (!checkRateLimitKey(`ai-admin-test:${gate.admin.id}`, { limit: 10, windowMs: 60_000 }).allowed) {
    return aiJson({ ok: false, code: 'rate_limited', error: 'Too many tests — wait a minute.' }, 429)
  }
  const body = (await readJson(req)) ?? {}
  const d = await draftConnection(body)
  if (!d.ok) return aiJson({ ok: false, code: 'bad_request', error: d.error }, 400)
  const started = Date.now()
  try {
    const r = await chat(d.conn, {
      system: 'You are a connection test. Reply with the single word: OK',
      messages: [{ role: 'user', content: 'Connection test. Reply with OK.' }],
      maxTokens: 32,
      temperature: 0,
    })
    return aiJson({ ok: true, reply: r.text.slice(0, 200), usage: r.usage, ms: Date.now() - started })
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError('bad_response')
    return aiJson({ ok: false, code: err.code, error: err.message, detail: err.detail, ms: Date.now() - started })
  }
}
