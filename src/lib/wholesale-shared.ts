// Wholesale constants safe to import from client components (no Prisma).
// Server logic lives in lib/wholesale.ts, which re-exports everything here.

export const DEFAULT_WHOLESALE_MIN_CENTS = 500_000 // $5,000

export const WHOLESALE_INVOICE_NOTE = 'Shipping and any tax are added to your invoice.'

export const WHOLESALE_PAYMENT_METHODS = ['zelle', 'paylink'] as const
export type WholesalePaymentMethod = (typeof WHOLESALE_PAYMENT_METHODS)[number]

export const BUSINESS_TYPES = [
  'Research laboratory',
  'Clinic or medical practice',
  'Compounding or pharmacy',
  'Gym, studio or wellness center',
  'Online retailer',
  'Distributor',
  'Other',
] as const

export const VOLUME_BANDS = [
  '$5,000 – $10,000 / month',
  '$10,000 – $25,000 / month',
  '$25,000 – $50,000 / month',
  '$50,000+ / month',
] as const

export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS',
  'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC',
  'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
] as const

/** Research-use compliance line shown on every wholesale page. */
export const WHOLESALE_RUO_NOTICE =
  'All products are sold for laboratory research use only. They are not for human or animal consumption, and not for diagnostic or therapeutic use. We do not provide dosing or usage guidance.'

export function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
