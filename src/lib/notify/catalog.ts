/**
 * Every automated store notification, in one list.
 *
 * This file is pure data (no server imports) so the admin settings page, the
 * customer preferences page, the docs and the tests all read the same truth.
 * The engine (lib/notify/index.ts) refuses a key that is not listed here.
 *
 * Scope: the store (vitalityproject.global) and the admin console. Clubhouse
 * (.vip) notifications live in lib/vip and are not listed here.
 *
 *   audience   who receives it
 *   kind       transactional — always sent to the customer when the owner has
 *                              the type switched on (orders, account, billing)
 *              marketing     — also respects the customer's own opt-outs
 *              admin         — goes to the store owner (ADMIN_EMAIL / the bell)
 *   channels   email and/or inapp (the admin bell / notification centre).
 *              Each channel has its own on/off switch in /admin/notifications/settings.
 *   prefCategory  marketing only: the customer-facing switch that controls it
 */

export type NotifyChannel = 'email' | 'inapp'
export type NotifyKind = 'transactional' | 'marketing' | 'admin'
export type NotifyAudience = 'customer' | 'member' | 'wholesale' | 'affiliate' | 'admin'
export type NotifyGroup =
  | 'Account'
  | 'Orders & payments'
  | 'Shipping & fulfilment'
  | 'Marketing'
  | 'Membership'
  | 'Wholesale'
  | 'Affiliates'
  | 'Support'
  | 'Admin alerts'

export interface NotificationDef {
  key: string
  label: string
  group: NotifyGroup
  audience: NotifyAudience
  kind: NotifyKind
  channels: NotifyChannel[]
  /** Subject line (email) or title (in-app), with {placeholders}. */
  subject: string
  /** When it fires, in plain words (shown to the owner and in the docs). */
  trigger: string
  /** Channels that start switched OFF (everything else starts ON). */
  defaultOff?: NotifyChannel[]
  /** Marketing only — the customer preference that controls it. */
  prefCategory?: CustomerPrefCategory
  /** existing = sent before this system (now routed through it); new = added. */
  status: 'existing' | 'new'
}

/** Optional email categories a customer can switch off. */
export const CUSTOMER_PREF_CATEGORIES = {
  cart_reminders: {
    label: 'Cart reminders',
    description: 'A reminder when you leave items in your cart.',
  },
  back_in_stock: {
    label: 'Back in stock',
    description: 'When an item on your wishlist is available again.',
  },
  review_requests: {
    label: 'Review requests',
    description: 'A short note after delivery asking how your order went.',
  },
} as const
export type CustomerPrefCategory = keyof typeof CUSTOMER_PREF_CATEGORIES

const T = 'transactional' as const
const M = 'marketing' as const
const A = 'admin' as const

