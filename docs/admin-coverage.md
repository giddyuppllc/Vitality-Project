# Store admin coverage (vitalityproject.global/admin)

Audit date: 2026-12-30, branch `feat/vip-admin`. Scope: `src/app/admin` (not the clubhouse admin
under `src/app/admin/vip`) and the storefront it drives (`src/app/(store)`, `src/components/store`).
Partners, knowledge/videos, coaching, nutrition and AI settings are being built on other branches
and are left out of this audit.

"Gap" means the value can only be changed in code, in the database or by env var, or the admin can
see it but not change it.

| Area | Editable from the admin today | Gap | Fixed? |
|---|---|---|---|
| Membership tiers (`/admin/membership` → Tiers) | Name, tagline, monthly price (and whether current members move to it), member discount %, monthly store credit, vouchers per month, points multiplier, free shipping, free supplies, open/closed, perks list (one per line; line order = display order), internal supply notes | The "Most Popular" ribbon was always on Level 2, and the "Fully coached" badge on Level 3 was hard-coded | **Fixed.** Membership & promos → Page copy → Plan cards: which tier gets the ribbon, the ribbon text, a badge line per tier, and the Level 3 voucher note |
| Membership page copy (`membership-client.tsx`) | Nothing | Hard-coded: the header kicker, title and intro; the "What's included" box; the join box; the member-supplies panel (photo, label, heading, text); the "What Members Get" cards; the closing call to action | **Fixed.** Five blocks in Page copy (also a Page copy tab on Membership & promos). The current text is the default. `{freeShippingTiers}`, `{suppliesTiers}` and `{bottomLine}` fill in from the live tier values. The photo can be uploaded. The terms & rules stay in code (compliance). |
| Homepage (`(store)/page.tsx`) | Featured products (per-product "Featured on homepage") | Every word, photo and button was hard-coded: the hero, trust bar, story panel, research-area tiles, featured heading, quality banner and membership CTA | **Fixed.** Seven Homepage blocks: text, buttons and links, photos (upload), cards (add, remove, reorder). An empty list hides its section. |
| Announcement bar | Only a live promotion's banner text (Promotions tab) | No standalone notice without creating a promotion | **Fixed.** Page copy → Every page → Announcement bar (text plus an optional link; hidden while empty, which is how it ships) |
| Footer | Category links (from the catalogue) | The newsletter heading and text, the tagline and the bottom line were hard-coded | **Fixed.** Page copy → Every page → Footer. The RUO disclaimer stays fixed. |
| Newsletter pop-up (`exit-intent-modal.tsx`) | Nothing | Hard-coded pre-launch copy ("Don't miss launch day", "the moment ordering opens") shown on every page; no way to turn it off | **Fixed.** Page copy → Every page → Newsletter pop-up, with an on/off switch and all the text. The shipped text is unchanged, so **Kevin should review it**: it still reads as pre-launch. |
| Products: edit page | Name, short and full description, compare-at price, SKU, stock (unsized), low-stock level, status, featured, category, tags, sizes (name, SKU, price, stock, ship note), photos (upload, card image, per-size photo), stock adjustments, price history | `seoTitle`/`seoDesc` are read by the product page but no form or API wrote them | **Fixed.** A "Search & link previews" section on the edit page; the PATCH API accepts both (70/170 characters, blank = default), and saves are audited as before |
| Products: new page | Name, descriptions, first size, image, tags, status, category | Image was URL only (upload existed only on the edit page) | **Fixed.** The upload picker, with the paste-a-link fallback |
| Products: slug | Not editable after create | Changing it breaks shared links and needs a redirect | Not fixed: needs a redirect table first |
| Products: per-size member price | `/admin/pricing` grid (with bulk markup) | Not on the product page's sizes editor | Not fixed (editable today, just on another screen) |
| Products: bulk actions | Status, feature, unfeature, archive, CSV export | No bulk category or tag change, no CSV import | Not fixed |
| Categories | Name, slug (warns on change), description, image upload, delete | No display order, no hide switch, no parent/subcategory UI (`parentId` exists) | **Order and hide fixed (round 2):** up/down arrows and Hide/Show on /admin/categories. These add two fields to Category (`sortOrder Int @default(0)`, `hidden Boolean @default(false)`). The store menus, filters and /shop follow the order and skip hidden categories; a hidden category's page still opens by link. Subcategories are not done |
| Stacks | Everything: names, copy, image upload, components, pricing mode, order, active, SEO | Card colour choices are a fixed list | Fine as is |
| Volume tiers (`/admin/stacks` → Volume tiers) | Up to 6 tiers {count, %}, which categories count, "Members get these too" | The stacks/supplies exclusions and the tier label wording are in code | Not fixed (low impact) |
| Discount codes | Full create/edit/delete: types, minimums, limits, dates, product/category/tier limits, members-only, stackable | None | n/a |
| Gift codes | Issue, void, export | Amount and expiry can't be edited after issue | Not fixed (void and reissue works) |
| Promotions | Full CRUD, including banner text | Banner style is fixed | Fine as is |
| Shipping zones/rates | Full CRUD, a "free above" amount per rate | Which tiers ship free is a tier setting (editable) | n/a |
| Tax | Per-state overrides, B2B exemption (Settings) | Built-in state rates live in code; admin overrides them | Fine as is |
| Payment details (Settings) | Zelle name, tag/email and phone; ACH; wire | The email wording around them was hard-coded; checkout/confirmation page wording still is | **Emails fixed (round 2).** Checkout and confirmation page wording is not |
| Transactional emails | On/off per notice, stuck-order days, sent log | No subject or body editing | **Fixed (round 2) for 26 customer/member emails**, listed below. `/admin/emails` edits the subject, preview line, heading, paragraphs, buttons and sign-off, with the merge fields listed and checked on save. It shows a live preview from the real template and has a send-test-to-me button and reset. The RUO footer, address, unsubscribe line, no-refunds notice and data blocks (Zelle box, items, tracking, links) stay in code. Not converted yet: admin/staff alerts, wholesale, affiliate, support-ticket, abandoned-cart, invite and account-security emails |
| Legal pages (terms, privacy, shipping policy) | Nothing | Hard-coded TSX | Left in code on purpose (legal text) |
| FAQ, About, Contact, Research | Nothing | All hard-coded TSX | **Fixed (round 2):** Page copy → Info pages. The FAQ is a Q&A list (group, question, answer); About and Research are title/intro/sections. Contact covers the words around the form. Search title/description are editable too. Rich text supports paragraphs, `- ` bullets, `**bold**` and `[link](/path)`; the RUO notices stay in code |
| Education pages (what-are-peptides and 7 more) | Nothing | All hard-coded TSX | **Fixed (round 2):** Page copy → Education pages, same article layout. Disclaimers stay in code |
| Navbar and footer link lists | Category links only | Fixed link lists | **Fixed (round 2):** Page copy → Every page → Top menu / Footer links. Each link has a label, a link (checked like the others), order, show/hide, a dropdown or column group, and a highlight (top menu only). `@categories` inserts the live category links |
| Blog | Full CRUD, publish/draft, related links | Cover image was URL only; no SEO fields; the body is raw HTML | **Cover upload fixed.** SEO fields need a Post schema change; no rich-text editor |
| CoAs | Full CRUD with file upload | None | n/a |
| Product page trust badges, no-refunds notice, US-only notice | Nothing | Hard-coded | Not fixed (compliance or policy text; low weekly need) |
| AI chat (greeting, prompt, key, model) | Nothing | env var and code | Being built by the AI builder |
| Settings page | Site name, emails, maintenance, affiliates, referral rewards, returns, low-stock level, free-shipping threshold, Zelle/ACH/wire, alert contacts, tax | None found | n/a |
| Admin navigation | Every top-level page is in the sidebar | `/admin/campaigns/early-outreach` was linked only from a banner that disappears after sending; the new `/admin/content` needed a link | **Fixed.** Page copy is in the sidebar; Early outreach has a button on Campaigns; `test/admin/coverage-nav.test.ts` keeps every page linked |

