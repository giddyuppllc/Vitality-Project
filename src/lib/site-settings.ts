import { prisma } from '@/lib/prisma'
import { cached, invalidateTags, registerWarmer } from '@/lib/data-cache'
import { purgeEdgeHtml } from '@/lib/cloudflare-purge'

/**
 * The admin Settings page (src/app/admin/settings) — read side.
 *
 * Every value the owner edits there is read through this module, so the
 * Settings page really drives the site. Precedence for each value:
 *
 *   admin setting (site_settings row)  →  server env var  →  built-in default
 *
 * With no admin setting saved, every value equals what the site used before
 * these settings were wired up (env var, then the same default).
 *
 * The rows are the same for every visitor, so they are kept in the shared
 * data cache (lib/data-cache) under SITE_SETTINGS_TAG; a save on the Settings
 * page invalidates it at once (invalidateSiteSettings). A copy of the last
 * loaded values is also kept for the few synchronous readers (the email
 * template shell, the maintenance page) — see siteConfigSnapshot().
 */

export const SITE_SETTINGS_TAG = 'site-settings'
const TTL_MS = 5 * 60_000
/** Served while a background reload runs after the TTL (saves invalidate at once). */
const STALE_MS = 24 * 60 * 60_000

export const DEFAULT_SITE_NAME = 'The Vitality Project'
export const DEFAULT_CONTACT_EMAIL = 'vital@vitalityproject.global'
export const DEFAULT_COMPANY_ADDRESS = 'The Vitality Project · Research-grade peptides · Florida, USA'
export const DEFAULT_AFFILIATE_COOKIE_DAYS = 30
export const DEFAULT_COMMISSION_RATE = 0.1
/** Stock at or below this counts as low (alerts, dashboard). */
export const DEFAULT_LOW_STOCK_THRESHOLD = 5
/** Days after an order was placed during which a return can be requested (when returns are on). */
export const DEFAULT_RETURN_WINDOW_DAYS = 30

/** site_settings keys read here (all written by /api/admin/settings). */
export const SITE_CONFIG_KEYS = [
  'siteName',
  'siteEmail',
  'maintenanceMode',
  'affiliateCookieDays',
  'defaultCommissionRate',
  'lowStockThreshold',
  // Returns (off by default: the published policy is all sales final)
  'returnsEnabled',
  'returnWindowDays',
  // Refer a friend (store credit, dollars; 0/blank = programme off)
  'referralRewardReferrer',
  'referralRewardFriend',
  // Alerts & contacts
  'adminEmail',
  'ownerSmsNumber',
  'fulfillmentEmail',
  'emailReplyTo',
  'companyAddress',
  // Bank transfer (wholesale invoices only)
  'achBankName',
  'achAccountName',
  'achRouting',
  'achAccount',
  'wireBankName',
  'wireBeneficiary',
  'wireAccount',
  'wireRouting',
  'wireSwift',
] as const

export type SiteConfigKey = (typeof SITE_CONFIG_KEYS)[number]
export type SiteConfigRows = Partial<Record<SiteConfigKey, string>>

export interface BankDetails {
  ach: { bankName: string; accountName: string; routing: string; account: string } | null
  wire: { bankName: string; beneficiary: string; routing: string; account: string; swift: string } | null
}

export interface SiteConfig {
  siteName: string
  /** Public contact address (shown on the store and in emails). */
  contactEmail: string
  /** Reply-To on store emails. */
  replyTo: string
  maintenanceMode: boolean
  affiliateCookieDays: number
  /** Fraction, e.g. 0.1 = 10%. */
  defaultCommissionRate: number
  /** Units at or below which a size is "low stock" (0–1000). */
  lowStockThreshold: number
  /** Customers may request a return (RMA). OFF unless the owner turns it on. */
  returnsEnabled: boolean
  /** Days after an order is placed that a return can be requested (1–365). */
  returnWindowDays: number
  /** Refer-a-friend store credit in cents; enabled when either side is > 0. */
  referral: { referrerCents: number; friendCents: number; enabled: boolean }
  /** Owner alert email; null = not configured (bell alerts still work). */
  adminEmail: string | null
  /** Owner SMS alert number; null = SMS alerts off. */
  ownerSmsNumber: string | null
  fulfillmentEmail: string
  companyAddress: string
  bank: BankDetails
}

const env = (name: string) => process.env[name]
const nonEmpty = (v: string | undefined | null) => {
  const t = v?.trim()
  return t ? t : null
}

function parseDays(v: string | undefined | null): number | null {
  const t = v?.trim()
  if (!t || !/^\d+$/.test(t)) return null
  const n = Number.parseInt(t, 10)
  return n >= 1 && n <= 365 ? n : null
}

/** Whole units 0–1000; anything else = default. */
function parseThreshold(v: string | undefined | null): number | null {
  const t = v?.trim()
  if (!t || !/^\d+$/.test(t)) return null
  const n = Number.parseInt(t, 10)
  return n <= 1000 ? n : null
}

/** Dollars 0–1000 (two decimals) → cents; anything else = 0 (off). */
export function parseRewardDollars(v: string | undefined | null): number {
  const t = v?.trim()
  if (!t || !/^\d+(\.\d{1,2})?$/.test(t)) return 0
  const n = Math.round(Number(t) * 100)
  return n <= 100_000 ? n : 0
}

