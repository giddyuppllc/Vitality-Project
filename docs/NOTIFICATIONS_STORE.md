# Store notifications (vitalityproject.global)

Every automated message the **store** sends — to customers, members, wholesale
buyers, affiliates and the owner — in one place. Clubhouse (.vip)
notifications are separate (`src/lib/vip`, `docs/VIP_CLUBHOUSE.md`).

**64 notification types — 38 existed before this work (now routed through the
engine), 26 are new.** Several existing types also gained a channel they did
not have (new-order, payment-received, stale-Zelle and affiliate-application
alerts now ring the admin bell; contact-form messages now email the owner;
low stock now also sends a daily digest email).

## How it works

| Piece | Where |
|---|---|
| Catalog — the single list below (keys, triggers, subjects, defaults) | `src/lib/notify/catalog.ts` |
| Engine — `notifyEmail()` (anyone) and `notifyAdmin()` (bell + `ADMIN_EMAIL`) | `src/lib/notify/index.ts` |
| Scheduled jobs (stuck orders, pay links, stock, back-in-stock, review requests) | `src/lib/notify/jobs.ts` → `GET /api/cron/store-notifications` |
| Templates (same dark shell, RUO footer, reply-to vital@vitalityproject.global) | `src/lib/email-templates.ts` |
| Send log + exactly-once guard | table `notification_logs` (model `NotificationLog`) |
| Owner switches | **/admin/notifications/settings** (a switch per type *and* channel; also the stuck-order threshold, failed sends, recent emails) |
| Owner bell / notification centre | bell in the admin sidebar, **/admin/notifications** (unread count, mark read / mark all read, filter by type) |
| Customer preferences + "recent emails from us" | **/account/notifications** (marketing opt-outs; transactional always on) |

**Exactly once.** Every call names its *event* with a `dedupeKey` (an order id,
a refund id, `<membershipId>:<invoice>`…). `notification_logs` has a unique
`(key, dedupeKey)` and the row is claimed with `INSERT … ON CONFLICT DO NOTHING`
before anything is sent, so a retried request, a double click, two admins, or a
cron that runs twice can never send the same notification twice. Paths that
can fire the same event (order screen vs. Mark-paid button; order screen vs.
fulfilment screen for "shipped") share a key, so only one of them sends.

**Failures.** A provider failure (or throw) is logged on the row
(`status=FAILED`, `error`), raises an **"Email failed"** bell alert, and is
retried by the next trigger of the same event — at most 3 tries in total.
Nothing in the engine throws: checkout, mark-paid and crons never break because
email is down.

**Switches.** `SiteSetting` keys `notify.<key>.<channel>` = `on` / `off`
(absent = the default in the catalog). A switched-off type is skipped without a
log row, so switching it back on resumes normally. Every change is
audit-logged (`settings.notifications`).

**Customer choice.** *Marketing* types also check the customer's
`communication_preferences`: the existing master "Product news & offers"
switch (`marketingEmail`, also set by the one-click unsubscribe link) and the
per-category `emailOptOuts` (`cart_reminders`, `back_in_stock`,
`review_requests`). *Transactional* types (orders, payments, shipping,
refunds, membership billing, account security) are always sent.

**Content rules.** Customer email never shows supplier cost or names the
manufacturer or testing labs, and never contains dosing / human-use language
(the catalog test scans every new template for this). Every email carries the
Research-Use-Only footer.

## Every notification

### Account

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `account.welcome` | A customer creates an account. | Customer | Email | Welcome to The Vitality Project | Transactional | `notify.account.welcome.email` | existing |
| `account.verify_email` | Account created, or the customer asks for a new confirmation link. | Customer | Email | Confirm your email — The Vitality Project | Transactional | `notify.account.verify_email.email` | existing |
| `account.password_reset` | Customer uses "Forgot password". | Customer | Email | Reset your Vitality Project password | Transactional | `notify.account.password_reset.email` | existing |
| `account.password_changed` | Password changed in account settings or via a reset link. | Customer | Email | Your Vitality Project password was changed | Transactional | `notify.account.password_changed.email` | new |
| `account.email_changed` | Customer changes their sign-in email — sent to the OLD address. | Customer | Email | Your Vitality Project sign-in email was changed | Transactional | `notify.account.email_changed.email` | new |