## How page copy works

- Definitions and the shipped copy are in `src/lib/site-content-defs.ts`, a pure module shared by the
  admin editor and the store.
- Saved edits go in `site_settings` as `content:<blockId>`, as JSON holding only the fields that differ
  from the shipped copy. No row means the shipped copy. Resetting deletes the row.
- Reads go through `getContent` / `getContents` in `src/lib/site-content.ts`, kept in the shared data
  cache (tag `site-content`). A save invalidates the cache and schedules the edge HTML purge
  (`purgeEdgeHtml('site-content')`).
- APIs: `GET /api/admin/content`, plus `PUT` and `DELETE /api/admin/content/[id]`. These are admin
  only (`adminSession`) and audited (`content.update` / `content.reset`, before/after per field).
- Validation: lengths, required fields, links limited to a site path or `https://`, images, and
  select options. Stored rows are re-validated on read, so a hand-edited row can never break a page.
- Adding a block means adding its definition to `CONTENT_BLOCKS` and reading it on the page. The
  editor appears automatically.

## Editable emails (round 2)

- Wording definitions (merge fields, slots, original text) live in `src/lib/email-copy-defs.ts`.
- Saved edits go in `site_settings` as `emailcopy:<id>`, holding the changed slots only.
- The templates read a process snapshot (`src/lib/email-copy.ts`). A save refreshes it at once; it also
  refreshes in the background when it is more than 60 s old.
- Preview renders the real template through `src/lib/email-copy-preview.ts`, with every value a
  `[Field name]` label and amounts at $0.00. Unsaved edits are applied through AsyncLocalStorage, so
  they never reach a real email.
- The test send goes only to the signed-in admin's address, at most one every 10 s, and is audited.
- APIs: `GET /api/admin/emails`; `PUT` and `DELETE /api/admin/emails/[id]`; `POST
  /api/admin/emails/[id]/preview` and `/test`. Audit actions: `email.copy.update`, `email.copy.reset`,
  `email.copy.test`.
- Emails covered:
  - Payment: Zelle instructions, payment received, unpaid-order reminder.
  - Membership: invoice, renewal invoice, signup reminder, activated, monthly vouchers, cancelled,
    renewal overdue, benefits paused, plan changed.
  - Orders: confirmed, packing, shipped, delivered, refunded, cancelled, unpaid-cancelled, review
    request.
  - Account: welcome, password reset, confirm email.
  - Stock & gifts: restock alert, wishlist back in stock, gift code.
- The original wording is kept as-is. Some of it now conflicts with the store's current offer and
  should be reviewed by the owner:
  - The welcome email says peptides are "stored and shipped refrigerated" and "Orders over $200 ship
    free".
  - The membership invoice says "free bac water + syringes" and "1–3 free peptides per cycle".
  - The renewal invoice now has its own heading ("Your … membership renews soon"). Before, it reused
    the signup email's "Welcome to …".
