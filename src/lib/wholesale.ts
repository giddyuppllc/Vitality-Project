import type { WholesaleAccount, WholesaleStatus } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { productImage } from '@/lib/product-image'

// ──────────────────────────────────────────────────────────────────────────
// Wholesale (vitalityproject.global/wholesale)
//
// A business asks to buy wholesale (/wholesale → WholesaleAccount PENDING),
// an admin approves it (/admin/wholesale), and the approved login orders from
// /wholesale/portal. Orders are invoiced: Zelle, or "send me a pay link"
// (the store owner sends one by hand). Shipping and any tax go on the invoice.
//
// Wholesale prices live in ProductEconomics.wholesalePrice (admin-only table;
// null = not offered wholesale). Only `wholesalePrice` ever leaves this module
// — supplierCost / marketMedian / supplierRef / notes are never selected here.
// ──────────────────────────────────────────────────────────────────────────

export const WHOLESALE_MIN_SETTING = 'wholesale.minOrderCents'

// Client-safe constants live in wholesale-shared.ts (no Prisma import).
export * from '@/lib/wholesale-shared'
import {
  BUSINESS_TYPES,
  DEFAULT_WHOLESALE_MIN_CENTS,
  INFO_REQUEST_ITEM_KEYS,
  US_STATES,
  VOLUME_BANDS,
  WHOLESALE_PAYMENT_METHODS,
} from '@/lib/wholesale-shared'

// ─── Settings ─────────────────────────────────────────────────────────────

/** The wholesale order minimum in cents (site_settings, default $5,000). */
export async function getWholesaleMinOrderCents(): Promise<number> {
  const row = await prisma.siteSetting.findUnique({ where: { key: WHOLESALE_MIN_SETTING } })
  const n = row ? Number.parseInt(row.value, 10) : NaN
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_WHOLESALE_MIN_CENTS
}

// ─── Access ───────────────────────────────────────────────────────────────

export type WholesaleAccess =
  | { kind: 'anonymous' }
  | { kind: 'none'; email: string }
  | { kind: 'account'; status: WholesaleStatus; account: WholesaleAccount; approved: boolean }

/**
 * What the signed-in visitor may see of the wholesale portal.
 * Ordering requires an APPROVED account LINKED to this login (userId) — an
 * email match alone only shows the visitor their application status.
 */
export async function getWholesaleAccess(
  user: { id: string; email?: string | null } | null | undefined,
): Promise<WholesaleAccess> {
  if (!user?.id) return { kind: 'anonymous' }
  const linked = await prisma.wholesaleAccount.findUnique({ where: { userId: user.id } })
  if (linked) {
    return { kind: 'account', status: linked.status, account: linked, approved: linked.status === 'APPROVED' }
  }
  const email = (user.email ?? '').trim().toLowerCase()
  if (email) {
    const byEmail = await prisma.wholesaleAccount.findUnique({ where: { email } })
    // Not linked to this login: status only, never ordering.
    if (byEmail) return { kind: 'account', status: byEmail.status, account: byEmail, approved: false }
  }
  return { kind: 'none', email }
}

// ─── Account quotes ───────────────────────────────────────────────────────

/** One account's quoted override for one product size. */
export interface QuoteOverride {
  price: number | null
  offered: boolean
}

const sizeKey = (productId: string, variantKey: string) => `${productId}:${variantKey}`

/**
 * The price an account pays for one size: its quote when it has one, else the
 * standard wholesale price. null = not offered to this account.
 */
export function effectiveWholesalePrice(standard: number | null | undefined, quote: QuoteOverride | undefined): number | null {
  if (quote) {
    if (!quote.offered) return null
    if (quote.price != null && Number.isInteger(quote.price) && quote.price > 0) return quote.price
  }
  return standard != null && Number.isInteger(standard) && standard > 0 ? standard : null
}

/** This account's quote rows, keyed "<productId>:<variantKey>". */
export async function getAccountQuote(accountId: string | null | undefined): Promise<Map<string, QuoteOverride>> {
  if (!accountId) return new Map()
  const rows = await prisma.wholesaleQuotePrice.findMany({
    where: { accountId },
    select: { productId: true, variantKey: true, price: true, offered: true },
  })
  return new Map(rows.map((r) => [sizeKey(r.productId, r.variantKey), { price: r.price, offered: r.offered }]))
}

// ─── Catalogue ────────────────────────────────────────────────────────────

export interface WholesaleCatalogueLine {
  productId: string
  variantId: string | null
  name: string
  size: string | null
  image: string
  unitPrice: number // cents
}

const catalogueProductSelect = {
  name: true,
  status: true,
  images: { select: { url: true }, orderBy: { position: 'asc' as const }, take: 1 },
  variants: { select: { id: true, name: true } },
}

/**
 * Every ACTIVE product / size this account may order, at ITS price: the
 * account's quoted price where it has one, else the standard wholesale price;
 * sizes quoted as "not offered" are left out. Without an account id, the
 * standard list. Sizes are matched on variantKey (the variant id, or "" for a
 * product sold without sizes); a key for a size that no longer belongs to the
 * product, or a "" key on a product that has sizes, is not orderable.
 */
