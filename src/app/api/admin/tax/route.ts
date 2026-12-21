import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { MAX_TAX_RATE, STATE_TAX_RATES, TAX_B2B_EXEMPT_KEY, TAX_RATE_PREFIX } from '@/lib/tax'

export const dynamic = 'force-dynamic'

/**
 * Admin → Settings → Sales tax. Writes the rows lib/tax.ts calculateTaxAsync
 * reads at checkout:
 *   taxRate.<STATE>  a fraction (0.06 = 6%) replacing the built-in rate
 *   taxB2BExempt     "true" = no tax on orders placed for a business account
 * Every change is audit-logged (action settings.update, like the other Settings).
 */

async function admin() {
  const session = await getServerSession(authOptions)
  return session && session.user.role === 'ADMIN' ? session : null
}

const pct = (rate: number | null) => (rate == null ? null : `${+(rate * 100).toFixed(4)}%`)

async function audit(
  session: NonNullable<Awaited<ReturnType<typeof admin>>>,
  key: string,
  from: string | null,
  to: string | null,
) {
  if (from === to) return
  await logAudit({
    userId: session.user.id,
    userEmail: session.user.email,
    action: 'settings.update',
    entityType: 'SiteSetting',
    metadata: { changes: [{ key, from, to }] },
  })
}

function parseState(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : ''
  return s in STATE_TAX_RATES ? s : null
}

export async function GET() {
  if (!(await admin())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const rows = await prisma.siteSetting.findMany({
    where: { OR: [{ key: { startsWith: TAX_RATE_PREFIX } }, { key: TAX_B2B_EXEMPT_KEY }] },
  })
  const overrides: Record<string, number> = {}
  let b2bExempt = false
  for (const r of rows) {
    if (r.key === TAX_B2B_EXEMPT_KEY) b2bExempt = r.value === 'true'
    else {
      const state = r.key.slice(TAX_RATE_PREFIX.length)
      const rate = Number.parseFloat(r.value)
      if (state in STATE_TAX_RATES && Number.isFinite(rate)) overrides[state] = rate
    }
  }
  return NextResponse.json({ defaults: STATE_TAX_RATES, overrides, b2bExempt, maxRate: MAX_TAX_RATE })
}

/** Set one state's rate: { state: "FL", ratePercent: 6.5 }. */
export async function POST(req: NextRequest) {
  const session = await admin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null)
  const state = parseState(body?.state)
  if (!state) return NextResponse.json({ error: 'Pick a US state' }, { status: 400 })
  const raw = body?.ratePercent
  const percent = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN
  if (!Number.isFinite(percent) || percent < 0 || percent > MAX_TAX_RATE * 100) {
    return NextResponse.json({ error: `Enter a rate from 0 to ${MAX_TAX_RATE * 100}%` }, { status: 400 })
  }
  const rate = Math.round(percent * 10_000) / 1_000_000 // up to 4 decimals of a percent
  const key = `${TAX_RATE_PREFIX}${state}`
  const before = await prisma.siteSetting.findUnique({ where: { key } })
  await prisma.siteSetting.upsert({ where: { key }, create: { key, value: String(rate) }, update: { value: String(rate) } })
  await audit(session, key, before ? pct(Number.parseFloat(before.value)) : null, pct(rate))
  return NextResponse.json({ success: true, state, rate })
}

/** Remove one state's override (back to the built-in rate): { state: "FL" }. */
export async function DELETE(req: NextRequest) {
  const session = await admin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null)
  const state = parseState(body?.state ?? req.nextUrl.searchParams.get('state'))
  if (!state) return NextResponse.json({ error: 'Pick a US state' }, { status: 400 })
  const key = `${TAX_RATE_PREFIX}${state}`
  const before = await prisma.siteSetting.findUnique({ where: { key } })
  if (before) {
    await prisma.siteSetting.delete({ where: { key } })
    await audit(session, key, pct(Number.parseFloat(before.value)), null)
  }
  return NextResponse.json({ success: true })
}

/** Business-order exemption: { b2bExempt: true | false }. */
export async function PUT(req: NextRequest) {
  const session = await admin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null)
  if (typeof body?.b2bExempt !== 'boolean') {
    return NextResponse.json({ error: 'b2bExempt must be on or off' }, { status: 400 })
  }
  const value = body.b2bExempt ? 'true' : 'false'
  const before = await prisma.siteSetting.findUnique({ where: { key: TAX_B2B_EXEMPT_KEY } })
  await prisma.siteSetting.upsert({
    where: { key: TAX_B2B_EXEMPT_KEY },
    create: { key: TAX_B2B_EXEMPT_KEY, value },
    update: { value },
  })
  await audit(session, TAX_B2B_EXEMPT_KEY, before?.value ?? null, value)
  return NextResponse.json({ success: true, b2bExempt: body.b2bExempt })
}
