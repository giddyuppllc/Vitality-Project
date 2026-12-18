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

// ─── Catalogue ────────────────────────────────────────────────────────────

export interface WholesaleCatalogueLine {
  productId: string
  variantId: string | null
  name: string
  size: string | null
  image: string
  unitPrice: number // cents
}

/**
 * Every ACTIVE product / size with a wholesale price. Sizes are matched on
 * ProductEconomics.variantKey (the variant id, or "" for a product sold
 * without sizes); a row for a size that no longer belongs to the product, or
 * a "" row on a product that has sizes, is not orderable and is skipped.
 */
export async function getWholesaleCatalogue(): Promise<WholesaleCatalogueLine[]> {
  const rows = await prisma.productEconomics.findMany({
    where: { wholesalePrice: { gt: 0 }, product: { status: 'ACTIVE' } },
    select: {
      productId: true,
      variantKey: true,
      wholesalePrice: true,
      product: {
        select: {
          name: true,
          images: { select: { url: true }, orderBy: { position: 'asc' }, take: 1 },
          variants: { select: { id: true, name: true } },
        },
      },
    },
  })
  const lines: WholesaleCatalogueLine[] = []
  for (const r of rows) {
    const p = r.product
    let size: string | null = null
    if (r.variantKey) {
      const v = p.variants.find((x) => x.id === r.variantKey)
      if (!v) continue
      size = v.name
    } else if (p.variants.length > 0) {
      continue
    }
    lines.push({
      productId: r.productId,
      variantId: r.variantKey || null,
      name: p.name,
      size,
      image: productImage(p),
      unitPrice: r.wholesalePrice as number,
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
 * never read. Duplicate lines are merged. Any line that is not an ACTIVE
 * product / size with a wholesale price is refused (WholesaleLineError).
 */
export async function priceWholesaleLines(
  input: Array<{ productId: string; variantId?: string | null; quantity: number }>,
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

  const products = await prisma.product.findMany({
    where: { id: { in: [...new Set(wanted.map((w) => w.productId))] } },
    select: {
      id: true,
      name: true,
      sku: true,
      status: true,
      variants: { select: { id: true, name: true, sku: true } },
      economics: { select: { variantKey: true, wholesalePrice: true } },
    },
  })

  const lines: PricedWholesaleLine[] = []
  for (const w of wanted) {
    const p = products.find((x) => x.id === w.productId)
    if (!p || p.status !== 'ACTIVE') throw new WholesaleLineError('One of the items in your order is no longer available.')
    const variant = w.variantId ? p.variants.find((v) => v.id === w.variantId) : null
    if (w.variantId && !variant) throw new WholesaleLineError(`The selected size of ${p.name} is no longer available.`)
    if (!w.variantId && p.variants.length > 0) throw new WholesaleLineError(`Please choose a size for ${p.name}.`)
    const econ = p.economics.find((e) => e.variantKey === (w.variantId ?? ''))
    const price = econ?.wholesalePrice ?? null
    if (price == null || !Number.isFinite(price) || price <= 0) {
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
