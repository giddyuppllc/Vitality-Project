import * as T from '@/lib/email-templates'
import type { ZelleIdentity } from '@/lib/zelle'
import { withPreviewSlots } from '@/lib/email-copy'
import type { EmailSlots } from '@/lib/email-copy-defs'

/**
 * Admin preview of an editable email: the real template, called with its real
 * inputs, every value a clearly labelled field name (never customer data).
 * Amounts are $0.00 and counts are 1, so the preview shows layout and wording
 * only.
 */
const L = (name: string) => `[${name}]`
const zelle: ZelleIdentity = { primary: L('Zelle send-to from Settings'), displayName: L('Zelle name from Settings') }
const address = { name: L('Ship-to name'), line1: L('Address line 1'), city: L('City'), state: L('State'), zip: L('ZIP'), country: 'US' }
const items = [{ name: L('Item name'), quantity: 1, price: 0 }]
const day = new Date(0)

type Rendered = { subject: string; html: string; text?: string }

const RENDER: Record<string, () => Rendered> = {
  'zelle.instructions': () =>
    T.zelleOrderInstructions({ orderNumber: L('Order number'), customerName: L('Customer name'), items, subtotal: 0, total: 0, shippingAddress: address, zelleEmail: L('Zelle send-to from Settings'), zelleDisplayName: L('Zelle name from Settings') }),
  'zelle.paymentConfirmed': () => T.zellePaymentConfirmed({ orderNumber: L('Order number'), customerName: L('Customer name'), total: 0 }),
  'order.paymentReminder': () => T.paymentReminderEmail({ name: L('Customer name'), orderNumber: L('Order number'), amountCents: 0, ageDays: 1, zelle }),
  'membership.invoice': () => T.membershipInvoiceEmail({ name: L('Member name'), planLabel: L('Plan name'), amountCents: 0, invoiceNumber: L('Invoice number'), zelle }),
  'membership.renewalInvoice': () => T.membershipInvoiceEmail({ name: L('Member name'), planLabel: L('Plan name'), amountCents: 0, invoiceNumber: L('Invoice number'), zelle, renewal: true }),
  'membership.signupReminder': () =>
    T.membershipSignupReminder({ name: L('Member name'), planLabel: L('Plan name'), amountCents: 0, invoiceNumber: L('Invoice number'), signedUpAt: day, daysWaiting: 1, zelle }),
  'membership.activated': () =>
    T.membershipActivated({ name: L('Member name'), plan: L('Plan name'), discountPct: 0, peptideCredits: 1, includesSupplies: true, freeShipping: true }),
  'membership.cycleCredits': () => T.membershipCycleCredits({ name: L('Member name'), planLabel: L('Plan name'), peptideCredits: 1, includesSupplies: true }),
  'membership.cancelled': () => T.membershipCancelled({ name: L('Member name'), planLabel: L('Plan name'), coverageEndsAt: day }),
  'membership.renewalOverdue': () =>
    T.membershipRenewalOverdue({ name: L('Member name'), planLabel: L('Plan name'), amountCents: 0, invoiceNumber: L('Invoice number'), daysOverdue: 1, daysLeftInGrace: 1, zelle }),
  'membership.suspended': () => T.membershipSuspended({ name: L('Member name'), planLabel: L('Plan name'), amountCents: 0, invoiceNumber: L('Invoice number'), daysOverdue: 1, zelle }),
  'membership.tierChanged': () => T.membershipTierChanged({ name: L('Member name'), fromPlan: L('Old plan'), toPlan: L('New plan'), peptideCredits: 1 }),
  'order.confirmed': () => T.orderConfirmation({ orderNumber: L('Order number'), customerName: L('Customer name'), items, subtotal: 0, total: 0, shippingAddress: address }),
  'order.processing': () => T.orderProcessing({ orderNumber: L('Order number'), customerName: L('Customer name') }),
  'order.shipped': () =>
    T.orderShipped({ orderNumber: L('Order number'), customerName: L('Customer name'), trackingNumber: L('Tracking number'), trackingUrl: '#', carrier: L('Carrier') }),
  'order.delivered': () => T.orderDelivered({ orderNumber: L('Order number'), customerName: L('Customer name') }),
  'order.refunded': () => T.orderRefunded({ orderNumber: L('Order number'), customerName: L('Customer name'), amount: 0 }),
  'order.cancelled': () => T.orderCancelled({ orderNumber: L('Order number'), customerName: L('Customer name'), wasPaid: true, creditReturnedCents: 0 }),
  'order.expired': () => T.orderExpired({ orderNumber: L('Order number'), customerName: L('Customer name'), days: 1, creditReturnedCents: 0 }),
  'order.reviewRequest': () => T.reviewRequest({ name: L('Customer name'), orderNumber: L('Order number'), products: [{ name: L('Product name'), url: '#' }] }),
  'account.welcome': () => T.welcomeEmail({ name: L('Customer name') }),
  'account.passwordReset': () => T.passwordReset({ name: L('Customer name'), resetUrl: '#' }),
  'account.verifyEmail': () => T.emailVerification({ name: L('Customer name'), verifyUrl: '#' }),
  'stock.restockAlert': () => T.restockAlert({ productName: L('Product name'), sizeName: L('Size'), productUrl: '#', cancelUrl: '#' }),
  'stock.backInStock': () => T.backInStock({ name: L('Customer name'), productName: L('Product name'), productUrl: '#' }),
  'gift.codeIssued': () => T.giftCodeIssued({ amountCents: 0, code: L('Gift code'), expiresAt: null }),
}

export const PREVIEWABLE = new Set(Object.keys(RENDER))

/** Render email `id` with `slots` (unsaved edits) or its live wording. */
export function renderEmailPreview(id: string, slots?: EmailSlots): Rendered | null {
  const render = RENDER[id]
  if (!render) return null
  return slots ? withPreviewSlots(id, slots, render) : render()
}
