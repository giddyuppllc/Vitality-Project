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
| Categories | Name, slug (warns on change), description, image upload, delete | No display order (the shop sorts by name), no hide switch, no parent/subcategory UI (`parentId` exists) | Not fixed: needs a `sortOrder` field on the shared Category model |
| Stacks | Everything: names, copy, image upload, components, pricing mode, order, active, SEO | Card colour choices are a fixed list | Fine as is |
| Volume tiers (`/admin/stacks` → Volume tiers) | Up to 6 tiers {count, %}, which categories count, "Members get these too" | The stacks/supplies exclusions and the tier label wording are in code | Not fixed (low impact) |
| Discount codes | Full create/edit/delete: types, minimums, limits, dates, product/category/tier limits, members-only, stackable | None | n/a |
| Gift codes | Issue, void, export | Amount and expiry can't be edited after issue | Not fixed (void and reissue works) |
| Promotions | Full CRUD, including banner text | Banner style is fixed | Fine as is |
| Shipping zones/rates | Full CRUD, a "free above" amount per rate | Which tiers ship free is a tier setting (editable) | n/a |
| Tax | Per-state overrides, B2B exemption (Settings) | Built-in state rates live in code; admin overrides them | Fine as is |
| Payment details (Settings) | Zelle name, tag/email and phone; ACH; wire | The checkout, confirmation and email wording around them is hard-coded ("usually same day") | Not fixed: see emails |
| Transactional emails | On/off per notice, stuck-order days, sent log | No subject or body editing for any of the ~56 templates (`src/lib/email-templates.ts`) | **Not fixed. Top remaining gap.** Needs an override layer per template (subject plus intro/outro blocks) with tokens |
| Legal and info pages (FAQ, terms, privacy, shipping, about, contact, education pages) | Nothing | All hard-coded TSX | Not fixed. Legal text is deliberately left in code. A FAQ and about-page editor is the next candidate (same content-block engine, with a list-of-Q&A field) |
| Navbar and footer link lists | Category links only | Fixed link lists | Not fixed: needs a menu editor (a cards field with href would work) |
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