/** Admin enters a percent ("12.5"); stored as entered; returned as a fraction. */
function parsePercent(v: string | undefined | null): number | null {
  const t = v?.trim()
  if (!t) return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0 || n > 100) return null
  return Math.round(n * 100) / 10_000
}

/** Pure: turn saved rows + the environment into the values the site uses. */
export function resolveSiteConfig(rows: SiteConfigRows): SiteConfig {
  const r = (k: SiteConfigKey) => nonEmpty(rows[k])
  const siteEmail = r('siteEmail')

  const achRouting = r('achRouting')
  const achAccount = r('achAccount')
  const wireRouting = r('wireRouting')
  const wireAccount = r('wireAccount')

  return {
    siteName: r('siteName') ?? DEFAULT_SITE_NAME,
    contactEmail: siteEmail ?? DEFAULT_CONTACT_EMAIL,
    replyTo: r('emailReplyTo') ?? siteEmail ?? nonEmpty(env('EMAIL_REPLY_TO')) ?? DEFAULT_CONTACT_EMAIL,
    maintenanceMode: r('maintenanceMode') === 'true',
    affiliateCookieDays:
      parseDays(rows.affiliateCookieDays) ?? parseDays(env('AFFILIATE_COOKIE_DAYS')) ?? DEFAULT_AFFILIATE_COOKIE_DAYS,
    defaultCommissionRate: parsePercent(rows.defaultCommissionRate) ?? DEFAULT_COMMISSION_RATE,
    lowStockThreshold: parseThreshold(rows.lowStockThreshold) ?? DEFAULT_LOW_STOCK_THRESHOLD,
    returnsEnabled: r('returnsEnabled') === 'true',
    returnWindowDays: parseDays(rows.returnWindowDays) ?? DEFAULT_RETURN_WINDOW_DAYS,
    referral: (() => {
      const referrerCents = parseRewardDollars(rows.referralRewardReferrer)
      const friendCents = parseRewardDollars(rows.referralRewardFriend)
      return { referrerCents, friendCents, enabled: referrerCents > 0 || friendCents > 0 }
    })(),
    adminEmail: r('adminEmail') ?? nonEmpty(env('ADMIN_EMAIL')),
    ownerSmsNumber: r('ownerSmsNumber') ?? nonEmpty(env('OWNER_SMS_NUMBER')),
    // `??` on the env var on purpose: same as before this was a setting.
    fulfillmentEmail: r('fulfillmentEmail') ?? env('FULFILLMENT_EMAIL') ?? DEFAULT_CONTACT_EMAIL,
    companyAddress: r('companyAddress') ?? nonEmpty(env('COMPANY_ADDRESS')) ?? DEFAULT_COMPANY_ADDRESS,
    bank: {
      // Shown only when the numbers a payer needs are both filled in.
      ach:
        achRouting && achAccount
          ? { bankName: r('achBankName') ?? '', accountName: r('achAccountName') ?? '', routing: achRouting, account: achAccount }
          : null,
      wire:
        wireRouting && wireAccount
          ? {
              bankName: r('wireBankName') ?? '',
              beneficiary: r('wireBeneficiary') ?? '',
              routing: wireRouting,
              account: wireAccount,
              swift: r('wireSwift') ?? '',
            }
          : null,
    },
  }
}

type Snapshot = { config: SiteConfig }
const g = globalThis as unknown as { __vpSiteConfig?: Snapshot }

async function loadRows(): Promise<SiteConfigRows> {
  const rows = await prisma.siteSetting.findMany({
    where: { key: { in: [...SITE_CONFIG_KEYS] } },
    select: { key: true, value: true },
  })
  return Object.fromEntries(rows.map((row) => [row.key, row.value])) as SiteConfigRows
}

/** The live Settings-page values (cached; invalidated on every save). */
export async function getSiteConfig(): Promise<SiteConfig> {
  // `next build` has no database: pages prerendered then use env/defaults.
  if (process.env.NEXT_PHASE === 'phase-production-build') return siteConfigSnapshot()
  let rows: SiteConfigRows
  try {
    rows = await cached('site-config:rows', [SITE_SETTINGS_TAG], TTL_MS, loadRows, { staleMs: STALE_MS })
  } catch (err) {
    // Database unreachable (or a build without one): the last loaded values,
    // else env/defaults — never take a page or an email down over this.
    console.error('[site-settings] could not load settings:', err)
    return siteConfigSnapshot()
  }
  const config = resolveSiteConfig(rows)
  g.__vpSiteConfig = { config }
  return config
}

/**
 * Synchronous read of the last loaded values, for code that cannot await
 * (the email template shell). Before the first load in this process it is the
 * env/default resolution — exactly what those readers used before.
 */
export function siteConfigSnapshot(): SiteConfig {
  return g.__vpSiteConfig?.config ?? resolveSiteConfig({})
}

/** Call after writing any Settings row. Reloads so the snapshot is current too. */
export async function invalidateSiteSettings(): Promise<void> {
  invalidateTags(SITE_SETTINGS_TAG)
  // The site name and contact address are in every store page's HTML.
  purgeEdgeHtml('site-settings')
  await getSiteConfig().catch(() => undefined)
}

registerWarmer(SITE_SETTINGS_TAG, 'site-config', () => getSiteConfig())

/** Owner alert email recipient (setting → ADMIN_EMAIL env), or null. */
export async function ownerAlertEmail(): Promise<string | null> {
  return (await getSiteConfig()).adminEmail
}