export async function getWholesaleCatalogue(accountId?: string | null): Promise<WholesaleCatalogueLine[]> {
  const [standard, quoted] = await Promise.all([
    prisma.productEconomics.findMany({
      where: { wholesalePrice: { gt: 0 }, product: { status: 'ACTIVE' } },
      select: { productId: true, variantKey: true, wholesalePrice: true, product: { select: catalogueProductSelect } },
    }),
    accountId
      ? prisma.wholesaleQuotePrice.findMany({
          where: { accountId, product: { status: 'ACTIVE' } },
          select: { productId: true, variantKey: true, price: true, offered: true, product: { select: catalogueProductSelect } },
        })
      : Promise.resolve([]),
  ])

  type Candidate = { productId: string; variantKey: string; standard: number | null; quote?: QuoteOverride; product: (typeof standard)[number]['product'] }
  const candidates = new Map<string, Candidate>()
  for (const r of standard) {
    candidates.set(sizeKey(r.productId, r.variantKey), { productId: r.productId, variantKey: r.variantKey, standard: r.wholesalePrice, product: r.product })
  }
  for (const q of quoted) {
    const k = sizeKey(q.productId, q.variantKey)
    const c = candidates.get(k)
    if (c) c.quote = { price: q.price, offered: q.offered }
    else candidates.set(k, { productId: q.productId, variantKey: q.variantKey, standard: null, quote: { price: q.price, offered: q.offered }, product: q.product })
  }

  const lines: WholesaleCatalogueLine[] = []
  for (const c of candidates.values()) {
    const unitPrice = effectiveWholesalePrice(c.standard, c.quote)
    if (unitPrice == null) continue
    const p = c.product
    let size: string | null = null
    if (c.variantKey) {
      const v = p.variants.find((x) => x.id === c.variantKey)
      if (!v) continue
      size = v.name
    } else if (p.variants.length > 0) {
      continue
    }
    lines.push({
      productId: c.productId,
      variantId: c.variantKey || null,
      name: p.name,
      size,
      image: productImage(p),
      unitPrice,
    })
  }
  return lines.sort((a, b) => a.name.localeCompare(b.name) || (a.size ?? '').localeCompare(b.size ?? '', undefined, { numeric: true }))
}

// ─── Server-side pricing ──────────────────────────────────────────────────

export class WholesaleLineError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WholesaleLineError'
  }
}

export interface PricedWholesaleLine {
  productId: string
  variantId: string | null
  name: string
  sku: string | null
  price: number
  quantity: number
  total: number
}

/**
 * Prices an order from the database only — whatever price the client sent is
 * never read. With an account id, that account's quoted prices apply (and
 * sizes quoted "not offered" are refused); otherwise the standard wholesale
 * prices. Duplicate lines are merged. Any line that is not an ACTIVE product /
 * size with a price for this account is refused (WholesaleLineError).
 */
export async function priceWholesaleLines(
  input: Array<{ productId: string; variantId?: string | null; quantity: number }>,
  accountId?: string | null,
): Promise<{ lines: PricedWholesaleLine[]; subtotal: number }> {
  const merged = new Map<string, { productId: string; variantId: string | null; quantity: number }>()
  for (const l of input) {
    const variantId = l.variantId || null
    const key = `${l.productId}:${variantId ?? ''}`
    const prev = merged.get(key)
    if (prev) prev.quantity += l.quantity
    else merged.set(key, { productId: l.productId, variantId, quantity: l.quantity })
  }
  const wanted = [...merged.values()]
  if (wanted.length === 0) throw new WholesaleLineError('Add at least one item to your order.')

  const [products, quote] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: [...new Set(wanted.map((w) => w.productId))] } },
      select: {
        id: true,
        name: true,
        sku: true,
        status: true,
        variants: { select: { id: true, name: true, sku: true } },
        economics: { select: { variantKey: true, wholesalePrice: true } },
      },
    }),
    getAccountQuote(accountId),
  ])

  const lines: PricedWholesaleLine[] = []
  for (const w of wanted) {
    const p = products.find((x) => x.id === w.productId)
    if (!p || p.status !== 'ACTIVE') throw new WholesaleLineError('One of the items in your order is no longer available.')
    const variant = w.variantId ? p.variants.find((v) => v.id === w.variantId) : null
    if (w.variantId && !variant) throw new WholesaleLineError(`The selected size of ${p.name} is no longer available.`)
    if (!w.variantId && p.variants.length > 0) throw new WholesaleLineError(`Please choose a size for ${p.name}.`)
    const variantKey = w.variantId ?? ''
    const econ = p.economics.find((e) => e.variantKey === variantKey)
    const price = effectiveWholesalePrice(econ?.wholesalePrice ?? null, quote.get(sizeKey(p.id, variantKey)))
    if (price == null) {
      throw new WholesaleLineError(`${p.name}${variant ? ` — ${variant.name}` : ''} is not available wholesale.`)
    }
    if (!Number.isInteger(w.quantity) || w.quantity < 1 || w.quantity > 100_000) {
      throw new WholesaleLineError(`Check the quantity for ${p.name}.`)
    }
    lines.push({
      productId: p.id,
      variantId: variant?.id ?? null,
      name: p.name + (variant ? ` — ${variant.name}` : ''),
      sku: variant?.sku ?? p.sku ?? null,
      price,
      quantity: w.quantity,
      total: price * w.quantity,
    })
  }
  return { lines, subtotal: lines.reduce((s, l) => s + l.total, 0) }
}