### Orders & payments

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `order.confirmation` | Order placed with nothing left to pay (credits / membership cover it), or a card order. | Customer | Email | Order confirmed — #{orderNumber} | Transactional | `notify.order.confirmation.email` | existing |
| `order.zelle_instructions` | Zelle order placed. | Customer | Email | Send Zelle to complete order #{orderNumber} — {total} | Transactional | `notify.order.zelle_instructions.email` | existing |
| `order.payment_received` | Admin marks the order paid (Mark paid button or order status). | Customer | Email | Payment received — order #{orderNumber} is being fulfilled | Transactional | `notify.order.payment_received.email` | existing |
| `order.payment_reminder` | Zelle order still unpaid 3 days after it was placed (once per order). | Customer | Email | Reminder — Zelle payment for order {orderNumber} | Transactional | `notify.order.payment_reminder.email` | existing |
| `order.expired` | Zelle order auto-cancelled after the unpaid window (Settings → zelle.unpaidExpiryDays). | Customer | Email | Order #{orderNumber} was cancelled — payment not received | Transactional | `notify.order.expired.email` | new |
| `order.processing` | Admin moves an already-paid order to Processing. Off by default — "Payment received" already says this. | Customer | Email | We’re preparing order #{orderNumber} | Transactional | `notify.order.processing.email` (default off) | new |
| `order.cancelled` | Admin cancels an order. | Customer | Email | Order #{orderNumber} has been cancelled | Transactional | `notify.order.cancelled.email` | new |
| `order.refunded` | Admin records a refund, or sets an order to Refunded. | Customer | Email | Refund processed — #{orderNumber} | Transactional | `notify.order.refunded.email` | existing |

### Shipping & fulfilment

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `order.shipped` | Order set to Shipped, or every fulfilment of the order is shipped. | Customer | Email | Shipped — Order #{orderNumber} | Transactional | `notify.order.shipped.email` | existing |
| `order.delivered` | Order set to Delivered. | Customer | Email | Delivered — Order #{orderNumber} | Transactional | `notify.order.delivered.email` | existing |

### Marketing

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `cart.abandoned` | Signed-in customer leaves items in the cart 1 hour – 7 days (abandoned-carts cron). | Customer | Email | Still thinking it over, {name}? | Marketing (opt-out: `cart_reminders`) | `notify.cart.abandoned.email` | existing |
| `stock.back_in_stock` | A wishlisted product goes from sold out to in stock (store-notifications cron). | Customer | Email | {product} is back in stock | Marketing (opt-out: `back_in_stock`) | `notify.stock.back_in_stock.email` | new |
| `stock.restock_alert` | A shopper pressed "Email me when it's back" on a sold-out size and that size has stock again (store-notifications cron). Once per request; the email links to cancel the request. | Customer (who asked) | Email | {product} ({size}) is back in stock | Transactional (requested) | `notify.stock.restock_alert.email` | new |
| `review.request` | 7 days after an order is delivered (or 14 after shipped), if the customer has not reviewed (store-notifications cron). | Customer | Email | How did order #{orderNumber} go? | Marketing (opt-out: `review_requests`) | `notify.review.request.email` | new |

