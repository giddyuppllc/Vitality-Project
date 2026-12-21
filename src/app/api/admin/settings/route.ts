import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { invalidateSiteSettings, resolveSiteConfig } from '@/lib/site-settings'
import { setMaintenanceSnapshot } from '@/lib/maintenance'

export const dynamic = 'force-dynamic'

/**
 * The keys the admin Settings page edits — and the ONLY keys this route will
 * write. site_settings also holds internal state (cron markers, outreach
 * markers, storefront snapshots, tax overrides); the old route upserted any
 * key it was sent, unaudited, including the Zelle payment destination.
 */
const EDITABLE_KEYS = new Set([
  'siteName',
  'siteEmail',
  'affiliateCookieDays',
  'defaultCommissionRate',
  'lowStockThreshold',
  'returnsEnabled',
  'returnWindowDays',
  'referralRewardReferrer',
  'referralRewardFriend',
  'freeShippingThreshold',
  'maintenanceMode',
  'fulfillmentAutoNotify',
  'zelleEmail',
  'zelleDisplayName',
  'zellePhone',
  'achBankName',
  'achAccountName',
  'achRouting',
  'achAccount',
  'wireBankName',
  'wireBeneficiary',
  'wireAccount',
  'wireRouting',
  'wireSwift',
  // Alerts & contacts (each falls back to its server env var when blank)
  'adminEmail',
  'ownerSmsNumber',
  'fulfillmentEmail',
  'emailReplyTo',
  'companyAddress',
])

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMAIL_KEYS = new Set(['siteEmail', 'adminEmail', 'fulfillmentEmail', 'emailReplyTo'])
const LABELS: Record<string, string> = {
  siteEmail: 'Contact email',
  adminEmail: 'Owner alert email',
  fulfillmentEmail: 'Fulfillment email',
  emailReplyTo: 'Reply-to email',
}

/** A message when `value` is not acceptable for `key`; blank is always allowed (= default). */
function invalid(key: string, value: string): string | null {
  if (!value) return null
  if (EMAIL_KEYS.has(key) && !EMAIL_RE.test(value)) return `${LABELS[key] ?? key}: enter a valid email address`
  if (key === 'affiliateCookieDays' && !(/^\d+$/.test(value) && +value >= 1 && +value <= 365)) {
    return 'Cookie duration: enter whole days from 1 to 365'
  }
  if (key === 'defaultCommissionRate' && !(Number.isFinite(Number(value)) && +value >= 0 && +value <= 100)) {
    return 'Default commission: enter a percent from 0 to 100'
  }
  if (key === 'lowStockThreshold' && !(/^\d+$/.test(value) && +value <= 1000)) {
    return 'Low-stock level: enter whole units from 0 to 1000'
  }
  if (key === 'returnWindowDays' && !(/^\d+$/.test(value) && +value >= 1 && +value <= 365)) {
    return 'Return window: enter whole days from 1 to 365'
  }
  if (key === 'returnsEnabled' && value !== 'true') return 'returnsEnabled: must be on or off'
  if ((key === 'referralRewardReferrer' || key === 'referralRewardFriend') && !(/^\d+(\.\d{1,2})?$/.test(value) && +value <= 1000)) {
    return 'Referral reward: enter dollars from 0 to 1000'
  }
  if (key === 'ownerSmsNumber' && !/^\+?[0-9 ().-]{7,20}$/.test(value)) return 'Alert phone: enter a phone number'
  if ((key === 'maintenanceMode' || key === 'fulfillmentAutoNotify') && value !== 'true') {
    return `${key}: must be on or off`
  }
  return null
}

/** Bank account numbers are masked in the audit trail. */
const MASKED_KEYS = new Set(['achAccount', 'wireAccount', 'achRouting', 'wireRouting'])
const mask = (key: string, v: string | null) =>
  v == null ? null : MASKED_KEYS.has(key) && v.length > 4 ? `••••${v.slice(-4)}` : v

const MAX_VALUE_LENGTH = 500

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Send an object of settings' }, { status: 400 })
  }

  const entries = Object.entries(body as Record<string, unknown>)
  const unknown = entries.filter(([k]) => !EDITABLE_KEYS.has(k)).map(([k]) => k)
  if (unknown.length) {
    return NextResponse.json({ error: `Not an editable setting: ${unknown.join(', ')}` }, { status: 400 })
  }
  const values: [string, string][] = []
  for (const [key, raw] of entries) {
    if (raw !== null && typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') {
      return NextResponse.json({ error: `${key}: must be text` }, { status: 400 })
    }
    const value = raw == null ? '' : String(raw).trim()
    if (value.length > MAX_VALUE_LENGTH) {
      return NextResponse.json({ error: `${key}: too long` }, { status: 400 })
    }
    const bad = invalid(key, value)
    if (bad) return NextResponse.json({ error: bad }, { status: 400 })
    values.push([key, value])
  }
  if (!values.length) return NextResponse.json({ success: true })

  const before = await prisma.siteSetting.findMany({ where: { key: { in: values.map(([k]) => k) } } })
  const prev = new Map(before.map((s) => [s.key, s.value]))

  await prisma.$transaction(
    values.map(([key, value]) =>
      prisma.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } }),
    ),
  )

  // The new values apply at once: shared settings cache, and the proxy's
  // in-memory maintenance flag.
  await invalidateSiteSettings()
  const saved = new Map(values)
  if (saved.has('maintenanceMode') || saved.has('siteName')) {
    const after = await prisma.siteSetting.findMany({ where: { key: { in: ['maintenanceMode', 'siteName'] } } })
    const m = new Map(after.map((r) => [r.key, r.value]))
    setMaintenanceSnapshot(m.get('maintenanceMode') === 'true', m.get('siteName') ?? '')
  }

  const changes = values
    .filter(([k, v]) => (prev.get(k) ?? '') !== v)
    .map(([key, v]) => ({ key, from: mask(key, prev.get(key) ?? null), to: mask(key, v) }))
  if (changes.length) {
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'settings.update',
      entityType: 'SiteSetting',
      metadata: { changes },
    })
  }
  return NextResponse.json({ success: true })
}

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const settings = await prisma.siteSetting.findMany({ where: { key: { in: [...EDITABLE_KEYS] } } })
  const result = Object.fromEntries(settings.map((s) => [s.key, s.value]))
  // What the site uses when a field is left blank (server env, else built-in),
  // so the page can say so next to each field.
  const d = resolveSiteConfig({})
  const defaults = {
    siteName: d.siteName,
    siteEmail: d.contactEmail,
    emailReplyTo: process.env.EMAIL_REPLY_TO?.trim() || d.contactEmail,
    adminEmail: d.adminEmail ?? '',
    ownerSmsNumber: d.ownerSmsNumber ?? '',
    fulfillmentEmail: d.fulfillmentEmail,
    companyAddress: d.companyAddress,
    affiliateCookieDays: String(d.affiliateCookieDays),
    defaultCommissionRate: String(+(d.defaultCommissionRate * 100).toFixed(2)),
    lowStockThreshold: String(d.lowStockThreshold),
    returnWindowDays: String(d.returnWindowDays),
    referralRewardReferrer: '0',
    referralRewardFriend: '0',
  }
  return NextResponse.json({ ...result, __defaults: defaults })
}
