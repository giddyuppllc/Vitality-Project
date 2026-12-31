import { NextRequest } from 'next/server'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { checkRateLimitKey } from '@/lib/rate-limit'
import { MEMBER_ERROR, prepareTurn } from '@/lib/ai/clubhouse'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST { conversationId?, message, stream? } — one turn with the clubhouse
 * assistant. Streams Server-Sent Events by default:
 *   {type:'start', conversationId} · {type:'delta', text} ·
 *   {type:'done', messageId, allowance} · {type:'error', code, message, allowance}
 * With stream:false, answers one JSON body instead.
 * Refusals (tier, allowance, rate limit) are plain JSON with a 4xx status.
 */
export async function POST(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const v = gate.viewer
  const rl = checkRateLimitKey(`vip-ai:${v.userId}`, { limit: 20, windowMs: 60_000 })
  if (!rl.allowed) return vipJson({ error: 'rate_limited', message: MEMBER_ERROR.rate_limited }, { status: 429 })
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return vipJson({ error: 'empty', message: MEMBER_ERROR.empty }, { status: 400 })

  const turn = await prepareTurn(v, { conversationId: body.conversationId, message: body.message })
  if (!turn.ok) return vipJson({ error: turn.code, message: MEMBER_ERROR[turn.code], allowance: turn.allowance ?? null }, { status: turn.status })

  if (body.stream === false) {
    const r = await turn.run()
    if (!r.ok) return vipJson({ error: r.code, message: MEMBER_ERROR[r.code], conversationId: turn.conversationId, allowance: r.allowance }, { status: 502 })
    return vipJson({ conversationId: turn.conversationId, messageId: r.messageId, text: r.text, allowance: r.allowance })
  }

  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true
      const send = (data: unknown) => {
        if (!open) return
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify(data)}\n\n`))
        } catch {
          open = false
        }
      }
      send({ type: 'start', conversationId: turn.conversationId })
      const r = await turn.run((text) => send({ type: 'delta', text }))
      if (r.ok) send({ type: 'done', conversationId: turn.conversationId, messageId: r.messageId, allowance: r.allowance })
      else send({ type: 'error', code: r.code, message: MEMBER_ERROR[r.code], allowance: r.allowance })
      if (open) controller.close()
    },
    cancel() {
      // The member closed the page: run() still finishes, records usage and frees the slot.
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