### Membership

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `membership.invoice` | Customer chooses a membership plan. | Member | Email | Activate your {plan} membership — Zelle {amount} | Transactional | `notify.membership.invoice.email` | existing |
| `membership.signup_reminder` | First membership invoice unpaid at 2, 5 and 10 days (membership-reminders cron). | Member | Email | Reminder: activate your {plan} membership | Transactional | `notify.membership.signup_reminder.email` | existing |
| `membership.activated` | First membership invoice marked paid. | Member | Email | Your Vitality Project membership is active | Transactional | `notify.membership.activated.email` | existing |
| `membership.renewal_invoice` | Renewal date within 3 days (membership-monthly cron). | Member | Email | {plan} renewal — {amount} via Zelle | Transactional | `notify.membership.renewal_invoice.email` | existing |
| `membership.credits_ready` | Renewal paid on a plan with free peptide credits. | Member | Email | Your {plan} peptide credits are ready | Transactional | `notify.membership.credits_ready.email` | existing |
| `membership.tier_changed` | An active member pays the invoice for a different plan. | Member | Email | You’re now on {plan} | Transactional | `notify.membership.tier_changed.email` | new |
| `membership.overdue` | Renewal invoice unpaid past the due date, during grace (membership-overdue cron). | Member | Email | Your {plan} renewal is overdue | Transactional | `notify.membership.overdue.email` | existing |
| `membership.paused` | Grace period ends unpaid (membership-overdue cron). | Member | Email | Your {plan} benefits are paused | Transactional | `notify.membership.paused.email` | existing |
| `membership.cancelled` | Member cancels from their account. | Member | Email | Your {plan} membership is cancelled | Transactional | `notify.membership.cancelled.email` | existing |

### Wholesale

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `wholesale.inquiry_received` | A business submits the wholesale inquiry form. | Wholesale buyer | Email | We received your wholesale inquiry | Transactional | `notify.wholesale.inquiry_received.email` | new |
| `wholesale.approved` | Admin approves (or reinstates) a wholesale account. | Wholesale buyer | Email | Your Vitality Project wholesale account is approved | Transactional | `notify.wholesale.approved.email` | existing |
| `wholesale.declined` | Admin rejects a wholesale inquiry. | Wholesale buyer | Email | Your Vitality Project wholesale inquiry | Transactional | `notify.wholesale.declined.email` | new |
| `wholesale.suspended` | Admin suspends a wholesale account. | Wholesale buyer | Email | Your Vitality Project wholesale account is on hold | Transactional | `notify.wholesale.suspended.email` | new |
| `wholesale.pricing_ready` | Admin saves custom quoted pricing for an approved wholesale account (and leaves "email them" ticked). | Wholesale buyer | Email | Your Vitality Project wholesale pricing is ready | Transactional | `notify.wholesale.pricing_ready.email` | new |
| `wholesale.info_requested` | Admin asks a wholesale applicant for documents or details. Carries a one-time upload link. | Wholesale buyer | Email | We need a little more information for your wholesale account | Transactional | `notify.wholesale.info_requested.email` | new |
| `wholesale.order_received` | Approved buyer places a wholesale order (Zelle or pay link). | Wholesale buyer | Email | Wholesale order #{orderNumber} received | Transactional | `notify.wholesale.order_received.email` | existing |
| `wholesale.payment_received` | Admin marks a wholesale order paid. (Shipping uses "Shipped with tracking".) | Wholesale buyer | Email | Payment received — wholesale order #{orderNumber} is being fulfilled | Transactional | `notify.wholesale.payment_received.email` | existing |

### Affiliates

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `affiliate.application_received` | Someone applies to the affiliate programme. | Affiliate | Email | Your Vitality Project affiliate application | Transactional | `notify.affiliate.application_received.email` | existing |
| `affiliate.approved` | Admin sets an affiliate to Active. | Affiliate | Email | Your affiliate application is approved | Transactional | `notify.affiliate.approved.email` | existing |
| `affiliate.declined` | Admin suspends a PENDING affiliate (declines the application). | Affiliate | Email | Your Vitality Project affiliate application | Transactional | `notify.affiliate.declined.email` | new |
| `affiliate.commission_earned` | A referred order is marked paid. | Affiliate | Email | You earned {amount} on order #{orderNumber} | Transactional | `notify.affiliate.commission_earned.email` | existing |
| `affiliate.payout_sent` | Admin records an affiliate payout. | Affiliate | Email | Your affiliate payout of {amount} is on its way | Transactional | `notify.affiliate.payout_sent.email` | new |

