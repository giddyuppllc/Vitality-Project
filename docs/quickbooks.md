# QuickBooks Payments — membership card billing

Members on any paid tier (Club, Plus, Premium Stacks) can pay their monthly membership by card
through QuickBooks Payments, with the card kept on file and charged automatically each renewal.
Zelle stays exactly as it was, side by side. Prices always come from the live tier settings
(`/admin/membership`); card members pay the same price as Zelle members.

**Inert until set up.** Nothing changes on the site until all four env vars below are on the
server **and** an admin has pressed **Connect QuickBooks** on `/admin/billing`. Until then the card
option is not shown anywhere, the card cron does nothing, and Zelle works unchanged.

## 1. The Intuit developer app (once)

1. Sign in at <https://developer.intuit.com> with an Intuit account that can reach the QuickBooks
   company taking the membership payments (Kevin's).
2. **Dashboard → Create an app → QuickBooks Online and Payments.** Name it e.g. "The Vitality Project".
3. **Scopes:** tick both `com.intuit.quickbooks.accounting` and `com.intuit.quickbooks.payment`.
4. **Keys & credentials → Production** (Intuit asks for an app assessment questionnaire before it
   releases production keys; sandbox keys work immediately for a trial run):
   - **Redirect URI:** `https://vitalityproject.global/api/admin/quickbooks/callback`
     (for a sandbox trial also add it under Development).
   - **Host domain / launch URL:** `https://vitalityproject.global/admin/billing`
   - **Disconnect URL:** `https://vitalityproject.global/admin/billing`
   - **Privacy policy / EULA:** `https://vitalityproject.global/privacy`, `https://vitalityproject.global/terms`
5. Copy the **Client ID** and **Client Secret** into the server env (below).

**The QuickBooks company must have QuickBooks Payments turned on** (QuickBooks → Settings →
Account and settings → Payments, or apply at quickbooks.intuit.com/payments). Without it the
connection succeeds but every card call is refused. Sandbox companies have Payments on by default.

## 2. Server env (`/opt/vitality/.env.production` on the box)

| Name | What |
|---|---|
| `QBO_CLIENT_ID` | the Intuit app's Client ID (Production keys in production) |
| `QBO_CLIENT_SECRET` | the Intuit app's Client Secret |
| `QBO_ENC_KEY` | 32 random bytes, base64 — encrypts the QuickBooks tokens at rest. Generate on the box: `openssl rand -base64 32`. Changing it means connecting again. |
| `QBO_ENV` | `production`, or `sandbox` for a trial against an Intuit sandbox company |
| `QBO_REDIRECT_URI` | optional; default `NEXT_PUBLIC_APP_URL` + `/api/admin/quickbooks/callback` |

`QBO_TOKEN_URL`, `QBO_REVOKE_URL`, `QBO_API_BASE`, `QBO_PAYMENTS_BASE` exist only to point the app at
the local fake Intuit for tests. **Never set them in production.**

Restart the app after setting them, then:

## 3. Connect (an admin, once)

`/admin/billing` → **Connect QuickBooks** → sign in to Intuit → choose the company → back on
`/admin/billing` showing "Connected to <company>". The connect and disconnect are audit-logged.

## 4. Cron (one line on the box)

```
45 13 * * *  curl -fsS "https://vitalityproject.global/api/cron/membership-card-renewals?secret=$CRON_SECRET" >/dev/null
```

Daily is enough; more often is harmless (every attempt is idempotent). Each run also refreshes the
QuickBooks token, which is what keeps the connection alive (Intuit refresh tokens rotate and expire
after 100 days unused). It shows on `/admin/cron-status` and System health as "Membership card renewals".

## How it works

- **Card capture.** The card form sends the number straight from the member's browser to Intuit's
  token endpoint; our server only ever receives Intuit's one-time token. The token becomes a card
  on file on the member's QuickBooks customer (found by "Name (email)", or made). We store only
  Intuit's customer id and card id, the brand, last 4 and expiry — never the number or CVC.
- **Signup.** `/membership` → Card → card form → `POST /api/membership/subscribe`
  `{ paymentMethod: 'card', cardToken }`. The usual membership invoice Order is raised and charged at
  once; a captured charge runs the same paid-cycle path as an admin's Zelle mark-paid
  (`confirmOrderPayment` → activation: status, credits reset, free supplies, `renewsAt`, welcome).
  A decline leaves the invoice open; the member can try another card or pay that invoice by Zelle.
- **Renewal.** The cron charges every active card member whose `renewsAt` has passed, on a fresh
  renewal invoice. `membership-monthly` no longer emails card members a Zelle invoice while
  QuickBooks is connected.
- **Declines.** Retried automatically 2 and 5 days later (3 attempts in all). The member gets one
  "card declined — update your card" email per invoice; benefits stay on through the existing
  14-day grace, and the existing overdue cron reminds (now naming the card) and pauses at the end.
  After the last automatic attempt the owner gets a bell alert. Updating the card from
  `/account/membership` charges the open invoice straight away. `/admin/billing` lists failed
  renewals with a **Retry charge** button (audit-logged).
- **No double charge.** Every attempt is a `MembershipCharge` row; `(orderId, attempt)` and Intuit's
  `Request-Id` are unique. If Intuit's answer is lost (timeout, 5xx), the attempt is marked
  "unknown" and replayed with the **same** Request-Id — Intuit returns the original charge, never a
  second one. A short per-membership lease stops two card operations for one member overlapping.
- **Books.** Each captured charge is written to QuickBooks as a **SalesReceipt** (DocNumber = the
  invoice number, the member's customer, one service item "Vitality Membership" made once under an
  income account, linked to the Payments charge via `TxnSource: IntuitPayment` + the charge id). A
  failure never blocks the payment; it shows on `/admin/billing` and the cron writes it again.
- **Refunds.** On the invoice's admin order page, **Issue Refund → Original Payment** refunds through
  QuickBooks Payments (partial or full, keyed on the Refund row so a retried request never refunds
  twice), records the usual Refund row, audit entry and customer email, and books a RefundReceipt
  (from Undeposited Funds). A refund does not cancel the membership — cancel it separately if wanted.
- **Member account.** `/account/membership` shows the card (brand, last 4, expiry), **Update card**,
  **Switch to Zelle** (the card stays saved; any open invoice gets its Zelle details emailed) and
  back to the saved card in one tap. Cancel works as before and stops all future charges.
- **Disconnect.** `/admin/billing` → Disconnect revokes the tokens. Card payment disappears; card
  members fall back to Zelle renewal invoices until it is connected again (their saved cards stay
  on their QuickBooks customers).

## Testing

- `npm test` includes `test/membership/quickbooks.test.ts`: every route above against a throwaway
  Postgres and the fake Intuit (`scripts/fake-intuit.mjs`) — inert mode, OAuth connect + token
  rotation, card signup, concurrent renewals, lost answers, declines and retries, admin retry,
  refunds, switching, cancel, disconnect, and that no card number lands in the database.
- `npm run build && npm run verify:membership-card` runs the real build under `next start` against
  the same fakes, over HTTP with real sign-ins.
- A first live check after connecting: join Club with a real card, see it on `/admin/billing` and
  as a sales receipt in QuickBooks, then refund it from the order page.

Migration: `prisma/migrations-manual/019_membership_quickbooks.sql` (additive, idempotent).