export const NOTIFICATIONS = [
  // ─── Account ──────────────────────────────────────────────────────────────
  { key: 'account.welcome', label: 'Welcome', group: 'Account', audience: 'customer', kind: T, channels: ['email'], subject: 'Welcome to The Vitality Project', trigger: 'A customer creates an account.', status: 'existing' },
  { key: 'account.verify_email', label: 'Confirm email address', group: 'Account', audience: 'customer', kind: T, channels: ['email'], subject: 'Confirm your email — The Vitality Project', trigger: 'Account created, or the customer asks for a new confirmation link.', status: 'existing' },
  { key: 'account.password_reset', label: 'Password reset link', group: 'Account', audience: 'customer', kind: T, channels: ['email'], subject: 'Reset your Vitality Project password', trigger: 'Customer uses "Forgot password".', status: 'existing' },
  { key: 'account.password_changed', label: 'Password changed', group: 'Account', audience: 'customer', kind: T, channels: ['email'], subject: 'Your Vitality Project password was changed', trigger: 'Password changed in account settings or via a reset link.', status: 'new' },
  { key: 'account.email_changed', label: 'Sign-in email changed', group: 'Account', audience: 'customer', kind: T, channels: ['email'], subject: 'Your Vitality Project sign-in email was changed', trigger: 'Customer changes their sign-in email — sent to the OLD address.', status: 'new' },
  { key: 'account.gift_code', label: 'Gift code', group: 'Account', audience: 'customer', kind: T, channels: ['email'], subject: 'Your {amount} gift code from The Vitality Project', trigger: 'Admin issues a gift code with a recipient email and ticks "Email the code".', status: 'new' },

  // ─── Orders & payments ───────────────────────────────────────────────────
  { key: 'order.confirmation', label: 'Order confirmation', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Order confirmed — #{orderNumber}', trigger: 'Order placed with nothing left to pay (credits / membership cover it), or a card order.', status: 'existing' },
  { key: 'order.zelle_instructions', label: 'Zelle payment instructions', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Send Zelle to complete order #{orderNumber} — {total}', trigger: 'Zelle order placed.', status: 'existing' },
  { key: 'order.payment_received', label: 'Payment received', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Payment received — order #{orderNumber} is being fulfilled', trigger: 'Admin marks the order paid (Mark paid button or order status).', status: 'existing' },
  { key: 'order.payment_reminder', label: 'Unpaid order reminder', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Reminder — Zelle payment for order {orderNumber}', trigger: 'Zelle order still unpaid 3 days after it was placed (once per order).', status: 'existing' },
  { key: 'order.expired', label: 'Unpaid order cancelled', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Order #{orderNumber} was cancelled — payment not received', trigger: 'Zelle order auto-cancelled after the unpaid window (Settings → zelle.unpaidExpiryDays).', status: 'new' },
  { key: 'order.processing', label: 'Order being prepared', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'We’re preparing order #{orderNumber}', trigger: 'Admin moves an already-paid order to Processing. Off by default — "Payment received" already says this.', defaultOff: ['email'], status: 'new' },
  { key: 'order.cancelled', label: 'Order cancelled', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Order #{orderNumber} has been cancelled', trigger: 'Admin cancels an order.', status: 'new' },
  { key: 'order.refunded', label: 'Refund issued (full or partial)', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Refund processed — #{orderNumber}', trigger: 'Admin records a refund, or sets an order to Refunded.', status: 'existing' },
  { key: 'return.approved', label: 'Return approved', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'Your return for order #{orderNumber} is approved', trigger: 'Admin approves a return request (only while returns are switched on in Settings).', status: 'new' },
  { key: 'return.rejected', label: 'Return not approved', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'About your return request for order #{orderNumber}', trigger: 'Admin rejects a return request.', status: 'new' },
  { key: 'return.received', label: 'Return received', group: 'Orders & payments', audience: 'customer', kind: T, channels: ['email'], subject: 'We received your return for order #{orderNumber}', trigger: 'Admin marks a returned package received.', status: 'new' },

  // ─── Shipping & fulfilment ───────────────────────────────────────────────
  { key: 'order.shipped', label: 'Shipped with tracking', group: 'Shipping & fulfilment', audience: 'customer', kind: T, channels: ['email'], subject: 'Shipped — Order #{orderNumber}', trigger: 'Order set to Shipped, or every fulfilment of the order is shipped.', status: 'existing' },
  { key: 'order.delivered', label: 'Delivered', group: 'Shipping & fulfilment', audience: 'customer', kind: T, channels: ['email'], subject: 'Delivered — Order #{orderNumber}', trigger: 'Order set to Delivered.', status: 'existing' },

  // ─── Marketing (customer can opt out) ────────────────────────────────────
  { key: 'cart.abandoned', label: 'Abandoned cart reminder', group: 'Marketing', audience: 'customer', kind: M, channels: ['email'], subject: 'Still thinking it over, {name}?', trigger: 'Signed-in customer leaves items in the cart 1 hour – 7 days (abandoned-carts cron).', prefCategory: 'cart_reminders', status: 'existing' },
  { key: 'stock.restock_alert', label: 'Back-in-stock alert (shopper asked)', group: 'Account', audience: 'customer', kind: T, channels: ['email'], subject: '{product} ({size}) is back in stock', trigger: 'A shopper pressed "Email me when it\'s back" on a sold-out size and that size has stock again (store-notifications cron). Once per request.', status: 'new' },
  { key: 'stock.back_in_stock', label: 'Wishlist item back in stock', group: 'Marketing', audience: 'customer', kind: M, channels: ['email'], subject: '{product} is back in stock', trigger: 'A wishlisted product goes from sold out to in stock (store-notifications cron).', prefCategory: 'back_in_stock', status: 'new' },
  { key: 'review.request', label: 'Review request', group: 'Marketing', audience: 'customer', kind: M, channels: ['email'], subject: 'How did order #{orderNumber} go?', trigger: '7 days after an order is delivered (or 14 after shipped), if the customer has not reviewed (store-notifications cron).', prefCategory: 'review_requests', status: 'new' },

  // ─── Membership billing ──────────────────────────────────────────────────
  { key: 'membership.invoice', label: 'Membership invoice (Zelle)', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'Activate your {plan} membership — Zelle {amount}', trigger: 'Customer chooses a membership plan.', status: 'existing' },
  { key: 'membership.signup_reminder', label: 'Membership payment reminder', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'Reminder: activate your {plan} membership', trigger: 'First membership invoice unpaid at 2, 5 and 10 days (membership-reminders cron).', status: 'existing' },
  { key: 'membership.activated', label: 'Membership active', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'Your Vitality Project membership is active', trigger: 'First membership invoice marked paid.', status: 'existing' },
  { key: 'membership.renewal_invoice', label: 'Renewal coming up (invoice)', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: '{plan} renewal — {amount} via Zelle', trigger: 'Renewal date within 3 days (membership-monthly cron).', status: 'existing' },
  { key: 'membership.credits_ready', label: 'Monthly peptide credits ready', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'Your {plan} peptide credits are ready', trigger: 'Renewal paid on a plan with free peptide credits.', status: 'existing' },
  { key: 'membership.tier_changed', label: 'Plan changed', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'You’re now on {plan}', trigger: 'An active member pays the invoice for a different plan.', status: 'new' },
  { key: 'membership.overdue', label: 'Renewal overdue', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'Your {plan} renewal is overdue', trigger: 'Renewal invoice unpaid past the due date, during grace (membership-overdue cron).', status: 'existing' },
  { key: 'membership.paused', label: 'Benefits paused (lapsed)', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'Your {plan} benefits are paused', trigger: 'Grace period ends unpaid (membership-overdue cron).', status: 'existing' },
  { key: 'membership.cancelled', label: 'Membership cancelled', group: 'Membership', audience: 'member', kind: T, channels: ['email'], subject: 'Your {plan} membership is cancelled', trigger: 'Member cancels from their account.', status: 'existing' },

  // ─── Wholesale ───────────────────────────────────────────────────────────
  { key: 'wholesale.inquiry_received', label: 'Inquiry received', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'We received your wholesale inquiry', trigger: 'A business submits the wholesale inquiry form.', status: 'new' },
  { key: 'wholesale.approved', label: 'Account approved', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'Your Vitality Project wholesale account is approved', trigger: 'Admin approves (or reinstates) a wholesale account.', status: 'existing' },
  { key: 'wholesale.declined', label: 'Inquiry declined', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'Your Vitality Project wholesale inquiry', trigger: 'Admin rejects a wholesale inquiry.', status: 'new' },
  { key: 'wholesale.suspended', label: 'Account suspended', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'Your Vitality Project wholesale account is on hold', trigger: 'Admin suspends a wholesale account.', status: 'new' },
  { key: 'wholesale.pricing_ready', label: 'Wholesale pricing ready', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'Your Vitality Project wholesale pricing is ready', trigger: 'Admin saves custom quoted pricing for an approved wholesale account (and leaves "email them" ticked).', status: 'new' },
  { key: 'wholesale.info_requested', label: 'More information requested', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'We need a little more information for your wholesale account', trigger: 'Admin asks a wholesale applicant for documents or details. Carries a one-time upload link.', status: 'new' },
  { key: 'wholesale.order_received', label: 'Wholesale order received', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'Wholesale order #{orderNumber} received', trigger: 'Approved buyer places a wholesale order (Zelle or pay link).', status: 'existing' },
  { key: 'wholesale.payment_received', label: 'Wholesale invoice paid', group: 'Wholesale', audience: 'wholesale', kind: T, channels: ['email'], subject: 'Payment received — wholesale order #{orderNumber} is being fulfilled', trigger: 'Admin marks a wholesale order paid. (Shipping uses "Shipped with tracking".)', status: 'existing' },

  // ─── Affiliates ──────────────────────────────────────────────────────────
  { key: 'affiliate.application_received', label: 'Application received', group: 'Affiliates', audience: 'affiliate', kind: T, channels: ['email'], subject: 'Your Vitality Project affiliate application', trigger: 'Someone applies to the affiliate programme.', status: 'existing' },
  { key: 'affiliate.approved', label: 'Application approved', group: 'Affiliates', audience: 'affiliate', kind: T, channels: ['email'], subject: 'Your affiliate application is approved', trigger: 'Admin sets an affiliate to Active.', status: 'existing' },
  { key: 'affiliate.declined', label: 'Application declined', group: 'Affiliates', audience: 'affiliate', kind: T, channels: ['email'], subject: 'Your Vitality Project affiliate application', trigger: 'Admin suspends a PENDING affiliate (declines the application).', status: 'new' },
  { key: 'affiliate.commission_earned', label: 'Commission earned', group: 'Affiliates', audience: 'affiliate', kind: T, channels: ['email'], subject: 'You earned {amount} on order #{orderNumber}', trigger: 'A referred order is marked paid.', status: 'existing' },
  { key: 'affiliate.payout_sent', label: 'Payout sent', group: 'Affiliates', audience: 'affiliate', kind: T, channels: ['email'], subject: 'Your affiliate payout of {amount} is on its way', trigger: 'Admin records an affiliate payout.', status: 'new' },

  // ─── Support ─────────────────────────────────────────────────────────────
  { key: 'support.ticket_received', label: 'Ticket / contact received', group: 'Support', audience: 'customer', kind: T, channels: ['email'], subject: 'Support ticket received — #{ticketNumber}', trigger: 'Contact form or support ticket submitted.', status: 'existing' },
  { key: 'support.ticket_reply', label: 'Reply on ticket', group: 'Support', audience: 'customer', kind: T, channels: ['email'], subject: 'Reply on ticket #{ticketNumber}', trigger: 'Admin replies (non-internal) on a ticket.', status: 'existing' },
  { key: 'question.answered', label: 'Product question answered', group: 'Support', audience: 'customer', kind: T, channels: ['email'], subject: 'Your question about {product} was answered', trigger: 'Admin publishes an answer to a question the shopper asked on a product page.', status: 'new' },

  { key: 'newsletter.confirm', label: 'Newsletter confirmation (double opt-in)', group: 'Support', audience: 'customer', kind: T, channels: ['email'], subject: 'Confirm your subscription — The Vitality Project', trigger: 'Someone signs up for the newsletter and is not yet confirmed.', status: 'existing' },

  // ─── Admin alerts (to the owner) ─────────────────────────────────────────
  { key: 'admin.order_new', label: 'New order', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Zelle pending] Order #{orderNumber} — {total}', trigger: 'Any store order is placed.', status: 'existing' },
  { key: 'admin.payment_received', label: 'Payment received — ready to ship', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[ship] #{orderNumber} paid — {total}', trigger: 'An order is marked paid.', status: 'existing' },
  { key: 'admin.zelle_stale', label: 'Zelle order unpaid 7+ days', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[stale Zelle] #{orderNumber} — {days} days unpaid', trigger: 'Zelle order still unpaid after 7 days (stale-zelle-orders cron, once per order).', status: 'existing' },
  { key: 'admin.order_expired', label: 'Unpaid order auto-cancelled', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: 'Order #{orderNumber} auto-cancelled (unpaid)', trigger: 'The unpaid-Zelle expiry cancels an order.', defaultOff: ['email'], status: 'new' },
  { key: 'admin.order_stuck', label: 'Paid but not shipped', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[stuck] #{orderNumber} paid {days} days ago, not shipped', trigger: 'Paid order not shipped after N days (setting notify.stuckOrderDays, default 3; store-notifications cron, once per order).', status: 'new' },
  { key: 'admin.order_cancelled', label: 'Order cancelled', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Order #{orderNumber} cancelled', trigger: 'An admin cancels an order (activity record for the other admins).', status: 'new' },
  { key: 'admin.refund_issued', label: 'Refund recorded', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Refund {amount} on #{orderNumber}', trigger: 'A refund is recorded against an order.', status: 'new' },
  { key: 'admin.low_stock', label: 'Low stock', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Admin] Low stock: {count} SKUs', trigger: 'Stock falls to the low-stock level (Settings → Storefront, default 5) on payment (bell), plus a daily digest email of every low SKU (store-notifications cron).', status: 'existing' },
  { key: 'admin.out_of_stock', label: 'Sold out', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Sold out: {product}', trigger: 'An active, tracked product reaches 0 (store-notifications cron, once per sell-out).', status: 'new' },
  { key: 'admin.wholesale_inquiry', label: 'New wholesale inquiry', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Wholesale] New inquiry — {business}', trigger: 'Wholesale inquiry submitted.', status: 'existing' },
  { key: 'admin.wholesale_info_received', label: 'Wholesale documents received', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Wholesale] Documents received — {business}', trigger: 'A wholesale applicant answers a request for more information (uploads documents and/or replies).', status: 'new' },
  { key: 'admin.wholesale_order', label: 'Wholesale order placed', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Wholesale] Order #{orderNumber} — {business}', trigger: 'Approved buyer places a wholesale order.', status: 'existing' },
  { key: 'admin.paylink_requested', label: 'Pay link requested — send one', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Pay link] Send a pay link for #{orderNumber} — {total}', trigger: 'A wholesale buyer chooses "send me a pay link". Email off by default — the wholesale-order email already says SEND PAY LINK.', defaultOff: ['email'], status: 'new' },
  { key: 'admin.paylink_pending', label: 'Pay link order still unpaid', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Pay link] #{orderNumber} still unpaid after 24h', trigger: 'Pay-link order unpaid 24h after it was placed (store-notifications cron, once per order).', status: 'new' },
  { key: 'admin.affiliate_application', label: 'New affiliate application', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: 'New affiliate application: {name}', trigger: 'Affiliate application submitted.', status: 'existing' },
  { key: 'admin.affiliate_payout_request', label: 'Affiliate payout requested', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: 'Affiliate payout requested — {name}', trigger: 'An affiliate requests a payout.', status: 'existing' },
  { key: 'admin.review_new', label: 'Review awaiting moderation', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: 'New {rating}★ review on {product} — needs approval', trigger: 'A customer submits a product review.', status: 'new' },
  { key: 'admin.return_requested', label: 'Return requested', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Return] #{orderNumber} — {reason}', trigger: 'A customer requests a return (only while returns are switched on in Settings).', status: 'new' },
  { key: 'admin.question_new', label: 'Product question awaiting an answer', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: 'New question on {product}', trigger: 'A shopper asks a question on a product page.', status: 'new' },
  { key: 'admin.contact_new', label: 'Contact form / new ticket', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Contact] {ticketNumber} — {subject}', trigger: 'Contact form or support ticket submitted.', status: 'existing' },
  { key: 'admin.business_application', label: 'Business / gym application', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: '[Admin] New business application — {business}', trigger: 'A business applies for a partner account.', status: 'existing' },
  { key: 'admin.membership_new', label: 'New member', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'New member: {name} ({plan})', trigger: 'A first membership invoice is paid.', status: 'new' },
  { key: 'admin.membership_cancelled', label: 'Member cancelled', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Member cancelled: {name} ({plan})', trigger: 'A member cancels.', status: 'new' },
  { key: 'admin.membership_lapsed', label: 'Member lapsed (benefits paused)', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Membership paused: {name}', trigger: 'A membership is paused for non-payment.', status: 'new' },
  { key: 'admin.email_failed', label: 'An email failed to send', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Email failed: {notification} to {recipient}', trigger: 'Any notification above fails at the email provider (retried automatically, up to 3 tries).', status: 'new' },
  { key: 'admin.cron_failed', label: 'Scheduled job failed', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Scheduled job failed: {job}', trigger: 'Any cron job throws (see Cron Status).', status: 'new' },
  { key: 'admin.cron_overdue', label: 'Scheduled job overdue', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['email', 'inapp'], subject: 'Scheduled job overdue: {job}', trigger: 'A scheduled job that has run before has not succeeded for twice its interval (checked every 10 minutes; see System health).', defaultOff: ['email', 'inapp'], status: 'new' },
  { key: 'admin.account_deleted', label: 'Customer deleted their account', group: 'Admin alerts', audience: 'admin', kind: A, channels: ['inapp'], subject: 'Account deleted: {email}', trigger: 'A customer deletes their own account (personal details scrubbed, orders kept).', status: 'new' },
] as const satisfies readonly NotificationDef[]

export type NotificationKey = (typeof NOTIFICATIONS)[number]['key']

const BY_KEY: Map<string, NotificationDef> = new Map(NOTIFICATIONS.map((n) => [n.key, n as NotificationDef]))

export function getNotificationDef(key: string): NotificationDef | undefined {
  return BY_KEY.get(key)
}

/** The SiteSetting that holds a channel's on/off switch. */
export function toggleSettingKey(key: string, channel: NotifyChannel): string {
  return `notify.${key}.${channel}`
}

export function defaultEnabled(def: NotificationDef, channel: NotifyChannel): boolean {
  return !(def.defaultOff ?? []).includes(channel)
}

export const NOTIFY_GROUP_ORDER: NotifyGroup[] = [
  'Account',
  'Orders & payments',
  'Shipping & fulfilment',
  'Marketing',
  'Membership',
  'Wholesale',
  'Affiliates',
  'Support',
  'Admin alerts',
]