### Support

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `support.ticket_received` | Contact form or support ticket submitted. | Customer | Email | Support ticket received — #{ticketNumber} | Transactional | `notify.support.ticket_received.email` | existing |
| `support.ticket_reply` | Admin replies (non-internal) on a ticket. | Customer | Email | Reply on ticket #{ticketNumber} | Transactional | `notify.support.ticket_reply.email` | existing |
| `newsletter.confirm` | Someone signs up for the newsletter and is not yet confirmed. | Customer | Email | Confirm your subscription — The Vitality Project | Transactional | `notify.newsletter.confirm.email` | existing |

### Admin alerts

| Key | Trigger | Recipient | Channel | Subject / title | Type | Toggle key(s) | Status |
|---|---|---|---|---|---|---|---|
| `admin.order_new` | Any store order is placed. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Zelle pending] Order #{orderNumber} — {total} | Admin alert | `notify.admin.order_new.email`<br>`notify.admin.order_new.inapp` | existing |
| `admin.payment_received` | An order is marked paid. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [ship] #{orderNumber} paid — {total} | Admin alert | `notify.admin.payment_received.email`<br>`notify.admin.payment_received.inapp` | existing |
| `admin.zelle_stale` | Zelle order still unpaid after 7 days (stale-zelle-orders cron, once per order). | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [stale Zelle] #{orderNumber} — {days} days unpaid | Admin alert | `notify.admin.zelle_stale.email`<br>`notify.admin.zelle_stale.inapp` | existing |
| `admin.order_expired` | The unpaid-Zelle expiry cancels an order. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | Order #{orderNumber} auto-cancelled (unpaid) | Admin alert | `notify.admin.order_expired.email` (default off)<br>`notify.admin.order_expired.inapp` | new |
| `admin.order_stuck` | Paid order not shipped after N days (setting notify.stuckOrderDays, default 3; store-notifications cron, once per order). | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [stuck] #{orderNumber} paid {days} days ago, not shipped | Admin alert | `notify.admin.order_stuck.email`<br>`notify.admin.order_stuck.inapp` | new |
| `admin.order_cancelled` | An admin cancels an order (activity record for the other admins). | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | Order #{orderNumber} cancelled | Admin alert | `notify.admin.order_cancelled.inapp` | new |
| `admin.refund_issued` | A refund is recorded against an order. | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | Refund {amount} on #{orderNumber} | Admin alert | `notify.admin.refund_issued.inapp` | new |
| `admin.low_stock` | Stock falls to 5 or fewer on payment (bell), plus a daily digest email of every low SKU (store-notifications cron). | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Admin] Low stock: {count} SKUs | Admin alert | `notify.admin.low_stock.email`<br>`notify.admin.low_stock.inapp` | existing |
| `admin.out_of_stock` | An active, tracked product reaches 0 (store-notifications cron, once per sell-out). | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | Sold out: {product} | Admin alert | `notify.admin.out_of_stock.inapp` | new |
| `admin.wholesale_inquiry` | Wholesale inquiry submitted. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Wholesale] New inquiry — {business} | Admin alert | `notify.admin.wholesale_inquiry.email`<br>`notify.admin.wholesale_inquiry.inapp` | existing |
| `admin.wholesale_info_received` | A wholesale applicant answers a request for more information (uploads documents and/or replies). | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Wholesale] Documents received — {business} | Admin alert | `notify.admin.wholesale_info_received.email`<br>`notify.admin.wholesale_info_received.inapp` | new |
| `admin.wholesale_order` | Approved buyer places a wholesale order. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Wholesale] Order #{orderNumber} — {business} | Admin alert | `notify.admin.wholesale_order.email`<br>`notify.admin.wholesale_order.inapp` | existing |
| `admin.paylink_requested` | A wholesale buyer chooses "send me a pay link". Email off by default — the wholesale-order email already says SEND PAY LINK. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Pay link] Send a pay link for #{orderNumber} — {total} | Admin alert | `notify.admin.paylink_requested.email` (default off)<br>`notify.admin.paylink_requested.inapp` | new |
| `admin.paylink_pending` | Pay-link order unpaid 24h after it was placed (store-notifications cron, once per order). | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Pay link] #{orderNumber} still unpaid after 24h | Admin alert | `notify.admin.paylink_pending.email`<br>`notify.admin.paylink_pending.inapp` | new |
| `admin.affiliate_application` | Affiliate application submitted. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | New affiliate application: {name} | Admin alert | `notify.admin.affiliate_application.email`<br>`notify.admin.affiliate_application.inapp` | existing |
| `admin.affiliate_payout_request` | An affiliate requests a payout. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | Affiliate payout requested — {name} | Admin alert | `notify.admin.affiliate_payout_request.email`<br>`notify.admin.affiliate_payout_request.inapp` | existing |
| `admin.review_new` | A customer submits a product review. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | New {rating}★ review on {product} — needs approval | Admin alert | `notify.admin.review_new.email`<br>`notify.admin.review_new.inapp` | new |
| `admin.contact_new` | Contact form or support ticket submitted. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Contact] {ticketNumber} — {subject} | Admin alert | `notify.admin.contact_new.email`<br>`notify.admin.contact_new.inapp` | existing |
| `admin.business_application` | A business applies for a partner account. | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | [Admin] New business application — {business} | Admin alert | `notify.admin.business_application.email`<br>`notify.admin.business_application.inapp` | existing |
| `admin.membership_new` | A first membership invoice is paid. | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | New member: {name} ({plan}) | Admin alert | `notify.admin.membership_new.inapp` | new |
| `admin.membership_cancelled` | A member cancels. | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | Member cancelled: {name} ({plan}) | Admin alert | `notify.admin.membership_cancelled.inapp` | new |
| `admin.membership_lapsed` | A membership is paused for non-payment. | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | Membership paused: {name} | Admin alert | `notify.admin.membership_lapsed.inapp` | new |
| `admin.email_failed` | Any notification above fails at the email provider (retried automatically, up to 3 tries). | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | Email failed: {notification} to {recipient} | Admin alert | `notify.admin.email_failed.inapp` | new |
| `admin.cron_failed` | Any cron job throws (see Cron Status). | Owner (ADMIN_EMAIL / bell) | Admin in-app (bell) | Scheduled job failed: {job} | Admin alert | `notify.admin.cron_failed.inapp` | new |
| `admin.cron_overdue` | A scheduled job that has run before has not succeeded for twice its interval (checked every 10 minutes; see System health). | Owner (ADMIN_EMAIL / bell) | Email + Admin in-app (bell) | Scheduled job overdue: {job} | Admin alert | `notify.admin.cron_overdue.email` (default off)<br>`notify.admin.cron_overdue.inapp` (default off) | new |


