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
| At audit | 6 | 16 | 7 |
| After this branch | 28 | 1 | 0 |

The one item left PARTIAL is carrier label purchase (#20): it needs a
shipping-label provider account, which the store doesn't have. Packing slips
are built.

## Customer side

| # | Feature | Status at audit | Now | Where |
|---|---|---|---|---|
| 1 | Search: typos, suggestions | PARTIAL (plain `contains`) | HAVE | `lib/search.ts` ranking over the cached catalogue (prefix, joined forms, Damerau-Levenshtein, synonyms that point at real products), "Did you mean", ARIA type-ahead; `/search`, `/products?search=`, `api/products/search` |
| 2 | Catalogue filters / sort | HAVE (basic) | HAVE | Price range, size and in-stock facets on `/products` (`lib/catalog.ts` `getProductListing`) |
| 3 | Review photos, verified buyer | PARTIAL | HAVE | Up to 3 photos per review, buyers only, content-checked, re-encoded (EXIF stripped), private until the review is approved; "Verified buyer" badge (`lib/review-photos.ts`) |
| 4 | Product Q&A | MISSING | HAVE | Ask on the product page; hidden until an admin answers and publishes (`/admin/questions`); fixed RUO notice on the form and the answer box (`lib/product-questions.ts`) |
| 5 | Recently viewed | MISSING | HAVE | Ids in localStorage, shown on product pages and the cart (`hooks/useRecentlyViewed.ts`) |
| 6 | Bought together | PARTIAL | HAVE | From paid-order co-occurrence (min 2 shared orders, cached 1 h), add-all to cart; falls back to "Goes well with this" (`lib/bought-together.ts`) |
| 7 | Wishlist share | PARTIAL | HAVE | Create / replace / revoke a link; public read-only noindex page `/wishlist/shared/[token]` (`lib/wishlist-share.ts`) |
| 8 | Back-in-stock signup | PARTIAL | HAVE | "Email me when it's back" on sold-out sizes for guests (Turnstile, rate-limited) and members; emailed once on restock, cancel link (`lib/restock-signup.ts`) |
| 9 | Order tracking page | MISSING | HAVE | `/track`: order number + checkout email (`lib/order-tracking.ts`) |
| 10 | Reorder | MISSING | HAVE | Buy again on the account order list and order page (`lib/reorder.ts`) |
| 11 | Saved addresses at checkout | PARTIAL | HAVE | Pick a saved address (default preselected) or a new one, optionally saved; server only accepts the shopper's own address id |
| 12 | Guest checkout | HAVE | HAVE | — |
| 13 | Discount code UX | PARTIAL | HAVE | Apply on cart and checkout with reason / amount / new total from the same pricing as checkout (`lib/checkout-discount.ts` `previewDiscountCode`, `api/cart/discount`) |
| 14 | Gift codes | MISSING | HAVE (admin-issued) | `/admin/gift-codes` issues / voids / exports; shoppers redeem into store credit once (`lib/gift-codes.ts`). Selling one = an ordinary Zelle order, then the owner issues it |
| 15 | Refer a friend | PARTIAL | HAVE (off by default) | `/invite/<code>`, two-sided store credit on the friend's first paid order; reward amounts in Settings, 0 = off (`lib/customer-referral.ts`, `/admin/referrals`) |
| 16 | Account security | PARTIAL | HAVE | Forgot-password link; TOTP two-step with recovery codes on store and clubhouse sign-in; device list, revoke, sign out everywhere (`lib/two-factor.ts`, `lib/account-sessions.ts`, `/account/security`) |
| 17 | Email preferences | HAVE | HAVE | — |
| 18 | Data export / delete | PARTIAL | HAVE | JSON export; account deletion anonymises and keeps orders for records (`lib/account-privacy.ts`, `/account/privacy`) |

## Admin side

| # | Feature | Status at audit | Now | Where |
|---|---|---|---|---|
| 19 | Order search / filters / bulk / sort | PARTIAL | HAVE | Date range, bulk Processing / Shipped / Delivered, selection export, column sort (`lib/admin/order-filters.ts`, `api/admin/orders/bulk`) |
| 20 | Packing slips / labels | MISSING | PARTIAL | Packing slips built (`api/admin/orders/packing-slips`). Carrier labels need a label-provider account |
| 21 | Returns (RMA) | PARTIAL | HAVE (off by default) | Customer request on the order page within the window; `/admin/returns` approve / reject / received (+ restock, ledger row); refunds stay on the existing refund action. Off by default because the published policy is all sales final |
| 22 | Inventory history | PARTIAL | HAVE | `stock_movements` ledger written on every change, adjust-stock with reason, per-product history, `/admin/stock` with CSV (`lib/stock-ledger.ts`) |
| 23 | Low-stock settings | PARTIAL | HAVE | Store level in Settings → Storefront plus per-product override |
| 24 | Customer notes / tags | HAVE | HAVE | Also shown on the order page |
| 25 | Reports | PARTIAL | HAVE | `/admin/reports`: sales by day / product / category, cohorts and retention, repeat rate, time to second order |
| 26 | CSV exports | PARTIAL | HAVE | Orders follow filters / selection; refunds and tax-by-state exports; plus every new list |
| 27 | Staff roles | MISSING | HAVE | FULFILMENT role: orders, packing slips, tracking, shipping statuses only; `/admin/staff` (`lib/admin/permissions.ts`) |
| 28 | Audit log | HAVE | HAVE | — |
| 29 | Coupon manager | HAVE | HAVE | — |

## Owner visibility added on this branch

Newsletter list (`/admin/newsletter`), abandoned carts with recovery stats
(`/admin/abandoned-carts`), AI chat transcripts (`/admin/chats`),
shipping-region interest (`/admin/shipping?tab=interest`), affiliate click log
(`/admin/affiliates/clicks`), live "will reach N members" on promotions, segment
and RFM exports. Also fixed: the storefront chat never saved a transcript (wrong
foreign key) and its requests failed.

## Owner decisions still open

- Turn on returns (Settings → Fulfillment) only if the "all sales final" policy changes; update the policy page at the same time.
- Set refer-a-friend reward amounts (Settings) to switch the programme on.
- Review photos live in `private-uploads/reviews` (already a mounted volume in docker-compose); include it in server backups.
- Carrier labels need a label-provider account if wanted.
