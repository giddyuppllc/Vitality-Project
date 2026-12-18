import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { checkRateLimit } from '@/lib/rate-limit'
import { EMAIL_PREF_FIELDS, KIND_FIELDS, verifyPrefToken, type EmailPrefField } from '@/lib/vip/email-prefs'

export const dynamic = 'force-dynamic'

const SELECT = Object.fromEntries(EMAIL_PREF_FIELDS.map((f) => [f, true])) as Record<EmailPrefField, true>
const ALL_ON = Object.fromEntries(EMAIL_PREF_FIELDS.map((f) => [f, true])) as Record<EmailPrefField, boolean>

/** GET /api/vip/email-prefs — the signed-in member's clubhouse email preferences. */
export async function GET() {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const p = await prisma.vipProfile.findUnique({ where: { userId: gate.viewer.userId }, select: SELECT })
  return vipJson({ prefs: p ?? ALL_ON })
}

const patchSchema = z.object(
  Object.fromEntries(EMAIL_PREF_FIELDS.map((f) => [f, z.boolean().optional()])) as Record<EmailPrefField, z.ZodOptional<z.ZodBoolean>>,
)

/** PATCH /api/vip/email-prefs — signed-in member toggles their clubhouse emails. */
export async function PATCH(req: NextRequest) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return vipJson({ error: 'Invalid preferences' }, { status: 400 })
  const prefs = await prisma.vipProfile.upsert({
    where: { userId: gate.viewer.userId },
    update: parsed.data,
    create: { userId: gate.viewer.userId, ...parsed.data },
    select: SELECT,
  })
  return vipJson({ ok: true, prefs })
}

const tokenSchema = z.object({ u: z.string().min(1).max(64), k: z.string().max(16), t: z.string().max(128) })

/**
 * The signed token: JSON body {u,k,t} from the /email confirm page, or — for
 * RFC 8058 one-click unsubscribe (the List-Unsubscribe header) — the query
 * string, with the provider's form body `List-Unsubscribe=One-Click`.
 */
async function readToken(req: NextRequest): Promise<unknown> {
  const essence = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (essence === 'application/json') return req.json().catch(() => null)
  const q = req.nextUrl.searchParams
  if (!q.get('u')) return null
  const form = await req.text().catch(() => '')
  if (!/(^|&)List-Unsubscribe=One-Click(&|$)/.test(form)) return null
  return { u: q.get('u'), k: q.get('k'), t: q.get('t') }
}

/**
 * POST /api/vip/email-prefs — one-click opt-out from an email link (no
 * session needed; the HMAC token proves the link came from our email).
 */
export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, 'vip-email-prefs', { limit: 20, windowMs: 60_000 })
  if (!limited.allowed) return vipJson({ error: 'Too many requests' }, { status: 429 })
  const parsed = tokenSchema.safeParse(await readToken(req))
  if (!parsed.success || !verifyPrefToken(parsed.data.u, parsed.data.k, parsed.data.t)) {
    return vipJson({ error: 'This link is not valid. Manage email from your Clubhouse profile.' }, { status: 403 })
  }
  const { u, k } = parsed.data
  const user = await prisma.user.findUnique({ where: { id: u }, select: { id: true } })
  if (!user) return vipJson({ error: 'Not found' }, { status: 404 })
  const data: Partial<Record<EmailPrefField, boolean>> =
    k === 'all'
      ? Object.fromEntries(EMAIL_PREF_FIELDS.map((f) => [f, false]))
      : { [KIND_FIELDS[k as keyof typeof KIND_FIELDS]]: false }
  await prisma.vipProfile.upsert({ where: { userId: u }, update: data, create: { userId: u, ...data } })
  return vipJson({ ok: true })
}