// ─── Admin quote editor ───────────────────────────────────────────────────

export interface QuoteEditorRow {
  productId: string
  variantKey: string
  name: string
  size: string | null
  retail: number // cents, the store price (reference)
  standard: number | null // standard wholesale price, cents
  mode: 'standard' | 'custom' | 'off'
  price: number | null // custom price, cents
}

/**
 * Every ACTIVE product size, with its standard wholesale price and this
 * account's override, for the admin quote editor. Retail and the standard
 * wholesale price only — never cost or market figures.
 */
export async function getQuoteEditorRows(accountId: string): Promise<QuoteEditorRow[]> {
  const [products, quote] = await Promise.all([
    prisma.product.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        price: true,
        variants: { select: { id: true, name: true, price: true } },
        economics: { select: { variantKey: true, wholesalePrice: true } },
      },
    }),
    getAccountQuote(accountId),
  ])
  const rows: QuoteEditorRow[] = []
  for (const p of products) {
    const sizes = p.variants.length
      ? [...p.variants]
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
          .map((v) => ({ key: v.id, size: v.name as string | null, retail: v.price }))
      : [{ key: '', size: null, retail: p.price }]
    for (const s of sizes) {
      const standard = p.economics.find((e) => e.variantKey === s.key)?.wholesalePrice ?? null
      const q = quote.get(sizeKey(p.id, s.key))
      rows.push({
        productId: p.id,
        variantKey: s.key,
        name: p.name,
        size: s.size,
        retail: s.retail,
        standard: standard != null && standard > 0 ? standard : null,
        mode: !q ? 'standard' : !q.offered ? 'off' : 'custom',
        price: q?.offered ? q.price : null,
      })
    }
  }
  return rows
}

export const quotePricingSchema = z.object({
  /** The quote version the admin edited (pricingUpdatedAt ISO, or null if never saved). */
  version: z.string().datetime().nullable(),
  note: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  /** Only the sizes that differ from standard. */
  lines: z
    .array(
      z.discriminatedUnion('mode', [
        z.object({
          mode: z.literal('custom'),
          productId: z.string().min(1),
          variantKey: z.string().default(''),
          price: z.number().int('Prices are whole cents').min(1, 'A quoted price must be above $0').max(10_000_000),
        }),
        z.object({ mode: z.literal('off'), productId: z.string().min(1), variantKey: z.string().default('') }),
      ]),
    )
    .max(10_000),
  /** Email the business that its pricing is ready (approved accounts only). */
  notify: z.boolean().default(true),
})

// ─── Validation ───────────────────────────────────────────────────────────

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))

export const inquirySchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required').max(160),
  contactName: z.string().trim().min(2, 'Contact name is required').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  phone: z.string().trim().min(7, 'Phone number is required').max(40),
  website: optionalText(300),
  businessType: z.enum(BUSINESS_TYPES, { message: 'Choose a business type' }),
  shippingState: z.enum(US_STATES, { message: 'Choose a state' }),
  expectedVolume: z.enum(VOLUME_BANDS, { message: 'Choose your expected monthly volume' }),
  message: optionalText(4000),
  turnstileToken: z.string().optional().nullable(),
})

export const wholesaleOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().optional().nullable(),
        quantity: z.number().int().min(1).max(100_000),
      }),
    )
    .min(1, 'Add at least one item to your order.')
    .max(500),
  paymentMethod: z.enum(WHOLESALE_PAYMENT_METHODS, { message: 'Choose how you want to pay' }),
  notes: optionalText(2000),
  shippingAddress: z.object({
    name: z.string().trim().min(1, 'Ship-to name is required').max(160),
    line1: z.string().trim().min(1, 'Street address is required').max(200),
    line2: z.string().trim().max(200).optional().nullable(),
    city: z.string().trim().min(1, 'City is required').max(120),
    state: z.string().trim().min(2, 'State is required').max(40),
    zip: z.string().trim().min(3, 'ZIP is required').max(20),
  }),
})

export const infoRequestSchema = z
  .object({
    items: z.array(z.enum(INFO_REQUEST_ITEM_KEYS)).max(INFO_REQUEST_ITEM_KEYS.length).default([]),
    message: z
      .string()
      .trim()
      .max(4000)
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .refine((v) => v.items.length > 0 || !!v.message, { message: 'Pick at least one item or write a message.' })
  .refine((v) => !v.items.includes('other') || !!v.message, { message: 'Say what "Other" is in the message.' })
