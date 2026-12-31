import { NextRequest } from 'next/server'
import { z } from 'zod'
import { vipJson } from '@/lib/vip/access'
import { checkRateLimitKey } from '@/lib/rate-limit'

/** Shared bits for /api/vip/coaching/*: body parsing and a per-member write limit. */

export async function readJson<T extends z.ZodTypeAny>(req: NextRequest, schema: T): Promise<{ data: z.infer<T> } | { error: Response }> {
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { error: vipJson({ error: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request' }, { status: 400 }) }
  }
  return { data: parsed.data }
}

export function coachingRateLimit(userId: string): Response | null {
  const r = checkRateLimitKey(`vip:coaching:${userId}`, { limit: 40, windowMs: 10 * 60_000 })
  return r.allowed ? null : vipJson({ error: 'Too many requests. Try again shortly.', retryAfter: r.retryAfter }, { status: 429 })
}
