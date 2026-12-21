# Store gap audit — vitalityproject.global

Benchmark: what a top Shopify Plus / BigCommerce store gives shoppers and staff.
Checked in code on branch `wip/adminvis` (December 2026). Each item says
**HAVE / PARTIAL / MISSING**, the evidence, and — where something is missing —
what exactly. "Built here" marks items closed on this branch.

House rules that shape the answers: no card processor (Zelle / pay link, owner
marks paid), research-use-only catalogue (no medical claims, no dosing — so
anything shopper-written goes through moderation), no SMS, no Stripe/Clerk.

## Scoreboard

| | HAVE | PARTIAL | MISSING |
|---|---|---|---|
| Before this branch | 6 | 16 | 7 |
| After this branch | 10 | 15 | 4 |

## Customer side

| # | Feature | Status | Evidence | What is missing |
|---|---|---|---|---|
| 1 | Search, typo tolerance, suggestions | PARTIAL | `api/products/search`, `(store)/search/page.tsx` — case-insensitive `contains` on name, description, SKU, category | Typo tolerance (trigram / Levenshtein), "did you mean", synonyms (e.g. "bpc" → BPC-157), type-ahead suggestions |
| 2 | Catalogue filters / sort | HAVE (basic) | `(store)/products/page.tsx`: category filter, `?search=`, `SortSelect` | Price-range and size facets |
| 3 | Product reviews (photos, moderation) | PARTIAL | `Review` model, `api/reviews` (buyers only), `review-form.tsx`, moderation at `admin/reviews` | Photo uploads (no image field), "verified buyer" badge. Any photo/text must stay behind the existing moderation queue (RUO: no use/benefit claims) |
| 4 | Product Q&A | MISSING | No model, API or UI | Would need moderation-first design; answers can't give dosing or use advice, so value is limited to handling/shipping/COA questions |
| 5 | Recently viewed | MISSING | Nothing in code | Client-side list (localStorage) on product/cart pages — no schema needed |
| 6 | Related / frequently bought together | PARTIAL | `lib/recommendations.ts` `getRelatedProducts` (related grid), one fixed pairing | "Bought together" from real order co-occurrence |
| 7 | Wishlist + share | PARTIAL | `WishlistItem`, `api/wishlist`, `wishlist-button.tsx`, `account/wishlist` | Share link / public list |
| 8 | Back-in-stock signup | PARTIAL | `lib/notify/jobs.ts` `runStockNotifications` emails wishlisters on restock | "Notify me" button on sold-out sizes; guest email signup |
| 9 | Order tracking page | **HAVE — built here** | `(store)/track`, `api/orders/track`, `lib/order-tracking.ts`: order # + checkout email, one answer for any mismatch, 10 lookups / 10 min / IP, progress, tracking links (http only), city/state only | — |
| 10 | Reorder button | **HAVE — built here** | `lib/reorder.ts`, `components/store/reorder-button.tsx` on `account/orders/[id]`: refs only, today's prices, names items no longer sold, skips membership/training invoices | Buy-again on the order *list* rows (rows are links; would need a layout change) |
| 11 | Saved addresses | PARTIAL | `Address` model, `api/account/addresses`, `account/addresses` | Checkout never offers the saved addresses — signed-in shoppers retype every time |
| 12 | Guest checkout | HAVE | Checkout "no account needed"; `checkout-zelle` handles guests | — |
| 13 | Discount code UX | PARTIAL | Code box on checkout, validated server-side on submit | Apply button with instant valid/invalid + discount shown before placing; code box on cart |
| 14 | Gift cards | MISSING | — (store credit `StoreCredit` exists) | Owner-issued gift codes could reuse store credit; without a card processor they'd be sold via Zelle like any order |
| 15 | Referral programme | PARTIAL | `(store)/refer` points to affiliates; `VipReferral` covers the clubhouse | Customer refer-a-friend with a two-sided reward |
| 16 | Account security | PARTIAL | Password reset flow, change password in settings. **Built here:** "Forgot password?" link on the store login (it had none) | 2FA (`User.twoFASecret`/`twoFAEnabled` exist, no setup/verify flow); session/device list; "sign out everywhere" |
| 17 | Email preferences | HAVE | `account/notifications`, one-click `api/unsubscribe/[token]`, newsletter unsubscribe, clubhouse prefs | — |
| 18 | Data export / delete | PARTIAL | `api/vip/account` deletes clubhouse data only | "Download my data" export; store-account deletion (orders must be kept for records — anonymise instead) |