## Other channels and surfaces

| What | Channel | Status |
|---|---|---|
| Owner text message on new order, new Zelle order, wholesale order (incl. "SEND A PAY LINK"), contact form, business and affiliate applications | SMS (`sendOwnerSms`, Twilio) | existing — unchanged, independent of the email switches |
| Order status, tracking, refunds on the customer's order page | Customer UI `/account/orders/[id]` | existing |
| Membership status, renewal date, credits | Customer UI `/account/membership` | existing |
| Affiliate earnings / payouts | Customer UI `/account/affiliate` | existing |
| Wholesale orders and invoices | Customer UI `/wholesale/portal/orders` | existing |
| "Recent emails from us" (the customer's own sent notifications) | Customer UI `/account/notifications` | **new** |
| Product hidden from storefront, storefront sanity drift | Admin bell (`SYSTEM`) | existing (`lib/products.ts`, `cron/storefront-sanity`) |
| Order sent to the supplier for fulfilment | Email to the fulfilment inbox | existing — governed by the existing Settings switch `fulfillmentAutoNotify`, not listed above |

**Not automated, so not switchable here** (an admin presses a button each
time): marketing campaigns (`/admin/campaigns` — already honour
`marketingEmail` and carry a one-click unsubscribe), admin one-off messages to
a customer, staff / gym-owner invites, the member welcome blast and the early
outreach send.

## Lifecycle coverage (audit)

| Event | Customer email | Owner email | Owner bell | Customer UI |
|---|---|---|---|---|
| Account created | welcome + confirm email | — | — | account |
| Password reset requested / password changed / sign-in email changed | reset link / **password changed** / **email changed (to old address)** | — | — | — |
| Order placed (Zelle / card / $0) | Zelle instructions / confirmation | yes | **yes** | order page |
| Payment received | yes | yes ("[ship]") | **yes** | order page |
| Unpaid 3 days / 7 days / expired | reminder / — / **cancelled** | — / yes / **yes (off by default)** | — / **yes** / **yes** | order page |
| Processing / shipped / delivered | **optional (off)** / yes (tracking) / yes | — | — | order page |
| Cancelled by admin | **yes** | — | **yes** | order page |
| Refund (full or partial) | yes (per refund) | — | **yes** | order page |
| Paid but not shipped after N days | — | **yes** | **yes** | — |
| Low stock / sold out | — | **daily digest** / — | yes / **yes** | — |
| Back in stock (wishlist) | **yes (marketing)** | — | — | — |
| Delivered + 7 days | **review request (marketing)** | — | — | — |
| Cart left 1h–7d | reminder (marketing) | — | — | — |
| Review submitted | — | **yes** | **yes** | — |
| Contact form / ticket; admin reply | received / reply | **yes** | yes | support pages |
| Wholesale inquiry / approved / declined / suspended | **received** / yes / **yes** / **yes** | yes / — | **yes** / — | portal |
| Wholesale order; pay link requested; pay link unpaid 24h | yes / — / — | yes / **optional** / **yes** | **yes** / **yes** / **yes** | portal |
| Wholesale invoice paid | yes | yes | **yes** | portal |
| Affiliate applied / approved / declined | yes / yes / **yes** | yes | **yes** | dashboard |
| Commission earned / payout requested / payout sent | yes / — / **yes** | — / yes / — | — / yes / — | dashboard |
| Membership invoice / reminders / active / renewal invoice / credits ready | yes | — | **new member** | membership page |
| Plan changed | **yes** | — | — | membership page |
| Renewal overdue / benefits paused / cancelled | yes / yes / yes | — | — / **yes** / **yes** | membership page |
| Any email fails | — | — | **yes** | — |
| Any cron job fails | — | — | **yes** | — |

Gaps deliberately left: there is no customer-initiated refund request flow
(refunds are asked for through support tickets, which already alert), no
"login from a new device" email (no device tracking exists to key it on), and
no automatic "delivered" signal from a carrier (delivery is set by an admin).

## Operations

- `ADMIN_EMAIL` (server env) is where owner alert emails go; without it the
  bell still works and the settings page shows a warning.
- Crontab line (box; same secret as every cron):

  ```
  41 * * * * curl -fsS -m 120 "http://localhost:3000/api/cron/store-notifications?secret=<CRON_SECRET>" >> /var/log/vitality-cron.log 2>&1
  ```

  It also appears on **/admin/cron-status**. The existing crons
  (`payment-reminders`, `stale-zelle-orders`, `membership-*`,
  `abandoned-carts`) are unchanged in schedule; their sends now go through the
  engine.
- Database: apply `prisma/migrations-manual/005_store_notifications.sql`
  (additive: new enum values, one defaulted column, one new table; safe to run
  twice) before deploying, or let the deploy's `prisma db push` create it.
  `node scripts/vip/verify-migration.mjs` proves it matches `schema.prisma`.
- First run of the stock job records each product's state; a product that is
  already sold out raises one "Sold out" bell entry then. Back-in-stock
  emails only follow a sell-out the job has seen. Review requests and stuck-
  order alerts only look back 45 days, so old history is never mailed.