## Admin side

| # | Feature | Status | Evidence | What is missing |
|---|---|---|---|---|
| 19 | Order search / filters / bulk | **HAVE — built here** | `admin/orders`: search, status, payment, channel, **from/to dates**; **row selection with bulk Processing / Shipped / Delivered** (`api/admin/orders/bulk`, each order through the normal PATCH so emails/credit/audit apply per order), bulk packing slips, export selection. Paid / cancel / refund stay one at a time on purpose | Column sort |
| 20 | Packing slips / labels | PARTIAL — slips **built here** | `api/admin/orders/packing-slips` (standalone printable HTML, one per page, no prices, escaped, RUO line), from the order page or a selection | Carrier label purchase (would need a shipping-label provider account) |
| 21 | Refunds / returns (RMA) | PARTIAL | `Refund` model + `api/admin/orders/[id]/refund`. **Built here:** order page lists past refunds | Return requests (customer-initiated RMA, reasons, received/restocked states) |
| 22 | Inventory history / adjustments | PARTIAL | Size edits audit-logged; `lib/inventory.ts` logs oversells | Stock-movement ledger (sale, restock, adjustment + reason) and per-product history view |
| 23 | Low-stock settings | **HAVE — built here** | Settings → Storefront "Low-stock alert level" (`lowStockThreshold`, default 5) now drives the payment pipeline, order PATCH, daily stock job and dashboard (was hard-coded 5 in four places) | Per-product override |
| 24 | Customer notes / tags | HAVE | `CustomerNote`, `Tag`/`UserTag`, panels on `admin/customers/[id]`. **Built here:** order page shows the customer's latest/pinned notes and order count | — |
| 25 | Reports | PARTIAL — sales **built here** | **`admin/reports`**: sales by day (chart + table), by product, by category, any date range in the store's time zone, refunds netted, CSV per view. `admin/analytics`, `admin/insights` (RFM) existed | Cohort / repeat-purchase retention report |
| 26 | CSV exports | PARTIAL | Orders (**now follows list filters or selection; line items, units, ship-to appended**), customers, products, commissions, pricing. **Built here:** newsletter, abandoned carts, region interest, affiliate clicks, segment customers, RFM scores, sales reports | Refunds export, tax-by-state export |
| 27 | Staff roles / permissions | MISSING | `UserRole` = CUSTOMER / AFFILIATE / ADMIN; every admin can do everything | Roles such as "fulfilment only" (orders, slips, tracking; no prices/settings) |
| 28 | Activity / audit log | HAVE | `admin/audit` over `AuditLog` (filter, paging); new admin actions here log too | — |
| 29 | Discount / coupon manager | HAVE | `DiscountCode` + `CouponRule`: min order, max uses, per-customer, new-customer-only, products/categories, expiry, atomic use claim | — |

## Also built on this branch (owner visibility over data already collected)

Newsletter list (`admin/newsletter`), abandoned carts with recovery stats
(`admin/abandoned-carts`), AI chat transcripts (`admin/chats`), shipping-region
interest (`admin/shipping?tab=interest`), affiliate click log with landing page
(`admin/affiliates/clicks`), live "will reach N members" on promotions, segment
and RFM CSV exports. Fixed on the way: the storefront chat wrote its widget token
into a foreign key, so no transcript was ever saved and the request failed.

## Remaining gaps, by priority for running the store day to day

1. **Saved addresses at checkout (11)** — repeat buyers retype addresses; highest friction left in the buy path.
2. **Discount code Apply + preview (13)** — shoppers can't see a code worked until after placing.
3. **Staff roles (27)** — needed the day someone other than the owner packs orders.
4. **Stock-movement ledger (22)** — "why is this size at 3?" has no answer today.
5. **Back-in-stock "notify me" for guests (8)** and **type-tolerant search (1)** — demand capture.
6. **Return requests (21)**, **data export / account anonymise (18)**, **2FA + sessions (16)**.
7. Nice-to-have: recently viewed (5), bought-together (6), wishlist share (7), cohort report (25), refunds/tax CSV (26), carrier labels (20), gift codes on store credit (14). Product Q&A (4) and review photos (3) only with moderation-first design under the RUO rules.
