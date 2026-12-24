// ──────────────────────────────────────────────────────────────────────────
// The Vitality Project — transactional email templates
// Server-rendered HTML (no React). Each builder returns { subject, html, text }.
// Branding: dark navy background (#0c0e1a), white text, brand purple (#6270f2).
// ──────────────────────────────────────────────────────────────────────────

import type { ZelleIdentity } from '@/lib/zelle'
import { DEFAULT_TIER_LABELS, tierShortName, type TierLabels } from '@/lib/membership-tiers'
import { siteConfigSnapshot, type BankDetails } from '@/lib/site-settings'

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'
// Brand name, footer address and support address come from admin → Settings
// (lib/site-settings; env COMPANY_ADDRESS and the old defaults when unset).
// Templates are synchronous, so they read the last loaded values.
const brand = () => siteConfigSnapshot()

// ──────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

type WrapOptions = {
  preheader?: string
  includeMarketingFooter?: boolean // adds unsubscribe line
}

/**
 * Branded HTML wrapper. Inlined styles for email-client compatibility.
 */
function wrap(innerHtml: string, opts: WrapOptions = {}): string {
  const { preheader = '', includeMarketingFooter = false } = opts
  const { siteName, companyAddress } = brand()
  const name = escapeHtml(siteName)
  const unsubscribe = includeMarketingFooter
    ? `<p style="margin:8px 0 0 0;font-size:11px;color:#6b7280;">
         You are receiving this because you are subscribed to ${name}.
         <a href="${APP_URL}/account/settings" style="color:#8193f8;text-decoration:underline;">Manage preferences / unsubscribe</a>
       </p>`
    : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>${name}</title>
</head>
<body style="margin:0;padding:0;background-color:#0c0e1a;color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0c0e1a;">${escapeHtml(preheader)}</div>` : ''}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#0c0e1a;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#111118;border:1px solid rgba(255,255,255,0.08);border-radius:16px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="padding:28px 32px;border-bottom:1px solid rgba(255,255,255,0.06);">
              <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;letter-spacing:0.28em;color:#8193f8;font-weight:700;">
                ${escapeHtml(siteName.toUpperCase())}
              </div>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px;color:#e5e7eb;font-size:15px;line-height:1.6;">
              ${innerHtml}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding:24px 32px;border-top:1px solid rgba(255,255,255,0.06);background-color:#0c0e1a;">
              <p style="margin:0 0 10px 0;font-size:11px;line-height:1.5;color:#6b7280;">
                <strong style="color:#9ca3af;">Research Use Only (RUO).</strong>
                Products sold by ${name} are intended for in-vitro
                laboratory research purposes only. Not for human or veterinary
                use. Not for diagnostic or therapeutic purposes.
              </p>
              <p style="margin:0;font-size:11px;color:#6b7280;">
                ${escapeHtml(companyAddress)}
              </p>
              ${unsubscribe}
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0 0;font-size:11px;color:#4b5563;">
          © ${new Date().getFullYear()} ${name}. All rights reserved.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`
}

// Button + heading + paragraph helpers for consistent inner-body layout
function h1(text: string): string {
  return `<h1 style="margin:0 0 16px 0;font-size:22px;font-weight:700;color:#ffffff;line-height:1.3;">${escapeHtml(text)}</h1>`
}
function p(text: string): string {
  return `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#d1d5db;">${text}</p>`
}
function button(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;"><tr><td style="border-radius:12px;background-color:#6270f2;">
    <a href="${href}" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(label)}</a>
  </td></tr></table>`
}
function divider(): string {
  return `<div style="height:1px;background-color:rgba(255,255,255,0.08);margin:20px 0;"></div>`
}
function box(inner: string): string {
  return `<div style="background-color:#1a1a26;border:1px solid rgba(255,255,255,0.06);border-radius:12px;padding:18px;margin:16px 0;">${inner}</div>`
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Admin Message — generic wrapper for one-off outbound from admin
// ──────────────────────────────────────────────────────────────────────────

export function adminMessage(args: {
  subject: string
  body: string // raw HTML or plain text (newlines preserved)
  recipientName?: string | null
}) {
  const { subject, body, recipientName } = args

  // Detect if body is already HTML (has any tags). If not, escape + wrap in <p>.
  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(body)
  const safeBody = looksLikeHtml
    ? body
    : body
        .split(/\n{2,}/)
        .map(
          (para) =>
            `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#d1d5db;">${escapeHtml(
              para,
            ).replace(/\n/g, '<br/>')}</p>`,
        )
        .join('')

  const greeting = recipientName
    ? p(`Hi ${escapeHtml(recipientName)},`)
    : ''

  const inner = `
    ${h1(subject)}
    ${greeting}
    ${safeBody}
    ${divider()}
    ${p(`Questions? Just reply — a real human reads every email.`)}
  `

  const textBody = looksLikeHtml
    ? body.replace(/<[^>]+>/g, '').replace(/\s+\n/g, '\n').trim()
    : body

  const text = `${recipientName ? `Hi ${recipientName},\n\n` : ''}${textBody}

— The Vitality Project
`

  return {
    subject,
    html: wrap(inner, { preheader: subject }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Marketing Campaign wrapper — wraps admin-authored HTML in the branded
// shell and appends a prominent unsubscribe link to the footer.
// ──────────────────────────────────────────────────────────────────────────

export function marketingWrapper(args: {
  subject: string
  body: string // admin-authored HTML (trusted)
  unsubscribeUrl: string
}): string {
  const { subject, body, unsubscribeUrl } = args

  const unsubscribeBlock = `
    <div style="margin-top:24px;padding-top:18px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;line-height:1.5;color:#9ca3af;">
      You're receiving this marketing email from The Vitality Project.<br/>
      <a href="${unsubscribeUrl}" style="color:#8193f8;text-decoration:underline;font-weight:600;">Unsubscribe</a>
      &nbsp;·&nbsp;
      <a href="${APP_URL}/account/settings" style="color:#8193f8;text-decoration:underline;">Manage preferences</a>
    </div>
  `

  const inner = `${body}\n${unsubscribeBlock}`

  return wrap(inner, {
    preheader: subject,
    includeMarketingFooter: true,
  })
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Order Confirmation
// ──────────────────────────────────────────────────────────────────────────

export type OrderItemLine = {
  name: string
  quantity: number
  price: number // cents
  total?: number // cents, optional (fallback: price * quantity)
}

export type ShippingAddressShape = {
  name: string
  line1: string
  line2?: string | null
  city: string
  state: string
  zip: string
  country?: string | null
}

export function orderConfirmation(args: {
  orderNumber: string
  customerName: string
  items: OrderItemLine[]
  subtotal: number
  total: number
  shippingAddress: ShippingAddressShape
}) {
  const { orderNumber, customerName, items, subtotal, total, shippingAddress } =
    args

  const itemsHtml = items
    .map((it) => {
      const lineTotal = it.total ?? it.price * it.quantity
      return `<tr>
        <td style="padding:8px 0;color:#e5e7eb;font-size:14px;">
          ${escapeHtml(it.name)} <span style="color:#6b7280;">× ${it.quantity}</span>
        </td>
        <td align="right" style="padding:8px 0;color:#ffffff;font-size:14px;">${formatMoney(lineTotal)}</td>
      </tr>`
    })
    .join('')

  const addressHtml = [
    escapeHtml(shippingAddress.name),
    escapeHtml(shippingAddress.line1),
    shippingAddress.line2 ? escapeHtml(shippingAddress.line2) : null,
    `${escapeHtml(shippingAddress.city)}, ${escapeHtml(shippingAddress.state)} ${escapeHtml(shippingAddress.zip)}`,
    shippingAddress.country ? escapeHtml(shippingAddress.country) : 'US',
  ]
    .filter(Boolean)
    .join('<br/>')

  const body = `
    ${h1(`Order confirmed, ${escapeHtml(customerName)}`)}
    ${p(`Thanks for your order. We're preparing it for fulfillment now and will email you tracking info as soon as it ships.`)}
    ${box(`
      <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Order</div>
      <div style="font-size:18px;font-weight:700;color:#ffffff;">#${escapeHtml(orderNumber)}</div>
    `)}
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;">
      ${itemsHtml}
      <tr><td colspan="2" style="padding:10px 0 0 0;"><div style="height:1px;background:rgba(255,255,255,0.08);"></div></td></tr>
      <tr>
        <td style="padding:8px 0;color:#9ca3af;font-size:14px;">Subtotal</td>
        <td align="right" style="padding:8px 0;color:#e5e7eb;font-size:14px;">${formatMoney(subtotal)}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;color:#ffffff;font-size:15px;font-weight:700;">Total</td>
        <td align="right" style="padding:8px 0;color:#ffffff;font-size:15px;font-weight:700;">${formatMoney(total)}</td>
      </tr>
    </table>
    ${divider()}
    <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:8px;">Shipping to</div>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#d1d5db;">${addressHtml}</p>
    ${button('View order', `${APP_URL}/account/orders`)}
    ${p(`If you have any questions about your order, just reply to this email — a real human reads it.`)}
    ${divider()}
    <div style="background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.25);border-radius:10px;padding:14px 16px;margin:8px 0 0;">
      <p style="margin:0 0 6px 0;font-size:13px;font-weight:700;color:#ffffff;">All sales are final — no refunds</p>
      <p style="margin:0;font-size:12px;line-height:1.5;color:#9ca3af;">We do not issue refunds under any circumstances, including shipping delays. The only remedy we offer is a replacement product when the original arrives with damaged packaging — contact us within 7 days of delivery with photos.</p>
    </div>
  `

  const text = `Order confirmed, ${customerName}

Order #${orderNumber}

${items.map((it) => `  ${it.name} x${it.quantity} — ${formatMoney(it.total ?? it.price * it.quantity)}`).join('\n')}

Subtotal: ${formatMoney(subtotal)}
Total:    ${formatMoney(total)}

Shipping to:
${shippingAddress.name}
${shippingAddress.line1}${shippingAddress.line2 ? '\n' + shippingAddress.line2 : ''}
${shippingAddress.city}, ${shippingAddress.state} ${shippingAddress.zip}
${shippingAddress.country || 'US'}

View your order: ${APP_URL}/account/orders

ALL SALES ARE FINAL — NO REFUNDS
We do not issue refunds under any circumstances, including shipping
delays. The only remedy we offer is a replacement product when the
original arrives with damaged packaging — contact us within 7 days of
delivery with photos.

— The Vitality Project
`

  return {
    subject: `Order confirmed — #${orderNumber}`,
    html: wrap(body, { preheader: `Your order #${orderNumber} is confirmed.` }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Order Shipped
// ──────────────────────────────────────────────────────────────────────────

export function orderShipped(args: {
  orderNumber: string
  customerName: string
  trackingNumber?: string | null
  trackingUrl?: string | null
  carrier?: string | null
}) {
  const { orderNumber, customerName, trackingNumber, trackingUrl, carrier } =
    args

  const trackingBlock = trackingNumber
    ? box(`
      <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">${escapeHtml(carrier || 'Tracking')}</div>
      <div style="font-size:16px;font-weight:600;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;">${escapeHtml(trackingNumber)}</div>
    `)
    : ''

  const body = `
    ${h1(`Your order is on its way, ${escapeHtml(customerName)}`)}
    ${p(`Order <strong style="color:#ffffff;">#${escapeHtml(orderNumber)}</strong> just shipped.`)}
    ${trackingBlock}
    ${trackingUrl ? button('Track shipment', trackingUrl) : button('View order', `${APP_URL}/account/orders`)}
    ${p(`Delivery usually takes 2–5 business days within the US.`)}
  `

  const text = `Your order is on its way, ${customerName}

Order #${orderNumber} just shipped.
${carrier ? `Carrier: ${carrier}\n` : ''}${trackingNumber ? `Tracking: ${trackingNumber}\n` : ''}${trackingUrl ? `Track: ${trackingUrl}\n` : ''}
Delivery usually takes 2–5 business days.

— The Vitality Project
`

  return {
    subject: `Shipped — Order #${orderNumber}`,
    html: wrap(body, { preheader: `Order #${orderNumber} is on its way.` }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Order Delivered
// ──────────────────────────────────────────────────────────────────────────

export function orderDelivered(args: {
  orderNumber: string
  customerName: string
}) {
  const { orderNumber, customerName } = args

  const body = `
    ${h1(`Delivered, ${escapeHtml(customerName)}`)}
    ${p(`Order <strong style="color:#ffffff;">#${escapeHtml(orderNumber)}</strong> has been delivered.`)}
    ${p(`Store your research compounds properly (most require refrigeration once reconstituted) and record your lot number for your research log.`)}
    ${button('Leave a review', `${APP_URL}/account/orders`)}
    ${p(`Anything off with your order? Just reply — we'll make it right.`)}
  `

  const text = `Delivered, ${customerName}

Order #${orderNumber} has been delivered.

Store your research compounds properly and record your lot number.

Leave a review: ${APP_URL}/account/orders

— The Vitality Project
`

  return {
    subject: `Delivered — Order #${orderNumber}`,
    html: wrap(body, { preheader: `Order #${orderNumber} has arrived.` }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Order Refunded
// ──────────────────────────────────────────────────────────────────────────

export function orderRefunded(args: {
  orderNumber: string
  customerName: string
  amount: number // cents
}) {
  const { orderNumber, customerName, amount } = args

  const body = `
    ${h1(`Refund issued, ${escapeHtml(customerName)}`)}
    ${p(`We've processed a refund of <strong style="color:#ffffff;">${formatMoney(amount)}</strong> against order <strong style="color:#ffffff;">#${escapeHtml(orderNumber)}</strong>.`)}
    ${p(`Refunds typically appear on your statement within 5–10 business days, depending on your bank.`)}
    ${button('View order', `${APP_URL}/account/orders`)}
  `

  const text = `Refund issued, ${customerName}

We've processed a refund of ${formatMoney(amount)} against order #${orderNumber}.

Refunds appear on your statement within 5–10 business days.

— The Vitality Project
`

  return {
    subject: `Refund processed — #${orderNumber}`,
    html: wrap(body, {
      preheader: `A refund of ${formatMoney(amount)} has been issued.`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Password Reset
// ──────────────────────────────────────────────────────────────────────────

export function passwordReset(args: { name: string; resetUrl: string }) {
  const { name, resetUrl } = args

  const body = `
    ${h1(`Reset your password`)}
    ${p(`Hi ${escapeHtml(name)}, we received a request to reset the password on your Vitality Project account.`)}
    ${button('Reset password', resetUrl)}
    ${p(`This link expires in 1 hour. If you didn't request a reset, you can safely ignore this email — your password won't change.`)}
    <p style="font-size:12px;color:#6b7280;margin-top:18px;word-break:break-all;">
      Or paste this link in your browser:<br/>
      <span style="color:#8193f8;">${escapeHtml(resetUrl)}</span>
    </p>
  `

  const text = `Reset your password

Hi ${name},

Click the link below to reset your password. This link expires in 1 hour.

${resetUrl}

If you didn't request a reset, just ignore this email.

— The Vitality Project
`

  return {
    subject: 'Reset your Vitality Project password',
    html: wrap(body, { preheader: 'Reset your password (link expires in 1 hour).' }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Email Verification
// ──────────────────────────────────────────────────────────────────────────

export function emailVerification(args: { name: string; verifyUrl: string }) {
  const { name, verifyUrl } = args

  const body = `
    ${h1(`Confirm your email`)}
    ${p(`Hi ${escapeHtml(name)}, please confirm your email address to finish setting up your Vitality Project account.`)}
    ${button('Verify email', verifyUrl)}
    ${p(`This link expires in 24 hours. If you didn't create an account, you can ignore this message.`)}
    <p style="font-size:12px;color:#6b7280;margin-top:18px;word-break:break-all;">
      Or paste this link in your browser:<br/>
      <span style="color:#8193f8;">${escapeHtml(verifyUrl)}</span>
    </p>
  `

  const text = `Confirm your email

Hi ${name},

Click the link below to verify your email. Link expires in 24 hours.

${verifyUrl}

— The Vitality Project
`

  return {
    subject: 'Confirm your email — The Vitality Project',
    html: wrap(body, { preheader: 'Verify your email to finish signup.' }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Welcome
// ──────────────────────────────────────────────────────────────────────────

export function welcomeEmail(args: { name: string }) {
  const { name } = args

  const body = `
    ${h1(`Welcome, ${escapeHtml(name)}`)}
    ${p(`You're in. The Vitality Project supplies research-grade peptides to scientists, clinicians, and serious longevity researchers — all shipped from our licensed Florida partner facilities.`)}
    ${box(`
      <div style="font-size:13px;color:#9ca3af;line-height:1.6;">
        <strong style="color:#ffffff;">A few things worth knowing:</strong><br/>
        · Every vial ships with a batch-specific CoA<br/>
        · Peptides are stored and shipped refrigerated<br/>
        · Orders over $200 ship free within the US
      </div>
    `)}
    ${button('Browse the catalog', `${APP_URL}/products`)}
    ${p(`Questions? Reply to this email — a real human reads it.`)}
  `

  const text = `Welcome, ${name}

You're in. The Vitality Project supplies research-grade peptides to scientists, clinicians, and longevity researchers.

· Every vial ships with a batch-specific CoA
· Peptides are stored and shipped refrigerated
· Orders over $200 ship free within the US

Browse: ${APP_URL}/products

— The Vitality Project
`

  return {
    subject: 'Welcome to The Vitality Project',
    html: wrap(body, { preheader: "You're in. Here's what to expect." }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Staff Invite
// ──────────────────────────────────────────────────────────────────────────

export function gymOwnerInvite(args: {
  name: string
  orgName: string
  orgType: string
  inviteUrl: string
  inviterName?: string
}) {
  const { name, orgName, orgType, inviteUrl, inviterName } = args
  const friendlyType = orgType.toLowerCase().replace('_', ' ')
  const inviter = inviterName ? escapeHtml(inviterName) : 'The Vitality Project team'

  const body = `
    ${h1(`You're invited to set up ${escapeHtml(orgName)}`)}
    ${p(`Hi ${escapeHtml(name)}, ${inviter} has invited you to manage <strong style="color:#ffffff;">${escapeHtml(orgName)}</strong> on The Vitality Project — your ${escapeHtml(friendlyType)}'s back-office portal.`)}
    ${p(`Activate your account to start adding trainers, managing clients, configuring your kiosk, and seeing commission reports.`)}
    ${button('Activate your account', inviteUrl)}
    ${p(`This invitation expires in 7 days. Reply to this email if you weren't expecting it.`)}
  `

  const text = `You're invited to set up ${orgName}

Hi ${name}, ${inviterName || 'The Vitality Project team'} has invited you to manage ${orgName} on The Vitality Project as the owner of this ${friendlyType}.

Activate your account: ${inviteUrl}

This invitation expires in 7 days.

— The Vitality Project
`

  return {
    subject: `Activate your account: ${orgName} on The Vitality Project`,
    html: wrap(body, { preheader: `You've been invited to manage ${orgName}.` }),
    text,
  }
}

export function staffInvite(args: {
  name: string
  orgName: string
  inviteUrl: string
}) {
  const { name, orgName, inviteUrl } = args

  const body = `
    ${h1(`You've been invited to ${escapeHtml(orgName)}`)}
    ${p(`Hi ${escapeHtml(name)}, you've been invited to join <strong style="color:#ffffff;">${escapeHtml(orgName)}</strong> on The Vitality Project's business platform.`)}
    ${p(`Accept the invite to start managing orders, clients, and your kiosk.`)}
    ${button('Accept invite', inviteUrl)}
    ${p(`This invite expires in 7 days.`)}
  `

  const text = `You've been invited to ${orgName}

Hi ${name}, you've been invited to join ${orgName} on The Vitality Project.

Accept: ${inviteUrl}

Invite expires in 7 days.

— The Vitality Project
`

  return {
    subject: `Join ${orgName} on The Vitality Project`,
    html: wrap(body, { preheader: `You've been invited to ${orgName}.` }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Affiliate Approved
// ──────────────────────────────────────────────────────────────────────────

export function affiliateApproved(args: {
  name: string
  code: string
  dashboardUrl: string
}) {
  const { name, code, dashboardUrl } = args

  const body = `
    ${h1(`You're approved, ${escapeHtml(name)}`)}
    ${p(`Your affiliate application has been approved. You can now start earning commission on every referred order.`)}
    ${box(`
      <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Your code</div>
      <div style="font-size:22px;font-weight:700;color:#8193f8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(code)}</div>
      <div style="font-size:12px;color:#6b7280;margin-top:10px;">
        Share this link:<br/>
        <span style="color:#8193f8;">${APP_URL}/?ref=${encodeURIComponent(code)}</span>
      </div>
    `)}
    ${button('Go to dashboard', dashboardUrl)}
    ${p(`Commission is paid monthly via PayPal or wire once your balance clears $50.`)}
  `

  const text = `You're approved, ${name}

Your affiliate code: ${code}
Your link: ${APP_URL}/?ref=${code}

Dashboard: ${dashboardUrl}

Commission is paid monthly once your balance clears $50.

— The Vitality Project
`

  return {
    subject: 'Your affiliate application is approved',
    html: wrap(body, { preheader: "You're in — here's your affiliate code." }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Commission Earned
// ──────────────────────────────────────────────────────────────────────────

export function commissionEarned(args: {
  name: string
  amount: number // cents
  orderNumber: string
}) {
  const { name, amount, orderNumber } = args

  const body = `
    ${h1(`You earned ${formatMoney(amount)}`)}
    ${p(`Nice — order <strong style="color:#ffffff;">#${escapeHtml(orderNumber)}</strong> just closed with your referral code.`)}
    ${box(`
      <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Commission</div>
      <div style="font-size:28px;font-weight:700;color:#8193f8;">${formatMoney(amount)}</div>
    `)}
    ${button('View earnings', `${APP_URL}/account/affiliate`)}
    ${p(`Payouts run on the 1st of each month for balances over $50.`)}
  `

  const text = `You earned ${formatMoney(amount)}

Order #${orderNumber} just closed with your referral code.

Commission: ${formatMoney(amount)}

View earnings: ${APP_URL}/account/affiliate

— The Vitality Project
`

  return {
    subject: `You earned ${formatMoney(amount)} on order #${orderNumber}`,
    html: wrap(body, {
      preheader: `New commission: ${formatMoney(amount)}`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Membership Activated
// ──────────────────────────────────────────────────────────────────────────

export function membershipActivated(args: {
  name: string
  plan: string
  discountPct: number
  peptideCredits: number
  includesSupplies: boolean
  freeShipping: boolean
}) {
  const { name, plan, discountPct, peptideCredits, includesSupplies, freeShipping } = args
  const lines: string[] = [`· ${discountPct}% off every order, automatically applied`]
  if (peptideCredits > 0)
    lines.push(
      `· ${peptideCredits} free peptide${peptideCredits === 1 ? '' : 's'} every month — just add any peptide to your cart`,
    )
  if (includesSupplies) lines.push('· Free BAC water + syringes on every order')
  if (freeShipping) lines.push('· Free priority shipping in the US')
  lines.push('· Early access to new peptides and limited batches')
  const benefitsHtml = lines.map((l) => escapeHtml(l)).join('<br/>')
  const benefitsText = lines.join('\n')

  const body = `
    ${h1(`Membership activated, ${escapeHtml(name)}`)}
    ${p(`Your <strong style="color:#ffffff;">${escapeHtml(plan)}</strong> membership is now live.`)}
    ${box(`
      <div style="font-size:13px;color:#d1d5db;line-height:1.7;">
        <strong style="color:#ffffff;">Your member benefits:</strong><br/>
        ${benefitsHtml}
      </div>
    `)}
    ${peptideCredits > 0 ? p(`Your free peptide credit${peptideCredits === 1 ? '' : 's'} for this month ${peptideCredits === 1 ? 'is' : 'are'} ready now — add any peptide to your cart and the price drops to $0 at checkout. Credits reset every month, so use them while they're fresh.`) : ''}
    ${button('Start shopping', `${APP_URL}/products`)}
  `

  const text = `Membership activated, ${name}

Your ${plan} membership is now live.

${benefitsText}
${peptideCredits > 0 ? `\nYour ${peptideCredits} free peptide credit${peptideCredits === 1 ? '' : 's'} for this month ${peptideCredits === 1 ? 'is' : 'are'} ready — add any peptide to your cart and it's free at checkout. Credits reset monthly.\n` : ''}
Start: ${APP_URL}/products

— The Vitality Project
`

  return {
    subject: 'Your Vitality Project membership is active',
    html: wrap(body, { preheader: `Your ${plan} membership is live.` }),
    text,
  }
}

// Sent on each PAID RENEWAL cycle (not first activation) so members are told
// their fresh monthly credits are loaded and use-it-or-lose-it.
export function membershipCycleCredits(args: {
  name: string
  planLabel: string
  peptideCredits: number
  includesSupplies: boolean
}) {
  const { name, planLabel, peptideCredits, includesSupplies } = args
  const pep = `${peptideCredits} free peptide${peptideCredits === 1 ? '' : 's'}`

  const body = `
    ${h1(`Your ${escapeHtml(planLabel)} credits just refreshed`)}
    ${p(`Hi ${escapeHtml(name)}, your payment cleared and this month's member credits are loaded.`)}
    ${box(`
      <div style="font-size:13px;color:#d1d5db;line-height:1.7;">
        <strong style="color:#ffffff;">Ready to use this cycle:</strong><br/>
        ${escapeHtml(`· ${pep} — add any peptide to your cart, it's $0 at checkout`)}<br/>
        ${includesSupplies ? '· Free BAC water + syringes, auto-added to your order<br/>' : ''}
      </div>
    `)}
    ${p(`Heads up: credits are use-it-or-lose-it — they reset at your next renewal, so grab them this month.`)}
    ${button('Redeem your credits', `${APP_URL}/products`)}
  `

  const text = `Your ${planLabel} credits just refreshed, ${name}

This month's member credits are loaded:
· ${pep} — add any peptide to your cart, it's free at checkout${includesSupplies ? '\n· Free BAC water + syringes, auto-added to your order' : ''}

Credits are use-it-or-lose-it and reset at your next renewal, so use them this month.

Redeem: ${APP_URL}/products

— The Vitality Project
`

  return {
    subject: `Your ${planLabel} peptide credits are ready`,
    html: wrap(body, { preheader: `${pep} waiting to use this month.` }),
    text,
  }
}

// Sent when a member cancels — confirms no further charges and that benefits
// (and any unused credits) run to the end of the paid cycle.
export function membershipCancelled(args: {
  name: string
  planLabel: string
  coverageEndsAt: Date | null
}) {
  const { name, planLabel, coverageEndsAt } = args
  const endStr = coverageEndsAt
    ? coverageEndsAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : null

  const body = `
    ${h1(`Your ${escapeHtml(planLabel)} membership is cancelled`)}
    ${p(`Hi ${escapeHtml(name)}, we've cancelled your membership — no further charges.`)}
    ${box(`
      <div style="font-size:13px;color:#d1d5db;line-height:1.7;">
        ${endStr ? `Your member benefits and any unused credits stay active until <strong style="color:#ffffff;">${escapeHtml(endStr)}</strong>.` : 'Your membership has ended.'}<br/>
        After that your account stays open at standard pricing.
      </div>
    `)}
    ${p(`Changed your mind? You can rejoin anytime and pick up the same benefits.`)}
    ${button('Rejoin', `${APP_URL}/membership`)}
  `

  const text = `Your ${planLabel} membership is cancelled, ${name}

No further charges.${endStr ? ` Your benefits and any unused credits stay active until ${endStr}.` : ''}

Rejoin anytime: ${APP_URL}/membership

— The Vitality Project
`

  return {
    subject: `Your ${planLabel} membership is cancelled`,
    html: wrap(body, { preheader: endStr ? `Benefits active until ${endStr}.` : 'Membership ended.' }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Support Ticket Created
// ──────────────────────────────────────────────────────────────────────────

export function supportTicketCreated(args: {
  name: string
  ticketNumber: string
  subject: string
}) {
  const { name, ticketNumber, subject } = args

  const body = `
    ${h1(`We got your message`)}
    ${p(`Hi ${escapeHtml(name)}, thanks for reaching out. A real person will respond within one business day.`)}
    ${box(`
      <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Ticket</div>
      <div style="font-size:16px;font-weight:700;color:#ffffff;">#${escapeHtml(ticketNumber)}</div>
      <div style="font-size:13px;color:#9ca3af;margin-top:10px;">Subject: ${escapeHtml(subject)}</div>
    `)}
    ${button('View ticket', `${APP_URL}/account/support`)}
  `

  const text = `We got your message

Hi ${name},

Thanks for reaching out. A real person will respond within one business day.

Ticket #${ticketNumber}
Subject: ${subject}

View: ${APP_URL}/account/support

— The Vitality Project
`

  return {
    subject: `Support ticket received — #${ticketNumber}`,
    html: wrap(body, {
      preheader: `We received ticket #${ticketNumber}. Reply within 1 business day.`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Support Ticket Response
// ──────────────────────────────────────────────────────────────────────────

export function supportTicketResponse(args: {
  name: string
  ticketNumber: string
  message: string
}) {
  const { name, ticketNumber, message } = args

  const body = `
    ${h1(`New reply on ticket #${escapeHtml(ticketNumber)}`)}
    ${p(`Hi ${escapeHtml(name)}, we've replied to your support ticket:`)}
    ${box(`
      <div style="font-size:14px;color:#e5e7eb;line-height:1.6;white-space:pre-wrap;">${escapeHtml(message)}</div>
    `)}
    ${button('View & reply', `${APP_URL}/account/support`)}
  `

  const text = `New reply on ticket #${ticketNumber}

Hi ${name},

${message}

View & reply: ${APP_URL}/account/support

— The Vitality Project
`

  return {
    subject: `Reply on ticket #${ticketNumber}`,
    html: wrap(body, {
      preheader: `New reply on your support ticket.`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Abandoned Cart Recovery
// ──────────────────────────────────────────────────────────────────────────

export function abandonedCartRecovery(args: {
  name: string
  items: Array<{ name: string; quantity: number; price: number }>
  cartUrl: string
}) {
  const { name, items, cartUrl } = args

  const itemsHtml = items
    .map(
      (it) => `<tr>
      <td style="padding:8px 0;color:#e5e7eb;font-size:14px;">
        ${escapeHtml(it.name)} <span style="color:#6b7280;">× ${it.quantity}</span>
      </td>
      <td align="right" style="padding:8px 0;color:#ffffff;font-size:14px;">${formatMoney(it.price * it.quantity)}</td>
    </tr>`
    )
    .join('')

  const body = `
    ${h1(`You left something behind, ${escapeHtml(name)}`)}
    ${p(`Your cart is still here waiting. Finish checkout anytime — we've saved your items.`)}
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;background-color:#1a1a26;border-radius:12px;padding:16px;">
      ${itemsHtml}
    </table>
    ${button('Complete checkout', cartUrl)}
    ${p(`Need help? Reply to this email — we're happy to answer questions about any compound in your cart.`)}
  `

  const text = `You left something behind, ${name}

Your cart is waiting:
${items.map((it) => `  ${it.name} x${it.quantity} — ${formatMoney(it.price * it.quantity)}`).join('\n')}

Complete checkout: ${cartUrl}

— The Vitality Project
`

  return {
    subject: `Still thinking it over, ${name}?`,
    html: wrap(body, {
      preheader: `Your cart is still waiting at The Vitality Project.`,
      includeMarketingFooter: true,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Low Stock Alert (ADMIN)
// ──────────────────────────────────────────────────────────────────────────

export function lowStockAlert(args: {
  adminEmail: string
  products: Array<{ name: string; sku?: string | null; inventory: number }>
}) {
  const { products } = args

  const rows = products
    .map(
      (p) => `<tr>
      <td style="padding:8px 0;color:#e5e7eb;font-size:14px;">
        ${escapeHtml(p.name)}${p.sku ? ` <span style="color:#6b7280;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;">[${escapeHtml(p.sku)}]</span>` : ''}
      </td>
      <td align="right" style="padding:8px 0;color:${p.inventory === 0 ? '#ef4444' : '#fbbf24'};font-size:14px;font-weight:700;">${p.inventory}</td>
    </tr>`
    )
    .join('')

  const body = `
    ${h1(`Low stock alert — ${products.length} SKU${products.length === 1 ? '' : 's'}`)}
    ${p(`The following products are at or below your low-stock threshold:`)}
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;background-color:#1a1a26;border-radius:12px;padding:16px;">
      <tr>
        <td style="padding:6px 0;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#9ca3af;">Product</td>
        <td align="right" style="padding:6px 0;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#9ca3af;">Stock</td>
      </tr>
      ${rows}
    </table>
    ${button('Manage inventory', `${APP_URL}/admin/products`)}
  `

  const text = `Low stock alert — ${products.length} SKU${products.length === 1 ? '' : 's'}

${products.map((p) => `  ${p.name}${p.sku ? ` [${p.sku}]` : ''}: ${p.inventory} in stock`).join('\n')}

Manage: ${APP_URL}/admin/products

— The Vitality Project (Admin)
`

  return {
    subject: `[Admin] Low stock: ${products.length} SKU${products.length === 1 ? '' : 's'}`,
    html: wrap(body, { preheader: `${products.length} products need restocking.` }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: New Order Alert (ADMIN)
// ──────────────────────────────────────────────────────────────────────────

export function newOrderAlert(args: {
  adminEmail: string
  orderNumber: string
  total: number // cents
  customerEmail: string
}) {
  const { orderNumber, total, customerEmail } = args

  const body = `
    ${h1(`New order — ${formatMoney(total)}`)}
    ${box(`
      <table width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="padding:4px 0;color:#9ca3af;font-size:13px;">Order</td><td align="right" style="padding:4px 0;color:#ffffff;font-size:13px;font-weight:700;">#${escapeHtml(orderNumber)}</td></tr>
        <tr><td style="padding:4px 0;color:#9ca3af;font-size:13px;">Total</td><td align="right" style="padding:4px 0;color:#ffffff;font-size:13px;font-weight:700;">${formatMoney(total)}</td></tr>
        <tr><td style="padding:4px 0;color:#9ca3af;font-size:13px;">Customer</td><td align="right" style="padding:4px 0;color:#e5e7eb;font-size:13px;">${escapeHtml(customerEmail)}</td></tr>
      </table>
    `)}
    ${button('View in admin', `${APP_URL}/admin/orders`)}
  `

  const text = `New order — ${formatMoney(total)}

Order: #${orderNumber}
Total: ${formatMoney(total)}
Customer: ${customerEmail}

View: ${APP_URL}/admin/orders

— The Vitality Project (Admin)
`

  return {
    subject: `[Admin] New order #${orderNumber} — ${formatMoney(total)}`,
    html: wrap(body, {
      preheader: `New order #${orderNumber} from ${customerEmail}.`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: New Business Application (ADMIN)
// ──────────────────────────────────────────────────────────────────────────

export function newBusinessApplication(args: {
  adminEmail: string
  businessName: string
  contactEmail: string
}) {
  const { businessName, contactEmail } = args

  const body = `
    ${h1(`New business application`)}
    ${p(`A business just applied to partner with The Vitality Project.`)}
    ${box(`
      <table width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="padding:4px 0;color:#9ca3af;font-size:13px;">Business</td><td align="right" style="padding:4px 0;color:#ffffff;font-size:13px;font-weight:700;">${escapeHtml(businessName)}</td></tr>
        <tr><td style="padding:4px 0;color:#9ca3af;font-size:13px;">Contact</td><td align="right" style="padding:4px 0;color:#e5e7eb;font-size:13px;">${escapeHtml(contactEmail)}</td></tr>
      </table>
    `)}
    ${button('Review application', `${APP_URL}/admin/organizations`)}
  `

  const text = `New business application

Business: ${businessName}
Contact: ${contactEmail}

Review: ${APP_URL}/admin/organizations

— The Vitality Project (Admin)
`

  return {
    subject: `[Admin] New business application — ${businessName}`,
    html: wrap(body, {
      preheader: `${businessName} just applied for a business account.`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Fulfillment Request → supplier (drop-ship workflow)
//
// Sent to vital@vitalityproject.global (or whatever
// FULFILLMENT_EMAIL is set to in env) for every Fulfillment we create.
// Replaces the NetSuite API push until we hit the volume threshold that
// unlocks API access. Pricing on the customer-facing site is unaffected
// — this email carries the DROP-SHIP rate (our cost) for invoicing.
// ──────────────────────────────────────────────────────────────────────────

export function fulfillmentRequest(args: {
  orderNumber: string
  fulfillmentId: string
  facilityName: string
  shipTo: {
    name: string
    line1: string
    line2?: string | null
    city: string
    state: string
    zip: string
    country: string
    phone?: string | null
  }
  customerEmail: string
  items: Array<{
    sku: string | null
    name: string
    quantity: number
    /** Drop-ship rate per unit, in cents. */
    unitCostCents: number | null
  }>
  /** True when the fulfillment contains exactly one peptide line item.
   *  Surfaces in the subject + a banner so the supplier can route to
   *  the single-peptide drop-ship pipeline. */
  isSinglePeptide: boolean
  /** Optional special-handling instructions (cold-chain, signature, etc.) */
  notes?: string
}) {
  const {
    orderNumber,
    fulfillmentId,
    facilityName,
    shipTo,
    customerEmail,
    items,
    isSinglePeptide,
    notes,
  } = args

  const fmt = (cents: number | null) =>
    cents == null ? '—' : `$${(cents / 100).toFixed(2)}`
  const lineTotal = (it: { quantity: number; unitCostCents: number | null }) =>
    it.unitCostCents == null ? null : it.unitCostCents * it.quantity
  const totalCostCents = items.reduce(
    (sum, it) => sum + (lineTotal(it) ?? 0),
    0,
  )
  const anyMissingCost = items.some((it) => it.unitCostCents == null)

  const itemRows = items
    .map(
      (it) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-family:monospace;font-size:12px;color:#d1d5db;">${escapeHtml(it.sku ?? '—')}</td>
          <td style="padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;color:#e5e7eb;">${escapeHtml(it.name)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;color:#e5e7eb;text-align:center;">${it.quantity}</td>
          <td style="padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;color:#e5e7eb;text-align:right;">${fmt(it.unitCostCents)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;color:#e5e7eb;text-align:right;">${fmt(lineTotal(it))}</td>
        </tr>`,
    )
    .join('')

  const singleBanner = isSinglePeptide
    ? `<div style="background-color:rgba(99,112,242,0.12);border:1px solid rgba(99,112,242,0.35);border-radius:10px;padding:12px 14px;margin:0 0 18px 0;font-size:13px;color:#aab4ff;">
         <strong style="color:#c5cdff;">Single-peptide order</strong> — route through the drop-ship rate pipeline.
       </div>`
    : ''

  const noteBlock = notes
    ? box(`<div style="font-size:12px;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;">Special handling</div><div style="font-size:14px;color:#e5e7eb;">${escapeHtml(notes)}</div>`)
    : ''

  const body = `
    ${h1(`New order to fulfill — ${orderNumber}`)}
    ${singleBanner}
    ${p(`Facility: <strong style="color:#ffffff;">${escapeHtml(facilityName)}</strong> · Fulfillment <code style="font-family:monospace;color:#aab4ff;">${escapeHtml(fulfillmentId)}</code>`)}

    ${box(`
      <div style="font-size:12px;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">Ship to</div>
      <div style="font-size:14px;color:#ffffff;font-weight:600;">${escapeHtml(shipTo.name)}</div>
      <div style="font-size:13px;color:#d1d5db;margin-top:4px;">
        ${escapeHtml(shipTo.line1)}${shipTo.line2 ? '<br/>' + escapeHtml(shipTo.line2) : ''}<br/>
        ${escapeHtml(shipTo.city)}, ${escapeHtml(shipTo.state)} ${escapeHtml(shipTo.zip)}<br/>
        ${escapeHtml(shipTo.country)}${shipTo.phone ? '<br/>' + escapeHtml(shipTo.phone) : ''}
      </div>
      <div style="font-size:12px;color:#9ca3af;margin-top:10px;">Customer: ${escapeHtml(customerEmail)}</div>
    `)}

    <div style="margin:0 0 8px 0;font-size:12px;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Items (drop-ship rates)</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#1a1a26;border:1px solid rgba(255,255,255,0.06);border-radius:12px;overflow:hidden;margin:0 0 16px 0;">
      <thead>
        <tr>
          <th style="padding:10px 12px;text-align:left;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">SKU</th>
          <th style="padding:10px 12px;text-align:left;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Item</th>
          <th style="padding:10px 12px;text-align:center;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Qty</th>
          <th style="padding:10px 12px;text-align:right;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Unit cost</th>
          <th style="padding:10px 12px;text-align:right;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Line total</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
      <tfoot>
        <tr>
          <td colspan="4" style="padding:12px;text-align:right;font-size:13px;font-weight:600;color:#9ca3af;">Total drop-ship cost</td>
          <td style="padding:12px;text-align:right;font-size:14px;font-weight:700;color:#ffffff;">${fmt(totalCostCents)}</td>
        </tr>
      </tfoot>
    </table>

    ${anyMissingCost ? `<div style="font-size:12px;color:#f59e0b;margin:0 0 14px 0;">⚠ One or more items are missing a drop-ship rate in our catalog. Please confirm pricing back to us before invoicing.</div>` : ''}

    ${noteBlock}

    ${p(`Reply to this email with tracking info as soon as the package ships and we'll relay it to the customer automatically.`)}
  `

  const itemsText = items
    .map(
      (it) =>
        `  - ${it.sku ?? '—'}  ${it.name}  × ${it.quantity}  @ ${fmt(it.unitCostCents)} ea = ${fmt(lineTotal(it))}`,
    )
    .join('\n')

  const text = `New order to fulfill — ${orderNumber}${isSinglePeptide ? '  [SINGLE PEPTIDE — DROP-SHIP RATE]' : ''}
Facility: ${facilityName}
Fulfillment: ${fulfillmentId}

Ship to:
${shipTo.name}
${shipTo.line1}${shipTo.line2 ? '\n' + shipTo.line2 : ''}
${shipTo.city}, ${shipTo.state} ${shipTo.zip}
${shipTo.country}${shipTo.phone ? '\nPhone: ' + shipTo.phone : ''}
Customer: ${customerEmail}

Items (drop-ship rates):
${itemsText}
TOTAL: ${fmt(totalCostCents)}
${anyMissingCost ? '\n⚠ One or more items are missing a drop-ship rate — please confirm before invoicing.\n' : ''}${notes ? `\nSpecial handling: ${notes}\n` : ''}
Reply with tracking info when shipped.

— The Vitality Project
`

  const subjectPrefix = isSinglePeptide ? '[Single peptide] ' : ''
  return {
    subject: `${subjectPrefix}New order ${orderNumber} → ${facilityName}`,
    html: wrap(body, {
      preheader: `${items.length} item${items.length === 1 ? '' : 's'} for ${shipTo.name} (${shipTo.city}, ${shipTo.state}). Total cost ${fmt(totalCostCents)}.`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Template: Abandoned Cart Recovery
//
// Sent to logged-in customers whose cart sat idle 1+ hours but is still
// less than 7 days old (so we don't surface a stale week-old cart). The
// abandoned-cart job dedupes by checking for a recent OutboundMessage
// with subject prefix "[abandoned-cart]".
// ──────────────────────────────────────────────────────────────────────────

export function abandonedCart(args: {
  name: string
  items: Array<{ name: string; quantity: number; price: number }> // price in cents
  cartUrl: string
  unsubscribeUrl?: string
}) {
  const { name, items, cartUrl, unsubscribeUrl } = args
  const subtotal = items.reduce((sum, it) => sum + it.price * it.quantity, 0)

  const itemRows = items
    .map(
      (it) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:14px;color:#e5e7eb;">${escapeHtml(it.name)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;color:#9ca3af;text-align:center;">${it.quantity}</td>
          <td style="padding:10px 12px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;color:#e5e7eb;text-align:right;">$${(it.price / 100).toFixed(2)}</td>
        </tr>`,
    )
    .join('')

  const inner = `
    ${h1(`You left something behind, ${escapeHtml(name)}`)}
    ${p(`Your cart is waiting. We've held your items, but they won't last forever — popular peptides move fast.`)}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#1a1a26;border:1px solid rgba(255,255,255,0.06);border-radius:12px;overflow:hidden;margin:16px 0;">
      <thead>
        <tr>
          <th style="padding:10px 12px;text-align:left;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Item</th>
          <th style="padding:10px 12px;text-align:center;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Qty</th>
          <th style="padding:10px 12px;text-align:right;font-size:11px;font-weight:600;color:#9ca3af;text-transform:uppercase;letter-spacing:0.05em;">Price</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
      <tfoot>
        <tr>
          <td colspan="2" style="padding:12px;text-align:right;font-size:13px;font-weight:600;color:#9ca3af;">Subtotal</td>
          <td style="padding:12px;text-align:right;font-size:14px;font-weight:700;color:#ffffff;">$${(subtotal / 100).toFixed(2)}</td>
        </tr>
      </tfoot>
    </table>

    ${button('Complete your order', cartUrl)}
    ${p(`Questions? Just reply to this email.`)}
  `

  const text = `Hi ${name},

You left some peptides in your cart at The Vitality Project. We've held them for you, but popular items move fast.

${items.map((i) => `  - ${i.name} × ${i.quantity}  $${(i.price / 100).toFixed(2)}`).join('\n')}

Subtotal: $${(subtotal / 100).toFixed(2)}

Complete your order: ${cartUrl}

— The Vitality Project
${unsubscribeUrl ? `\nUnsubscribe: ${unsubscribeUrl}\n` : ''}`

  return {
    subject: `[abandoned-cart] You left ${items.length} item${items.length === 1 ? '' : 's'} in your cart`,
    html: wrap(inner, {
      preheader: `Your ${items.length} item${items.length === 1 ? '' : 's'} are waiting — $${(subtotal / 100).toFixed(2)}`,
      includeMarketingFooter: true,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Zelle payment flow — three templates:
//   zelleOrderInstructions  → customer, immediately after placing order
//   zelleOrderAdminAlert    → admin, on every new Zelle order
//   zellePaymentConfirmed   → customer, after admin marks Zelle received
// Order is created in PENDING / UNPAID state; nothing ships until admin
// clicks "Mark Paid" in /admin/orders.
// ──────────────────────────────────────────────────────────────────────────

export function zelleOrderInstructions(args: {
  orderNumber: string
  customerName: string
  items: OrderItemLine[]
  subtotal: number
  total: number
  shippingAddress: ShippingAddressShape
  zelleEmail: string
  zelleDisplayName?: string
  zellePhone?: string
  /** Store credit spent on this order (cents). 0/absent renders nothing. */
  storeCreditUsed?: number
}) {
  const {
    orderNumber,
    customerName,
    items,
    subtotal,
    total,
    shippingAddress,
    zelleEmail,
    zelleDisplayName,
    zellePhone,
  } = args
  const creditUsed = Math.max(0, args.storeCreditUsed ?? 0)
  const creditRowHtml = creditUsed
    ? `
      <tr>
        <td style="padding:8px 0;color:#6ee7b7;font-size:14px;">Store credit applied</td>
        <td align="right" style="padding:8px 0;color:#6ee7b7;font-size:14px;">−${formatMoney(creditUsed)}</td>
      </tr>`
    : ''
  const creditRowText = creditUsed ? `Store credit applied: −${formatMoney(creditUsed)}
` : ''

  const itemsHtml = items
    .map((it) => {
      const lineTotal = it.total ?? it.price * it.quantity
      return `<tr>
        <td style="padding:8px 0;color:#e5e7eb;font-size:14px;">
          ${escapeHtml(it.name)} <span style="color:#6b7280;">× ${it.quantity}</span>
        </td>
        <td align="right" style="padding:8px 0;color:#ffffff;font-size:14px;">${formatMoney(lineTotal)}</td>
      </tr>`
    })
    .join('')

  const addressHtml = [
    escapeHtml(shippingAddress.name),
    escapeHtml(shippingAddress.line1),
    shippingAddress.line2 ? escapeHtml(shippingAddress.line2) : null,
    `${escapeHtml(shippingAddress.city)}, ${escapeHtml(shippingAddress.state)} ${escapeHtml(shippingAddress.zip)}`,
    shippingAddress.country ? escapeHtml(shippingAddress.country) : 'US',
  ]
    .filter(Boolean)
    .join('<br/>')

  const body = `
    ${h1(`Order received, ${escapeHtml(customerName)}`)}
    ${p(`We've reserved your items. The next step is yours: send payment via Zelle and we'll ship as soon as the funds arrive (usually same day).`)}

    <div style="background:linear-gradient(180deg,rgba(98,112,242,0.16),rgba(98,112,242,0.06));border:1px solid rgba(98,112,242,0.45);border-radius:14px;padding:20px;margin:14px 0 18px;">
      ${
        zelleDisplayName
          ? `<div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:6px;">Recipient name</div>
             <div style="font-size:16px;font-weight:600;color:#ffffff;margin-bottom:14px;">${escapeHtml(zelleDisplayName)}</div>`
          : ''
      }
      <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:10px;">Send Zelle to</div>
      <div style="font-size:20px;font-weight:700;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;">${escapeHtml(zelleEmail)}</div>
      ${
        zellePhone
          ? `<div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin:14px 0 6px;">Or by phone</div>
             <div style="font-size:18px;font-weight:700;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(zellePhone)}</div>`
          : ''
      }
      <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin:18px 0 8px;">Memo / note (REQUIRED)</div>
      <div style="font-size:18px;font-weight:700;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">#${escapeHtml(orderNumber)}</div>
      <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin:18px 0 8px;">Amount</div>
      <div style="font-size:24px;font-weight:700;color:#ffffff;">${formatMoney(total)}</div>
    </div>

    ${p(`<strong style="color:#ffffff;">Important:</strong> include the order number <strong style="color:#ffffff;">#${escapeHtml(orderNumber)}</strong> in the Zelle memo so we can match your payment to this order. Without it, fulfillment is delayed.`)}

    ${box(`
      <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Order</div>
      <div style="font-size:18px;font-weight:700;color:#ffffff;">#${escapeHtml(orderNumber)}</div>
    `)}

    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;">
      ${itemsHtml}
      <tr><td colspan="2" style="padding:10px 0 0 0;"><div style="height:1px;background:rgba(255,255,255,0.08);"></div></td></tr>
      <tr>
        <td style="padding:8px 0;color:#9ca3af;font-size:14px;">Subtotal</td>
        <td align="right" style="padding:8px 0;color:#e5e7eb;font-size:14px;">${formatMoney(subtotal)}</td>
      </tr>${creditRowHtml}
      <tr>
        <td style="padding:8px 0;color:#ffffff;font-size:15px;font-weight:700;">Total to send</td>
        <td align="right" style="padding:8px 0;color:#ffffff;font-size:15px;font-weight:700;">${formatMoney(total)}</td>
      </tr>
    </table>

    ${divider()}
    <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:8px;">Shipping to</div>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#d1d5db;">${addressHtml}</p>
    ${button('View order', `${APP_URL}/account/orders`)}

    ${p(`Questions? Reply to this email — a real human reads it.`)}

    ${divider()}
    <div style="background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.25);border-radius:10px;padding:14px 16px;margin:8px 0 0;">
      <p style="margin:0 0 6px 0;font-size:13px;font-weight:700;color:#ffffff;">All sales are final — no refunds</p>
      <p style="margin:0;font-size:12px;line-height:1.5;color:#9ca3af;">We do not issue refunds under any circumstances, including shipping delays. The only remedy we offer is a replacement product when the original arrives with damaged packaging — contact us within 7 days of delivery with photos.</p>
    </div>
  `

  const text = `Order received, ${customerName}

We've reserved your items. Send payment via Zelle to complete your order:

  Send Zelle to:  ${zelleEmail}
  Memo / note:    #${orderNumber}    (REQUIRED — without this we can't match your payment)
  Amount:         ${formatMoney(total)}

Order #${orderNumber}

${items.map((it) => `  ${it.name} x${it.quantity} — ${formatMoney(it.total ?? it.price * it.quantity)}`).join('\n')}

Subtotal: ${formatMoney(subtotal)}
${creditRowText}Total to send: ${formatMoney(total)}

Shipping to:
${shippingAddress.name}
${shippingAddress.line1}
${shippingAddress.line2 ? shippingAddress.line2 + '\n' : ''}${shippingAddress.city}, ${shippingAddress.state} ${shippingAddress.zip}
${shippingAddress.country || 'US'}

We ship as soon as Zelle funds arrive — usually same day. Reply with any questions.

— The Vitality Project
`

  return {
    subject: `Send Zelle to complete order #${orderNumber} — ${formatMoney(total)}`,
    html: wrap(body, {
      preheader: `Send ${formatMoney(total)} via Zelle to ${zelleEmail} — memo #${orderNumber}`,
    }),
    text,
  }
}

export function zelleOrderAdminAlert(args: {
  orderNumber: string
  orderId: string
  customerName: string
  customerEmail: string
  total: number
  itemCount: number
  items?: OrderItemLine[]
  shippingAddress?: ShippingAddressShape | null
}) {
  const {
    orderNumber,
    orderId,
    customerName,
    customerEmail,
    total,
    itemCount,
    items,
    shippingAddress,
  } = args

  const itemsBlock = items?.length
    ? box(`
        <p style="margin:0 0 8px;color:#9ca3af;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;">Items</p>
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          ${items
            .map(
              (it) => `<tr>
              <td style="padding:4px 0;color:#e5e7eb;font-size:13px;">
                ${escapeHtml(it.name)} <span style="color:#6b7280;">× ${it.quantity}</span>
              </td>
              <td align="right" style="padding:4px 0;color:#ffffff;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${formatMoney(it.total ?? it.price * it.quantity)}</td>
            </tr>`,
            )
            .join('')}
        </table>
      `)
    : ''

  const addressBlock = shippingAddress
    ? box(`
        <p style="margin:0 0 8px;color:#9ca3af;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;">Ship to (manual fulfillment)</p>
        <p style="margin:0;color:#e5e7eb;font-size:13px;line-height:1.5;">
          ${escapeHtml(shippingAddress.name)}<br/>
          ${escapeHtml(shippingAddress.line1)}<br/>
          ${shippingAddress.line2 ? escapeHtml(shippingAddress.line2) + '<br/>' : ''}
          ${escapeHtml(shippingAddress.city)}, ${escapeHtml(shippingAddress.state)} ${escapeHtml(shippingAddress.zip)}<br/>
          ${escapeHtml(shippingAddress.country ?? 'US')}
        </p>
      `)
    : ''

  const body = `
    ${h1(`New Zelle order — payment pending`)}
    ${p(`A customer placed a Zelle order. They've been emailed instructions to send payment. When the Zelle hits, click "Mark Paid" to release fulfillment.`)}

    ${box(`
      <table width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td style="padding:6px 0;color:#9ca3af;font-size:13px;">Order</td>
          <td align="right" style="padding:6px 0;color:#ffffff;font-size:14px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">#${escapeHtml(orderNumber)}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#9ca3af;font-size:13px;">Customer</td>
          <td align="right" style="padding:6px 0;color:#e5e7eb;font-size:14px;">${escapeHtml(customerName)}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#9ca3af;font-size:13px;">Email</td>
          <td align="right" style="padding:6px 0;color:#e5e7eb;font-size:14px;">${escapeHtml(customerEmail)}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#9ca3af;font-size:13px;">Items</td>
          <td align="right" style="padding:6px 0;color:#e5e7eb;font-size:14px;">${itemCount}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#ffffff;font-size:14px;font-weight:700;">Amount expected</td>
          <td align="right" style="padding:6px 0;color:#ffffff;font-size:16px;font-weight:700;">${formatMoney(total)}</td>
        </tr>
      </table>
    `)}

    ${itemsBlock}
    ${addressBlock}

    ${button('Open order in admin', `${APP_URL}/admin/orders/${orderId}`)}

    ${p(`Customer was instructed to send Zelle with memo <strong style="color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">#${escapeHtml(orderNumber)}</strong> so you can match the deposit to the order.`)}
  `

  const text = `New Zelle order — payment pending

Order #${orderNumber}
Customer: ${customerName} <${customerEmail}>
Items: ${itemCount}
Amount expected: ${formatMoney(total)}

Customer was emailed Zelle instructions with memo #${orderNumber}.

When the Zelle arrives, mark paid: ${APP_URL}/admin/orders/${orderId}
`

  return {
    subject: `[Zelle pending] Order #${orderNumber} — ${formatMoney(total)}`,
    html: wrap(body, {
      preheader: `${customerName} placed a ${formatMoney(total)} Zelle order — awaiting deposit`,
    }),
    text,
  }
}

export function zellePaymentConfirmed(args: {
  orderNumber: string
  customerName: string
  total: number
  /** Wholesale orders are invoiced (Zelle or pay link, plus shipping/tax). */
  wholesale?: boolean
}) {
  const { orderNumber, customerName, total } = args
  if (args.wholesale) return wholesalePaymentConfirmed({ orderNumber, customerName })

  const body = `
    ${h1(`Payment received — fulfilling now`)}
    ${p(`Hey ${escapeHtml(customerName)}, we received your Zelle payment of <strong style="color:#ffffff;">${formatMoney(total)}</strong> for order <strong style="color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">#${escapeHtml(orderNumber)}</strong>. Your order is moving into fulfillment now.`)}
    ${p(`We'll email tracking info as soon as it ships.`)}
    ${box(`
      <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Order</div>
      <div style="font-size:18px;font-weight:700;color:#ffffff;">#${escapeHtml(orderNumber)}</div>
      <div style="font-size:13px;color:#9ca3af;margin-top:10px;">Status: <span style="color:#34d399;font-weight:700;">Paid · Processing</span></div>
    `)}
    ${button('View order', `${APP_URL}/account/orders`)}
    ${p(`Reply with any questions.`)}
  `

  const text = `Payment received — fulfilling now

Hey ${customerName},

We received your Zelle payment of ${formatMoney(total)} for order #${orderNumber}. Your order is moving into fulfillment.

We'll email tracking info as soon as it ships.

View order: ${APP_URL}/account/orders

— The Vitality Project
`

  return {
    subject: `Payment received — order #${orderNumber} is being fulfilled`,
    html: wrap(body, {
      preheader: `We got your Zelle for ${formatMoney(total)} — order #${orderNumber} is moving`,
    }),
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────
// Customer Zelle payment reminder — pinged for orders that have been
// PENDING+UNPAID for 3+ days. Polite, single send per order.
// Returns RAW HTML (not wrapped in subject/text shell) for direct
// `sendEmail({ html })` use from the cron route.
// ──────────────────────────────────────────────────────────────────────
export function paymentReminder(args: {
  name: string | null
  orderNumber: string
  amountCents: number
  ageDays: number
  zelle: ZelleIdentity
}): string {
  const { name, orderNumber, amountCents, ageDays, zelle } = args
  const greeting = name ? `Hi ${name.split(" ")[0]}` : "Hi"
  const amount = `$${(amountCents / 100).toFixed(2)}`

  const body = `
    <h1 style="font:600 20px/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;margin:0 0 12px;">A quick reminder about your order</h1>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">${greeting},</p>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">
      Just a friendly heads-up — your order
      <strong>#${orderNumber}</strong> placed ${ageDays} day${ageDays === 1 ? "" : "s"} ago is still
      waiting on Zelle payment of <strong>${amount}</strong>. Once funds arrive
      we ship the same day, so getting it sent now is the fastest path.
    </p>
    <div style="background:#f1f5f9;border-radius:10px;padding:16px;margin:0 0 14px;">
      <p style="font:12px/1.4 -apple-system,sans-serif;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 6px;">Zelle to</p>
      ${zelle.displayName ? `<p style="font:13px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 2px;">${escapeHtml(zelle.displayName)}</p>` : ""}
      <p style="font:600 15px/1.4 -apple-system,sans-serif;color:#0f172a;margin:0 0 4px;">${escapeHtml(zelle.primary)}</p>
      ${zelle.altHandle ? `<p style="font:14px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 8px;">or ${escapeHtml(zelle.altHandle)}</p>` : ""}
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;">
        <strong>Memo / note:</strong> ${orderNumber}
      </p>
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;">
        <strong>Amount:</strong> ${amount}
      </p>
    </div>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#64748b;margin:0 0 8px;">
      Already sent it? Ignore this email — we'll catch up to the deposit
      and get your order moving. Replies come straight to our team if
      anything's off.
    </p>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#94a3b8;margin:18px 0 0;">— The Vitality Project</p>
  `
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;"><div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 32px;border-radius:14px;border:1px solid #e2e8f0;">${body}</div></body></html>`
}

// ──────────────────────────────────────────────────────────────────────
// Membership invoice — sent when a user signs up for CLUB / PLUS /
// PREMIUM. Tells them how to Zelle the first month so we activate.
// ──────────────────────────────────────────────────────────────────────
export function membershipInvoice(args: {
  name: string | null
  planLabel: string
  amountCents: number
  invoiceNumber: string
  zelle: ZelleIdentity
  /** Live tier names (getTierLabels()); the built-in names when omitted. */
  tierNames?: TierLabels
}): string {
  const { name, planLabel, amountCents, invoiceNumber, zelle } = args
  const names = args.tierNames ?? DEFAULT_TIER_LABELS
  const upper = `${escapeHtml(tierShortName('PLUS', names.PLUS))} + ${escapeHtml(tierShortName('PREMIUM', names.PREMIUM))}`
  const greeting = name ? `Hi ${name.split(" ")[0]}` : "Hi"
  const amount = `$${(amountCents / 100).toFixed(2)}`

  const body = `
    <h1 style="font:600 20px/1.3 -apple-system,sans-serif;color:#0f172a;margin:0 0 12px;">Welcome to ${planLabel}</h1>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">${greeting},</p>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">
      Thanks for joining The Vitality Project. To activate your <strong>${planLabel}</strong>
      membership, send <strong>${amount}</strong> via Zelle. Membership turns on the
      moment funds arrive — usually same day.
    </p>
    <div style="background:#f1f5f9;border-radius:10px;padding:16px;margin:0 0 14px;">
      <p style="font:12px/1.4 -apple-system,sans-serif;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 6px;">Zelle to</p>
      ${zelle.displayName ? `<p style="font:13px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 2px;">${escapeHtml(zelle.displayName)}</p>` : ""}
      <p style="font:600 15px/1.4 -apple-system,sans-serif;color:#0f172a;margin:0 0 4px;">${escapeHtml(zelle.primary)}</p>
      ${zelle.altHandle ? `<p style="font:14px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 8px;">or ${escapeHtml(zelle.altHandle)}</p>` : ""}
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Memo / note:</strong> ${invoiceNumber}</p>
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Amount:</strong> ${amount}</p>
    </div>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#64748b;margin:0 0 8px;">
      Once your membership is active you'll get the discount on every order,
      free bac water + syringes (${upper}), and 1–3 free peptides per
      cycle (${upper}). Cancel anytime by replying to this email.
    </p>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#94a3b8;margin:18px 0 0;">— The Vitality Project</p>
  `
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;"><div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 32px;border-radius:14px;border:1px solid #e2e8f0;">${body}</div></body></html>`
}

// ─── Membership signup reminder ──────────────────────────────────────────────
// Sent to a user who signed up for a membership but hasn't sent the Zelle
// payment yet. Hits 48h, 5d, then 10d after signup.
export function membershipSignupReminder(args: {
  name: string | null
  planLabel: string
  amountCents: number
  invoiceNumber: string
  signedUpAt: Date
  daysWaiting: number
  zelle: ZelleIdentity
}) {
  const { name, planLabel, amountCents, invoiceNumber, signedUpAt, daysWaiting, zelle } = args
  const greeting = name ? `Hi ${name.split(' ')[0]}` : 'Hi'
  const amount = `$${(amountCents / 100).toFixed(2)}`
  const signedUpStr = signedUpAt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  const subject = `Reminder: activate your ${planLabel} membership (${amount} via Zelle)`
  const text = `${greeting},

Just a nudge — your ${planLabel} membership signup from ${signedUpStr} is still waiting on payment. Send ${amount} via Zelle to ${zelle.primary}${zelle.altHandle ? ` (or ${zelle.altHandle})` : ''} with memo ${invoiceNumber} and we'll activate the moment funds clear.

It's been ${daysWaiting} day${daysWaiting === 1 ? '' : 's'} since you signed up. If you no longer want the membership, just ignore this — we'll auto-close pending signups after 14 days.

— The Vitality Project`

  const body = `
    <h1 style="font:600 20px/1.3 -apple-system,sans-serif;color:#0f172a;margin:0 0 12px;">Activate your ${escapeHtml(planLabel)} membership</h1>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">${escapeHtml(greeting)},</p>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">
      Quick nudge — your <strong>${escapeHtml(planLabel)}</strong> signup from <strong>${escapeHtml(signedUpStr)}</strong>
      is still waiting on payment. Send <strong>${amount}</strong> via Zelle and we'll activate it the moment funds clear.
    </p>
    <div style="background:#f1f5f9;border-radius:10px;padding:16px;margin:0 0 14px;">
      <p style="font:12px/1.4 -apple-system,sans-serif;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 6px;">Zelle to</p>
      ${zelle.displayName ? `<p style="font:13px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 2px;">${escapeHtml(zelle.displayName)}</p>` : ''}
      <p style="font:600 15px/1.4 -apple-system,sans-serif;color:#0f172a;margin:0 0 4px;">${escapeHtml(zelle.primary)}</p>
      ${zelle.altHandle ? `<p style="font:14px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 8px;">or ${escapeHtml(zelle.altHandle)}</p>` : ''}
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Memo / note:</strong> ${escapeHtml(invoiceNumber)}</p>
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Amount:</strong> ${amount}</p>
    </div>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#64748b;margin:0 0 8px;">
      It's been <strong>${daysWaiting} day${daysWaiting === 1 ? '' : 's'}</strong> since you signed up. If you no longer want the membership, just ignore this — pending signups auto-close after 14 days.
    </p>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#94a3b8;margin:18px 0 0;">— The Vitality Project</p>
  `
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;"><div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 32px;border-radius:14px;border:1px solid #e2e8f0;">${body}</div></body></html>`
  return { subject, html, text }
}

// ─── Affiliate apply: confirmation to applicant ──────────────────────────────
export function affiliateApplicationReceived(args: { name: string; code: string }) {
  const { name, code } = args
  const subject = 'Your Vitality Project affiliate application'
  const text = `Hi ${name},

Thanks for applying to the Vitality Project affiliate program. Your application is in our queue and we'll review it within 1-2 business days.

Your assigned referral code (placeholder until approval): ${code}

Once approved you'll get a confirmation email with your active referral link, dashboard access at /account/affiliate, and a starter pack of share assets.

- The Vitality Project`
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 32px;border-radius:14px;border:1px solid #e2e8f0;">
      <h2 style="font:600 20px -apple-system,sans-serif;color:#0f172a;margin:0 0 12px;">Application received</h2>
      <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">Hi ${name},</p>
      <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">
        Thanks for applying to the Vitality Project affiliate program. Your application is in our queue and we'll review it within <strong>1-2 business days</strong>.
      </p>
      <div style="background:#f1f5f9;border-radius:10px;padding:14px 16px;margin:16px 0;">
        <p style="font:11px/1 -apple-system,sans-serif;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;margin:0 0 6px;">Your referral code</p>
        <code style="font:600 18px ui-monospace,monospace;color:#6270f2;">${code}</code>
      </div>
      <p style="font:13px/1.6 -apple-system,sans-serif;color:#64748b;margin:0;">
        Once approved we'll send a confirmation email with your active referral link, dashboard access, and share assets.
      </p>
      <p style="font:13px/1.6 -apple-system,sans-serif;color:#94a3b8;margin:18px 0 0;">- The Vitality Project</p>
    </div>
  </body></html>`
  return { subject, html, text }
}

// ─── Affiliate apply: alert to admin ─────────────────────────────────────────
export function newAffiliateApplicationAlert(args: {
  adminEmail: string
  applicantName: string
  applicantEmail: string
  code: string
  paypalEmail: string | null
}) {
  const { applicantName, applicantEmail, code, paypalEmail } = args
  const subject = `New affiliate application: ${applicantName}`
  const text = `New affiliate application:

Name:    ${applicantName}
Email:   ${applicantEmail}
Code:    ${code}
PayPal:  ${paypalEmail ?? '(not provided)'}

Approve or suspend at: ${process.env.NEXT_PUBLIC_APP_URL ?? ''}/admin/affiliates`
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 32px;border-radius:14px;border:1px solid #e2e8f0;">
      <h2 style="font:600 18px -apple-system,sans-serif;color:#0f172a;margin:0 0 12px;">New affiliate application</h2>
      <table style="width:100%;font:14px -apple-system,sans-serif;color:#334155;">
        <tr><td style="padding:6px 0;color:#64748b;width:96px;">Name</td><td><strong>${applicantName}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Email</td><td><a href="mailto:${applicantEmail}" style="color:#6270f2;text-decoration:none;">${applicantEmail}</a></td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Code</td><td><code style="font:600 14px ui-monospace,monospace;color:#6270f2;">${code}</code></td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">PayPal</td><td>${paypalEmail ?? '<span style="color:#94a3b8;">(not provided)</span>'}</td></tr>
      </table>
      <p style="font:13px/1.6 -apple-system,sans-serif;color:#64748b;margin:18px 0 0;">
        <a href="${process.env.NEXT_PUBLIC_APP_URL ?? ''}/admin/affiliates" style="color:#6270f2;text-decoration:none;font-weight:600;">Review in admin -></a>
      </p>
    </div>
  </body></html>`
  return { subject, html, text }
}

// ─── Membership renewal overdue ──────────────────────────────────────────────
// Sent while a paid membership is past its renewal date but still inside the
// grace window, so benefits are intact and the tone stays a nudge. Escalates on
// the days in REMINDER_DAYS_OVERDUE (membershipLapse.ts).
export function membershipRenewalOverdue(args: {
  name: string | null
  planLabel: string
  amountCents: number
  invoiceNumber: string
  daysOverdue: number
  daysLeftInGrace: number
  zelle: ZelleIdentity
  /** Card members (lib/membership-card.ts): the card that was declined, e.g. "Visa ending 4242". */
  cardLabel?: string | null
}) {
  const { name, planLabel, amountCents, invoiceNumber, daysOverdue, daysLeftInGrace, zelle, cardLabel } = args
  const cardText = cardLabel
    ? `\n\nThe charge to your ${cardLabel} did not go through. Update your card at ${process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'}/account/membership and we will charge it straight away, or pay by Zelle below.`
    : ''
  const cardHtml = cardLabel
    ? `<p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">The charge to your ${escapeHtml(cardLabel)} did not go through. <a href="${escapeHtml(process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global')}/account/membership" style="color:#4f46e5;">Update your card</a> and we will charge it straight away, or pay by Zelle below.</p>`
    : ''
  const greeting = name ? `Hi ${name.split(' ')[0]}` : 'Hi'
  const amount = `$${(amountCents / 100).toFixed(2)}`
  const dayWord = daysLeftInGrace === 1 ? 'day' : 'days'
  const subject = `Your ${planLabel} renewal is overdue (${amount} via Zelle)`

  const text = `${greeting},

Your ${planLabel} renewal is ${daysOverdue} ${daysOverdue === 1 ? 'day' : 'days'} past due. Your benefits are still on — the discount, free shipping and this cycle's peptide credits all keep working for another ${daysLeftInGrace} ${dayWord}.${cardText}

To keep them, send ${amount} via Zelle to ${zelle.primary}${zelle.altHandle ? ` (or ${zelle.altHandle})` : ''} with memo ${invoiceNumber}.

If the payment is already on its way, ignore this — it can take a day or two to land and we will pick it up.

— The Vitality Project`

  const body = `
    <h1 style="font:600 20px/1.3 -apple-system,sans-serif;color:#0f172a;margin:0 0 12px;">Your ${escapeHtml(planLabel)} renewal is overdue</h1>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">${escapeHtml(greeting)},</p>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">
      Your <strong>${escapeHtml(planLabel)}</strong> renewal is <strong>${daysOverdue} ${daysOverdue === 1 ? 'day' : 'days'}</strong> past due.
      Nothing has changed yet — your discount, free shipping and this cycle's peptide credits
      all keep working for another <strong>${daysLeftInGrace} ${dayWord}</strong>.
    </p>
    ${cardHtml}
    <div style="background:#f1f5f9;border-radius:10px;padding:16px;margin:0 0 14px;">
      <p style="font:12px/1.4 -apple-system,sans-serif;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 6px;">Zelle to</p>
      ${zelle.displayName ? `<p style="font:13px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 2px;">${escapeHtml(zelle.displayName)}</p>` : ''}
      <p style="font:600 15px/1.4 -apple-system,sans-serif;color:#0f172a;margin:0 0 4px;">${escapeHtml(zelle.primary)}</p>
      ${zelle.altHandle ? `<p style="font:14px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 8px;">or ${escapeHtml(zelle.altHandle)}</p>` : ''}
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Memo / note:</strong> ${escapeHtml(invoiceNumber)}</p>
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Amount:</strong> ${amount}</p>
    </div>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#64748b;margin:0 0 8px;">
      Already sent it? Ignore this — Zelle can take a day or two to land and we will pick it up.
    </p>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#94a3b8;margin:18px 0 0;">— The Vitality Project</p>
  `
  return {
    subject,
    html: `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;"><div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 32px;border-radius:14px;border:1px solid #e2e8f0;">${body}</div></body></html>`,
    text,
  }
}

// ─── Membership benefits paused ──────────────────────────────────────────────
// Sent once, when the grace window closes and status flips to PAST_DUE. This is
// a pause, not a cancellation: the tier and history stay, and mark-paid puts
// everything back with a fresh cycle.
export function membershipSuspended(args: {
  name: string | null
  planLabel: string
  amountCents: number
  invoiceNumber: string
  daysOverdue: number
  zelle: ZelleIdentity
}) {
  const { name, planLabel, amountCents, invoiceNumber, daysOverdue, zelle } = args
  const greeting = name ? `Hi ${name.split(' ')[0]}` : 'Hi'
  const amount = `$${(amountCents / 100).toFixed(2)}`
  const subject = `Your ${planLabel} benefits are paused`

  const text = `${greeting},

Your ${planLabel} renewal has been unpaid for ${daysOverdue} days, so your member benefits are paused for now.

Your membership has not been cancelled and nothing has been lost — your tier and history are exactly where you left them. Send ${amount} via Zelle to ${zelle.primary}${zelle.altHandle ? ` (or ${zelle.altHandle})` : ''} with memo ${invoiceNumber} and everything switches back on with a fresh cycle of credits.

— The Vitality Project`

  const body = `
    <h1 style="font:600 20px/1.3 -apple-system,sans-serif;color:#0f172a;margin:0 0 12px;">Your ${escapeHtml(planLabel)} benefits are paused</h1>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">${escapeHtml(greeting)},</p>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">
      Your renewal has been unpaid for <strong>${daysOverdue} days</strong>, so your member
      discount, free shipping and peptide credits are paused for now.
    </p>
    <p style="font:14px/1.6 -apple-system,sans-serif;color:#334155;margin:0 0 14px;">
      Your membership has <strong>not</strong> been cancelled — your tier and history are exactly
      where you left them. Send the renewal and everything switches back on with a fresh cycle.
    </p>
    <div style="background:#f1f5f9;border-radius:10px;padding:16px;margin:0 0 14px;">
      <p style="font:12px/1.4 -apple-system,sans-serif;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 6px;">Zelle to</p>
      ${zelle.displayName ? `<p style="font:13px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 2px;">${escapeHtml(zelle.displayName)}</p>` : ''}
      <p style="font:600 15px/1.4 -apple-system,sans-serif;color:#0f172a;margin:0 0 4px;">${escapeHtml(zelle.primary)}</p>
      ${zelle.altHandle ? `<p style="font:14px/1.4 -apple-system,sans-serif;color:#475569;margin:0 0 8px;">or ${escapeHtml(zelle.altHandle)}</p>` : ''}
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Memo / note:</strong> ${escapeHtml(invoiceNumber)}</p>
      <p style="font:13px/1.4 -apple-system,sans-serif;color:#334155;margin:6px 0 0;"><strong>Amount:</strong> ${amount}</p>
    </div>
    <p style="font:13px/1.6 -apple-system,sans-serif;color:#94a3b8;margin:18px 0 0;">— The Vitality Project</p>
  `
  return {
    subject,
    html: `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;"><div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 32px;border-radius:14px;border:1px solid #e2e8f0;">${body}</div></body></html>`,
    text,
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Wholesale (/wholesale, /wholesale/portal, /admin/wholesale)
// Never name a manufacturer or supplier; research-use-only; no dosing.
// ──────────────────────────────────────────────────────────────────────────

export type WholesaleAddressShape = ShippingAddressShape

function wholesaleItemsTable(items: OrderItemLine[], subtotal: number): string {
  const rows = items
    .map(
      (it) => `<tr>
        <td style="padding:8px 0;color:#e5e7eb;font-size:14px;">${escapeHtml(it.name)} <span style="color:#6b7280;">× ${it.quantity} @ ${formatMoney(it.price)}</span></td>
        <td align="right" style="padding:8px 0;color:#ffffff;font-size:14px;">${formatMoney(it.total ?? it.price * it.quantity)}</td>
      </tr>`,
    )
    .join('')
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;">
      ${rows}
      <tr><td colspan="2" style="padding:10px 0 0 0;"><div style="height:1px;background:rgba(255,255,255,0.08);"></div></td></tr>
      <tr>
        <td style="padding:8px 0;color:#ffffff;font-size:15px;font-weight:700;">Products total</td>
        <td align="right" style="padding:8px 0;color:#ffffff;font-size:15px;font-weight:700;">${formatMoney(subtotal)}</td>
      </tr>
      <tr><td colspan="2" style="padding:0;color:#9ca3af;font-size:12px;">Shipping and any tax are added to your invoice.</td></tr>
    </table>`
}

function wholesaleItemsText(items: OrderItemLine[], subtotal: number): string {
  return `${items
    .map((it) => `  ${it.name} x${it.quantity} @ ${formatMoney(it.price)} — ${formatMoney(it.total ?? it.price * it.quantity)}`)
    .join('\n')}

Products total: ${formatMoney(subtotal)}
Shipping and any tax are added to your invoice.`
}

function addressLines(a: WholesaleAddressShape): string[] {
  return [a.name, a.line1, a.line2 || null, `${a.city}, ${a.state} ${a.zip}`, a.country || 'US'].filter(
    (x): x is string => !!x,
  )
}

function detailRows(rows: Array<[string, string | null | undefined]>): string {
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0">${rows
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#9ca3af;font-size:13px;vertical-align:top;white-space:nowrap;">${escapeHtml(k)}</td><td align="right" style="padding:4px 0;color:#e5e7eb;font-size:13px;">${escapeHtml(String(v))}</td></tr>`,
    )
    .join('')}</table>`
}

/** To the store admin: a business asked about wholesale. */
export function wholesaleInquiryAdminAlert(args: {
  accountId: string
  businessName: string
  contactName: string
  email: string
  phone?: string | null
  website?: string | null
  businessType?: string | null
  shippingState?: string | null
  expectedVolume?: string | null
  message?: string | null
  reapplied?: boolean
}) {
  const link = `${APP_URL}/admin/wholesale/${args.accountId}`
  const rows: Array<[string, string | null | undefined]> = [
    ['Business', args.businessName],
    ['Contact', args.contactName],
    ['Email', args.email],
    ['Phone', args.phone],
    ['Website', args.website],
    ['Type', args.businessType],
    ['State', args.shippingState],
    ['Expected volume', args.expectedVolume],
  ]
  const body = `
    ${h1(args.reapplied ? 'Wholesale inquiry updated' : 'New wholesale inquiry')}
    ${p(`${escapeHtml(args.businessName)} ${args.reapplied ? 'sent an updated wholesale inquiry' : 'asked about buying wholesale'}. Review it and approve or reject it in admin.`)}
    ${box(detailRows(rows))}
    ${args.message ? box(`<div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Message</div><div style="font-size:14px;color:#e5e7eb;white-space:pre-wrap;">${escapeHtml(args.message)}</div>`) : ''}
    ${button('Review inquiry', link)}
  `
  const text = `${args.reapplied ? 'Wholesale inquiry updated' : 'New wholesale inquiry'}

${rows
  .filter(([, v]) => v)
  .map(([k, v]) => `${k}: ${v}`)
  .join('\n')}
${args.message ? `\nMessage:\n${args.message}\n` : ''}
Review: ${link}

— The Vitality Project (Admin)
`
  return {
    subject: `[Wholesale] ${args.reapplied ? 'Updated inquiry' : 'New inquiry'} — ${args.businessName}`,
    html: wrap(body, { preheader: `${args.businessName} asked about wholesale.` }),
    text,
  }
}

/** To the applicant: approved, with a set-password link when they have no password yet. */
export function wholesaleApproved(args: {
  contactName: string
  businessName: string
  setPasswordUrl: string | null
  minOrderCents: number
}) {
  const portalUrl = `${APP_URL}/wholesale/portal`
  const cta = args.setPasswordUrl
    ? `${p('Set a password to open your wholesale portal. The link works for 7 days.')}
    ${button('Set your password', args.setPasswordUrl)}
    ${p(`After that, sign in with this email address at <a href="${portalUrl}" style="color:#8193f8;">${escapeHtml(portalUrl)}</a>.`)}`
    : `${p('Sign in with this email address and your existing password to open your wholesale portal.')}
    ${button('Open the wholesale portal', portalUrl)}`
  const body = `
    ${h1(`Your wholesale account is approved`)}
    ${p(`Hi ${escapeHtml(args.contactName)}, ${escapeHtml(args.businessName)} is approved to order wholesale from The Vitality Project.`)}
    ${cta}
    ${box(`
      <div style="font-size:13px;color:#d1d5db;line-height:1.6;">
        <strong style="color:#ffffff;">How ordering works</strong><br/>
        Minimum order: ${formatMoney(args.minOrderCents)} in products.<br/>
        Pay by Zelle, or ask us to send you a pay link.<br/>
        Shipping and any tax are added to your invoice.
      </div>
    `)}
    ${p('Questions? Reply to this email.')}
  `
  const text = `Your wholesale account is approved

Hi ${args.contactName}, ${args.businessName} is approved to order wholesale from The Vitality Project.

${
  args.setPasswordUrl
    ? `Set your password (link works for 7 days): ${args.setPasswordUrl}
Then sign in with this email address at ${portalUrl}`
    : `Sign in with this email address and your existing password: ${portalUrl}`
}

Minimum order: ${formatMoney(args.minOrderCents)} in products.
Pay by Zelle, or ask us to send you a pay link.
Shipping and any tax are added to your invoice.

— The Vitality Project
`
  return {
    subject: 'Your Vitality Project wholesale account is approved',
    html: wrap(body, { preheader: `${args.businessName} can now order wholesale.` }),
    text,
  }
}

/** To the store admin: a wholesale order was placed. Pay-link orders say so up top. */
export function wholesaleOrderAdminAlert(args: {
  orderId: string
  orderNumber: string
  businessName: string
  contactName: string
  email: string
  phone?: string | null
  paymentMethod: 'zelle' | 'paylink'
  subtotal: number
  items: OrderItemLine[]
  shippingAddress: WholesaleAddressShape
  notes?: string | null
}) {
  const link = `${APP_URL}/admin/orders/${args.orderId}`
  const paylink = args.paymentMethod === 'paylink'
  const banner = paylink
    ? `<div style="background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.55);border-radius:14px;padding:18px 20px;margin:0 0 18px;">
        <div style="font-size:11px;color:#fcd34d;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:8px;">Action needed — send a pay link</div>
        <div style="font-size:24px;font-weight:700;color:#ffffff;margin-bottom:6px;">${formatMoney(args.subtotal)} <span style="font-size:13px;font-weight:400;color:#d1d5db;">+ shipping and any tax</span></div>
        <div style="font-size:14px;color:#e5e7eb;line-height:1.6;">
          ${escapeHtml(args.contactName)} · ${escapeHtml(args.businessName)}<br/>
          <a href="mailto:${escapeHtml(args.email)}" style="color:#8193f8;">${escapeHtml(args.email)}</a>${args.phone ? ` · ${escapeHtml(args.phone)}` : ''}
        </div>
      </div>`
    : `<div style="background:rgba(98,112,242,0.10);border:1px solid rgba(98,112,242,0.45);border-radius:14px;padding:18px 20px;margin:0 0 18px;">
        <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:8px;">Paying by Zelle</div>
        <div style="font-size:14px;color:#e5e7eb;line-height:1.6;">The buyer was shown the Zelle instructions with memo #${escapeHtml(args.orderNumber)}. Add shipping and any tax to their invoice, then mark the order paid when the funds arrive.</div>
      </div>`
  const body = `
    ${h1(`Wholesale order #${escapeHtml(args.orderNumber)}`)}
    ${banner}
    ${box(detailRows([
      ['Business', args.businessName],
      ['Contact', args.contactName],
      ['Email', args.email],
      ['Phone', args.phone],
      ['Payment', paylink ? 'Pay link requested' : 'Zelle'],
    ]))}
    ${wholesaleItemsTable(args.items, args.subtotal)}
    <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:8px;">Ship to</div>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#d1d5db;">${addressLines(args.shippingAddress).map(escapeHtml).join('<br/>')}</p>
    ${args.notes ? box(`<div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:6px;">Buyer notes</div><div style="font-size:14px;color:#e5e7eb;white-space:pre-wrap;">${escapeHtml(args.notes)}</div>`) : ''}
    ${button('Open order in admin', link)}
  `
  const text = `${paylink ? `ACTION NEEDED — SEND A PAY LINK
Amount: ${formatMoney(args.subtotal)} + shipping and any tax
To: ${args.contactName} (${args.businessName}) — ${args.email}${args.phone ? ` — ${args.phone}` : ''}

` : ''}Wholesale order #${args.orderNumber}
Payment: ${paylink ? 'Pay link requested' : 'Zelle'}
Business: ${args.businessName}
Contact: ${args.contactName} — ${args.email}${args.phone ? ` — ${args.phone}` : ''}

${wholesaleItemsText(args.items, args.subtotal)}

Ship to:
${addressLines(args.shippingAddress).join('\n')}
${args.notes ? `\nBuyer notes:\n${args.notes}\n` : ''}
Open: ${link}
`
  return {
    subject: paylink
      ? `[Wholesale] SEND PAY LINK — #${args.orderNumber} — ${formatMoney(args.subtotal)} — ${args.businessName}`
      : `[Wholesale] New Zelle order #${args.orderNumber} — ${formatMoney(args.subtotal)} — ${args.businessName}`,
    html: wrap(body, {
      preheader: paylink
        ? `Send ${args.contactName} a pay link for ${formatMoney(args.subtotal)} + shipping.`
        : `${args.businessName} is paying ${formatMoney(args.subtotal)} by Zelle.`,
    }),
    text,
  }
}

/**
 * Bank transfer (ACH / wire) as an extra way to pay a WHOLESALE invoice —
 * never used on retail mail. Each block appears only when the owner filled in
 * its routing and account numbers in admin → Settings.
 */
function bankTransferHtml(bank: BankDetails | null | undefined, orderNumber: string): string {
  if (!bank || (!bank.ach && !bank.wire)) return ''
  const row = (label: string, value: string) =>
    value
      ? `<tr><td style="padding:3px 12px 3px 0;font-size:12px;color:#9ca3af;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:3px 0;font-size:14px;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;">${escapeHtml(value)}</td></tr>`
      : ''
  const block = (title: string, rows: string) =>
    `<div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin:12px 0 6px;">${title}</div><table role="presentation" cellpadding="0" cellspacing="0" border="0">${rows}</table>`
  const ach = bank.ach
    ? block('ACH transfer', row('Bank', bank.ach.bankName) + row('Account name', bank.ach.accountName) + row('Routing', bank.ach.routing) + row('Account', bank.ach.account))
    : ''
  const wire = bank.wire
    ? block(
        'Wire transfer',
        row('Beneficiary', bank.wire.beneficiary) + row('Bank', bank.wire.bankName) + row('Routing / ABA', bank.wire.routing) + row('Account', bank.wire.account) + row('SWIFT / BIC', bank.wire.swift),
      )
    : ''
  return `<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.10);border-radius:14px;padding:16px 20px;margin:0 0 18px;">
        <div style="font-size:14px;color:#e5e7eb;line-height:1.6;">Prefer a bank transfer? You can also pay your invoice by ${bank.ach && bank.wire ? 'ACH or wire' : bank.ach ? 'ACH' : 'wire'}. Put <strong style="color:#ffffff;">#${escapeHtml(orderNumber)}</strong> in the reference.</div>
        ${ach}${wire}
      </div>`
}

function bankTransferText(bank: BankDetails | null | undefined, orderNumber: string): string {
  if (!bank || (!bank.ach && !bank.wire)) return ''
  const line = (label: string, value: string) => (value ? `\n  ${label}: ${value}` : '')
  const ach = bank.ach
    ? `\nACH transfer:${line('Bank', bank.ach.bankName)}${line('Account name', bank.ach.accountName)}${line('Routing', bank.ach.routing)}${line('Account', bank.ach.account)}`
    : ''
  const wire = bank.wire
    ? `\nWire transfer:${line('Beneficiary', bank.wire.beneficiary)}${line('Bank', bank.wire.bankName)}${line('Routing / ABA', bank.wire.routing)}${line('Account', bank.wire.account)}${line('SWIFT / BIC', bank.wire.swift)}`
    : ''
  return `\n\nPrefer a bank transfer? You can also pay your invoice by bank. Reference: #${orderNumber}${ach}${wire}`
}

/** To the buyer: order summary, plus Zelle instructions or "we'll send a pay link". */
export function wholesaleOrderReceived(args: {
  orderNumber: string
  contactName: string
  businessName: string
  paymentMethod: 'zelle' | 'paylink'
  subtotal: number
  items: OrderItemLine[]
  shippingAddress: WholesaleAddressShape
  zelle?: ZelleIdentity | null
  /** Bank transfer details (lib/site-settings getSiteConfig().bank); blank = not shown. */
  bank?: BankDetails | null
}) {
  const paylink = args.paymentMethod === 'paylink'
  const zelle = args.zelle
  const payHtml = paylink
    ? `<div style="background:rgba(98,112,242,0.10);border:1px solid rgba(98,112,242,0.45);border-radius:14px;padding:18px 20px;margin:14px 0 18px;">
        <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:8px;">Payment</div>
        <div style="font-size:15px;color:#ffffff;line-height:1.6;">You'll receive a pay link by email for this order, with shipping and any tax added. We ship once it's paid.</div>
      </div>`
    : zelle?.primary
      ? `<div style="background:linear-gradient(180deg,rgba(98,112,242,0.16),rgba(98,112,242,0.06));border:1px solid rgba(98,112,242,0.45);border-radius:14px;padding:20px;margin:14px 0 18px;">
        ${zelle.displayName ? `<div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:6px;">Recipient name</div><div style="font-size:16px;font-weight:600;color:#ffffff;margin-bottom:14px;">${escapeHtml(zelle.displayName)}</div>` : ''}
        <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:10px;">Send Zelle to</div>
        <div style="font-size:20px;font-weight:700;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;">${escapeHtml(zelle.primary)}</div>
        ${zelle.altHandle ? `<div style="font-size:13px;color:#d1d5db;margin-top:6px;">or ${escapeHtml(zelle.altHandle)}</div>` : ''}
        <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin:18px 0 8px;">Memo / note (required)</div>
        <div style="font-size:18px;font-weight:700;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">#${escapeHtml(args.orderNumber)}</div>
        <div style="font-size:11px;color:#a5b4fc;letter-spacing:0.14em;text-transform:uppercase;margin:18px 0 8px;">Products total</div>
        <div style="font-size:24px;font-weight:700;color:#ffffff;">${formatMoney(args.subtotal)}</div>
        <div style="font-size:13px;color:#d1d5db;margin-top:8px;">Shipping and any tax are added to your invoice — we'll email you the final amount to send.</div>
      </div>`
      : `<div style="background:rgba(98,112,242,0.10);border:1px solid rgba(98,112,242,0.45);border-radius:14px;padding:18px 20px;margin:14px 0 18px;">
        <div style="font-size:15px;color:#ffffff;line-height:1.6;">We'll email you the Zelle details and your invoice total (with shipping and any tax) shortly.</div>
      </div>`
  const body = `
    ${h1(`Wholesale order received`)}
    ${p(`Hi ${escapeHtml(args.contactName)}, thank you — we have ${escapeHtml(args.businessName)}'s order <strong style="color:#ffffff;">#${escapeHtml(args.orderNumber)}</strong>.`)}
    ${payHtml}
    ${bankTransferHtml(args.bank, args.orderNumber)}
    ${wholesaleItemsTable(args.items, args.subtotal)}
    ${divider()}
    <div style="font-size:12px;color:#9ca3af;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:8px;">Shipping to</div>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#d1d5db;">${addressLines(args.shippingAddress).map(escapeHtml).join('<br/>')}</p>
    ${button('View your wholesale orders', `${APP_URL}/wholesale/portal/orders`)}
    ${p('Questions? Reply to this email.')}
  `
  const payText = paylink
    ? `Payment: you'll receive a pay link by email for this order, with shipping and any tax added. We ship once it's paid.`
    : zelle?.primary
      ? `Pay by Zelle:
  Send Zelle to: ${zelle.primary}${zelle.altHandle ? ` (or ${zelle.altHandle})` : ''}${zelle.displayName ? `\n  Recipient:     ${zelle.displayName}` : ''}
  Memo / note:   #${args.orderNumber}   (required)
  Products total: ${formatMoney(args.subtotal)}
Shipping and any tax are added to your invoice — we'll email you the final amount to send.`
      : `We'll email you the Zelle details and your invoice total (with shipping and any tax) shortly.`
  const text = `Wholesale order received — #${args.orderNumber}

Hi ${args.contactName}, thank you — we have ${args.businessName}'s order #${args.orderNumber}.

${payText}${bankTransferText(args.bank, args.orderNumber)}

${wholesaleItemsText(args.items, args.subtotal)}

Shipping to:
${addressLines(args.shippingAddress).join('\n')}

Your orders: ${APP_URL}/wholesale/portal/orders

— The Vitality Project
`
  return {
    subject: paylink
      ? `Wholesale order #${args.orderNumber} received — your pay link is on its way`
      : `Wholesale order #${args.orderNumber} received — Zelle payment details`,
    html: wrap(body, { preheader: `Order #${args.orderNumber} — ${formatMoney(args.subtotal)} in products.` }),
    text,
  }
}

/** Payment confirmation for a wholesale order (the invoice may include shipping/tax). */
function wholesalePaymentConfirmed(args: { orderNumber: string; customerName: string }) {
  const body = `
    ${h1(`Payment received — fulfilling now`)}
    ${p(`Hi ${escapeHtml(args.customerName)}, we received your payment for wholesale order <strong style="color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">#${escapeHtml(args.orderNumber)}</strong>. It is moving into fulfillment now.`)}
    ${p(`We'll email tracking as soon as it ships.`)}
    ${button('View your wholesale orders', `${APP_URL}/wholesale/portal/orders`)}
  `
  const text = `Payment received — fulfilling now

Hi ${args.customerName}, we received your payment for wholesale order #${args.orderNumber}. It is moving into fulfillment now.

We'll email tracking as soon as it ships.

Your orders: ${APP_URL}/wholesale/portal/orders

— The Vitality Project
`
  return {
    subject: `Payment received — wholesale order #${args.orderNumber} is being fulfilled`,
    html: wrap(body, { preheader: `Wholesale order #${args.orderNumber} is moving.` }),
    text,
  }
}

// ══════════════════════════════════════════════════════════════════════════
// Store notifications (lib/notify) — added 2026-12. Same shell and voice as
// the templates above. Customer-facing copy: research-use-only, no dosing,
// no medical claims, never a supplier or lab name.
// ══════════════════════════════════════════════════════════════════════════

function supportLine(): string {
  const SUPPORT_EMAIL = escapeHtml(brand().contactEmail)
  return p(
    `Questions? Reply to this email or write to <a href="mailto:${SUPPORT_EMAIL}" style="color:#8193f8;">${SUPPORT_EMAIL}</a>.`,
  )
}

function marketingFooterLine(): string {
  return `<p style="margin:18px 0 0 0;font-size:12px;color:#9ca3af;">You can turn these emails off any time in <a href="${APP_URL}/account/notifications" style="color:#8193f8;text-decoration:underline;">your notification settings</a>.</p>`
}

/** Account: password changed (security notice). */
export function passwordChanged(args: { name: string; changedAt: Date; via: 'settings' | 'reset' }) {
  const when = args.changedAt.toUTCString()
  const body = `
    ${h1('Your password was changed')}
    ${p(`Hi ${escapeHtml(args.name)}, the password on your Vitality Project account was changed on <strong style="color:#ffffff;">${escapeHtml(when)}</strong>${args.via === 'reset' ? ' using a reset link' : ' from your account settings'}.`)}
    ${p(`If this was you, there is nothing else to do.`)}
    ${p(`<strong style="color:#ffffff;">If it wasn't you</strong>, reset your password now and reply to this email so we can secure your account.`)}
    ${button('Reset password', `${APP_URL}/auth/reset-password`)}
    ${supportLine()}
  `
  const text = `Your password was changed

Hi ${args.name}, the password on your Vitality Project account was changed on ${when}.

If this was you, there is nothing else to do. If it wasn't, reset your password now (${APP_URL}/auth/reset-password) and reply to this email.

— The Vitality Project
`
  return { subject: 'Your Vitality Project password was changed', html: wrap(body, { preheader: 'A security notice about your account.' }), text }
}

/** Account: sign-in email changed — sent to the OLD address. */
export function emailChanged(args: { name: string; oldEmail: string; newEmail: string }) {
  const body = `
    ${h1('Your sign-in email was changed')}
    ${p(`Hi ${escapeHtml(args.name)}, the sign-in email on your Vitality Project account was changed from <strong style="color:#ffffff;">${escapeHtml(args.oldEmail)}</strong> to <strong style="color:#ffffff;">${escapeHtml(args.newEmail)}</strong>.`)}
    ${p(`Order and account emails now go to the new address.`)}
    ${p(`<strong style="color:#ffffff;">If you didn't make this change</strong>, reply to this email right away and we will lock the account and help you get it back.`)}
    ${supportLine()}
  `
  const text = `Your sign-in email was changed

Hi ${args.name}, the sign-in email on your Vitality Project account was changed from ${args.oldEmail} to ${args.newEmail}.

If you didn't make this change, reply to this email right away.

— The Vitality Project
`
  return { subject: 'Your Vitality Project sign-in email was changed', html: wrap(body, { preheader: 'A security notice about your account.' }), text }
}

/** Order auto-cancelled because the Zelle payment never arrived. */
export function orderExpired(args: { orderNumber: string; customerName: string; days: number; creditReturnedCents: number }) {
  const credit =
    args.creditReturnedCents > 0
      ? p(`The <strong style="color:#ffffff;">${formatMoney(args.creditReturnedCents)}</strong> of store credit you applied has been returned to your account.`)
      : ''
  const body = `
    ${h1(`Order #${escapeHtml(args.orderNumber)} was cancelled`)}
    ${p(`Hi ${escapeHtml(args.customerName)}, we didn't receive payment for order <strong style="color:#ffffff;">#${escapeHtml(args.orderNumber)}</strong> within ${args.days} days, so it has been cancelled and the items released.`)}
    ${credit}
    ${p(`Still want it? Place a new order any time — and if you already sent the payment, reply to this email with the Zelle confirmation and we'll sort it out right away.`)}
    ${button('Shop again', `${APP_URL}/products`)}
    ${supportLine()}
  `
  const text = `Order #${args.orderNumber} was cancelled

Hi ${args.customerName}, we didn't receive payment for order #${args.orderNumber} within ${args.days} days, so it has been cancelled.
${args.creditReturnedCents > 0 ? `\nThe ${formatMoney(args.creditReturnedCents)} of store credit you applied has been returned to your account.\n` : ''}
If you already sent the payment, reply with the Zelle confirmation and we'll sort it out.

— The Vitality Project
`
  return { subject: `Order #${args.orderNumber} was cancelled — payment not received`, html: wrap(body, { preheader: `Order #${args.orderNumber} was cancelled.` }), text }
}

/** Paid order moved to processing (off by default). */
export function orderProcessing(args: { orderNumber: string; customerName: string }) {
  const body = `
    ${h1(`We're preparing your order`)}
    ${p(`Hi ${escapeHtml(args.customerName)}, order <strong style="color:#ffffff;">#${escapeHtml(args.orderNumber)}</strong> is being packed. We'll email tracking as soon as it ships.`)}
    ${button('View order', `${APP_URL}/account/orders`)}
    ${supportLine()}
  `
  const text = `We're preparing your order

Hi ${args.customerName}, order #${args.orderNumber} is being packed. We'll email tracking as soon as it ships.

— The Vitality Project
`
  return { subject: `We’re preparing order #${args.orderNumber}`, html: wrap(body, { preheader: `Order #${args.orderNumber} is being packed.` }), text }
}

/** Order cancelled by the store. */
export function orderCancelled(args: { orderNumber: string; customerName: string; wasPaid: boolean; creditReturnedCents: number }) {
  const money = args.wasPaid
    ? p(`If a payment was made, any refund is handled separately and you'll get a refund confirmation by email.`)
    : ''
  const credit =
    args.creditReturnedCents > 0
      ? p(`The <strong style="color:#ffffff;">${formatMoney(args.creditReturnedCents)}</strong> of store credit applied to this order has been returned to your account.`)
      : ''
  const body = `
    ${h1(`Order #${escapeHtml(args.orderNumber)} has been cancelled`)}
    ${p(`Hi ${escapeHtml(args.customerName)}, order <strong style="color:#ffffff;">#${escapeHtml(args.orderNumber)}</strong> has been cancelled.`)}
    ${credit}
    ${money}
    ${p(`If you didn't expect this, reply to this email and we'll look into it.`)}
    ${button('View your orders', `${APP_URL}/account/orders`)}
  `
  const text = `Order #${args.orderNumber} has been cancelled

Hi ${args.customerName}, order #${args.orderNumber} has been cancelled.
${args.creditReturnedCents > 0 ? `The ${formatMoney(args.creditReturnedCents)} of store credit has been returned to your account.\n` : ''}${args.wasPaid ? 'If a payment was made, any refund is handled separately and confirmed by email.\n' : ''}
If you didn't expect this, reply to this email.

— The Vitality Project
`
  return { subject: `Order #${args.orderNumber} has been cancelled`, html: wrap(body, { preheader: `Order #${args.orderNumber} was cancelled.` }), text }
}

/**
 * Transactional (requested): the shopper asked "email me when it's back" on a
 * sold-out size. Sent once per request, with a link to cancel the request.
 */
export function restockAlert(args: { productName: string; sizeName: string | null; productUrl: string; cancelUrl: string }) {
  const label = args.sizeName ? `${args.productName} (${args.sizeName})` : args.productName
  const body = `
    ${h1(`${escapeHtml(label)} is back in stock`)}
    ${p(`You asked us to email you when ${escapeHtml(label)} was available again. It is now.`)}
    ${button('View product', args.productUrl)}
    ${p(`Stock on research compounds moves quickly — we can't hold items.`)}
    <p style="margin:14px 0 0 0;font-size:12px;color:#6b7280;">This is the only email you'll get for this request. Didn't ask for it? <a href="${args.cancelUrl}" style="color:#8193f8;text-decoration:underline;">Remove this request</a>.</p>
  `
  const text = `${label} is back in stock

You asked us to email you when ${label} was available again. It is now: ${args.productUrl}

This is the only email you'll get for this request. Didn't ask for it? Remove it: ${args.cancelUrl}

— The Vitality Project
`
  return { subject: `${label} is back in stock`, html: wrap(body, { preheader: `You asked to hear when ${label} was back.` }), text }
}

/** Marketing: a wishlisted product is available again. */
export function backInStock(args: { name: string; productName: string; productUrl: string }) {
  const body = `
    ${h1(`${escapeHtml(args.productName)} is back in stock`)}
    ${p(`Hi ${escapeHtml(args.name)}, an item on your wishlist is available again.`)}
    ${button('View product', args.productUrl)}
    ${p(`Stock on research compounds moves quickly — we can't hold items.`)}
    ${marketingFooterLine()}
  `
  const text = `${args.productName} is back in stock

Hi ${args.name}, an item on your wishlist is available again: ${args.productUrl}

Turn these emails off: ${APP_URL}/account/notifications

— The Vitality Project
`
  return { subject: `${args.productName} is back in stock`, html: wrap(body, { preheader: 'An item on your wishlist is available again.', includeMarketingFooter: true }), text }
}

/** Marketing: ask for a review after delivery. */
export function reviewRequest(args: { name: string; orderNumber: string; products: Array<{ name: string; url: string }> }) {
  const list = args.products
    .slice(0, 5)
    .map((pr) => `<li style="margin:0 0 6px 0;"><a href="${pr.url}#reviews" style="color:#8193f8;">${escapeHtml(pr.name)}</a></li>`)
    .join('')
  const body = `
    ${h1('How did your order go?')}
    ${p(`Hi ${escapeHtml(args.name)}, your order <strong style="color:#ffffff;">#${escapeHtml(args.orderNumber)}</strong> should have arrived. A short review of the product quality, packaging and delivery helps other researchers choose.`)}
    <ul style="margin:0 0 14px 18px;padding:0;color:#d1d5db;font-size:15px;line-height:1.6;">${list}</ul>
    ${button('Leave a review', args.products[0]?.url ? `${args.products[0].url}#reviews` : `${APP_URL}/account/orders`)}
    ${p(`Something not right? Reply to this email and we'll make it right.`)}
    ${marketingFooterLine()}
  `
  const text = `How did your order go?

Hi ${args.name}, your order #${args.orderNumber} should have arrived. A short review helps other researchers choose:
${args.products.slice(0, 5).map((pr) => `  ${pr.name}: ${pr.url}#reviews`).join('\n')}

Turn these emails off: ${APP_URL}/account/notifications

— The Vitality Project
`
  return { subject: `How did order #${args.orderNumber} go?`, html: wrap(body, { preheader: 'A quick review helps other researchers.', includeMarketingFooter: true }), text }
}

/** Membership: an active member's plan switched after paying the new invoice. */
export function membershipTierChanged(args: { name: string; fromPlan: string; toPlan: string; peptideCredits: number }) {
  const credits =
    args.peptideCredits > 0
      ? p(`This cycle includes <strong style="color:#ffffff;">${args.peptideCredits} free peptide credit${args.peptideCredits === 1 ? '' : 's'}</strong>.`)
      : ''
  const body = `
    ${h1(`You're now on ${escapeHtml(args.toPlan)}`)}
    ${p(`Hi ${escapeHtml(args.name)}, your payment came through and your membership has moved from ${escapeHtml(args.fromPlan)} to <strong style="color:#ffffff;">${escapeHtml(args.toPlan)}</strong>. The new benefits apply from today.`)}
    ${credits}
    ${button('View membership', `${APP_URL}/account/membership`)}
    ${supportLine()}
  `
  const text = `You're now on ${args.toPlan}

Hi ${args.name}, your membership has moved from ${args.fromPlan} to ${args.toPlan}. The new benefits apply from today.
${args.peptideCredits > 0 ? `This cycle includes ${args.peptideCredits} free peptide credit${args.peptideCredits === 1 ? '' : 's'}.\n` : ''}
${APP_URL}/account/membership

— The Vitality Project
`
  return { subject: `You’re now on ${args.toPlan}`, html: wrap(body, { preheader: 'Your plan change is live.' }), text }
}

/** Wholesale: acknowledgement to the business that asked. */
export function wholesaleInquiryReceived(args: { contactName: string; businessName: string }) {
  const body = `
    ${h1('We received your wholesale inquiry')}
    ${p(`Hi ${escapeHtml(args.contactName)}, thank you for your interest in a wholesale account for <strong style="color:#ffffff;">${escapeHtml(args.businessName)}</strong>.`)}
    ${p(`Our team reviews every inquiry by hand, usually within one to two business days. Once approved you'll get an email with a link to the wholesale portal and price list.`)}
    ${p(`All products are sold for research use only.`)}
    ${supportLine()}
  `
  const text = `We received your wholesale inquiry

Hi ${args.contactName}, thank you for your interest in a wholesale account for ${args.businessName}.

We review every inquiry by hand, usually within one to two business days. Once approved you'll get an email with a link to the wholesale portal.

— The Vitality Project
`
  return { subject: 'We received your wholesale inquiry', html: wrap(body, { preheader: 'We review every inquiry by hand.' }), text }
}

/** Wholesale: inquiry declined. */
export function wholesaleDeclined(args: { contactName: string; businessName: string }) {
  const body = `
    ${h1('About your wholesale inquiry')}
    ${p(`Hi ${escapeHtml(args.contactName)}, thank you for your interest in a wholesale account for <strong style="color:#ffffff;">${escapeHtml(args.businessName)}</strong>. We aren't able to open an account for you at this time.`)}
    ${p(`You are welcome to keep ordering from the store, and if your circumstances change, reply to this email and we'll take another look.`)}
    ${button('Visit the store', `${APP_URL}/products`)}
    ${supportLine()}
  `
  const text = `About your wholesale inquiry

Hi ${args.contactName}, thank you for your interest in a wholesale account for ${args.businessName}. We aren't able to open an account for you at this time.

If your circumstances change, reply to this email and we'll take another look.

— The Vitality Project
`
  return { subject: 'Your Vitality Project wholesale inquiry', html: wrap(body, { preheader: 'An update on your wholesale inquiry.' }), text }
}

/** Wholesale: account put on hold. */
export function wholesaleSuspended(args: { contactName: string; businessName: string }) {
  const body = `
    ${h1('Your wholesale account is on hold')}
    ${p(`Hi ${escapeHtml(args.contactName)}, the wholesale account for <strong style="color:#ffffff;">${escapeHtml(args.businessName)}</strong> has been placed on hold, so new wholesale orders can't be placed for now. Orders already placed are not affected.`)}
    ${p(`Reply to this email and our team will explain and help you get it reopened.`)}
    ${supportLine()}
  `
  const text = `Your wholesale account is on hold

Hi ${args.contactName}, the wholesale account for ${args.businessName} has been placed on hold, so new wholesale orders can't be placed for now. Orders already placed are not affected.

Reply to this email and our team will help.

— The Vitality Project
`
  return { subject: 'Your Vitality Project wholesale account is on hold', html: wrap(body, { preheader: 'An update on your wholesale account.' }), text }
}

/** Affiliates: application declined. */
export function affiliateDeclined(args: { name: string }) {
  const body = `
    ${h1('About your affiliate application')}
    ${p(`Hi ${escapeHtml(args.name)}, thank you for applying to The Vitality Project affiliate programme. We aren't able to approve your application at this time.`)}
    ${p(`If you'd like us to reconsider — for example your audience or channels have changed — just reply to this email.`)}
    ${supportLine()}
  `
  const text = `About your affiliate application

Hi ${args.name}, thank you for applying to The Vitality Project affiliate programme. We aren't able to approve your application at this time.

If you'd like us to reconsider, reply to this email.

— The Vitality Project
`
  return { subject: 'Your Vitality Project affiliate application', html: wrap(body, { preheader: 'An update on your affiliate application.' }), text }
}

/** Affiliates: a payout has been sent. */
export function affiliatePayoutSent(args: { name: string; amountCents: number; method: string; reference?: string | null; commissions: number }) {
  const methods: Record<string, string> = { paypal: 'PayPal', wire: 'Bank transfer', check: 'Check', manual: 'Manual payment' }
  const method = methods[args.method] ?? args.method
  const body = `
    ${h1(`Your payout of ${formatMoney(args.amountCents)} is on its way`)}
    ${p(`Hi ${escapeHtml(args.name)}, we've sent your affiliate payout covering ${args.commissions} commission${args.commissions === 1 ? '' : 's'}.`)}
    ${box(detailRows([
      ['Amount', formatMoney(args.amountCents)],
      ['Method', method],
      ['Reference', args.reference ?? null],
    ]))}
    ${button('View your affiliate dashboard', `${APP_URL}/account/affiliate`)}
    ${supportLine()}
  `
  const text = `Your payout of ${formatMoney(args.amountCents)} is on its way

Hi ${args.name}, we've sent your affiliate payout covering ${args.commissions} commission${args.commissions === 1 ? '' : 's'}.
Amount: ${formatMoney(args.amountCents)}
Method: ${method}${args.reference ? `\nReference: ${args.reference}` : ''}

${APP_URL}/account/affiliate

— The Vitality Project
`
  return { subject: `Your affiliate payout of ${formatMoney(args.amountCents)} is on its way`, html: wrap(body, { preheader: 'Your affiliate payout has been sent.' }), text }
}

/**
 * Generic owner alert (admin-only email): a heading, a sentence, a table of
 * facts and a button into the admin. Never sent to customers.
 */
export function adminAlertEmail(args: {
  subject: string
  heading: string
  intro: string
  rows?: Array<[string, string | null | undefined]>
  linkPath: string
  linkLabel?: string
}) {
  const url = `${APP_URL}${args.linkPath}`
  const body = `
    ${h1(args.heading)}
    ${p(escapeHtml(args.intro))}
    ${args.rows && args.rows.length ? box(detailRows(args.rows)) : ''}
    ${button(args.linkLabel ?? 'Open in admin', url)}
  `
  const text = `${args.heading}

${args.intro}
${(args.rows ?? [])
  .filter(([, v]) => v)
  .map(([k, v]) => `${k}: ${v}`)
  .join('\n')}

${url}

— The Vitality Project (Admin)
`
  return { subject: args.subject, html: wrap(body, { preheader: args.intro.slice(0, 120) }), text }
}

/** Gift code issued by the store owner (admin ticks "email it"). */
export function giftCodeIssued(args: { amountCents: number; code: string; expiresAt: Date | null; note?: string | null }) {
  const amount = formatMoney(args.amountCents)
  const expiry = args.expiresAt ? args.expiresAt.toUTCString().slice(0, 16) : null
  const redeemUrl = `${APP_URL}/account/credits#gift-code`
  const body = `
    ${h1(`You have a ${escapeHtml(amount)} gift code`)}
    ${p(`The Vitality Project sent you a gift code worth <strong style="color:#ffffff;">${escapeHtml(amount)}</strong> in store credit.`)}
    ${args.note ? p(escapeHtml(args.note)) : ''}
    ${box(`<p style="margin:0;font-size:20px;letter-spacing:2px;font-family:monospace;color:#ffffff;text-align:center;">${escapeHtml(args.code)}</p>`)}
    ${p(`Sign in (or create an account with this email address), open <strong style="color:#ffffff;">Account → Credits &amp; Rewards</strong> and enter the code. The credit is applied at checkout.${expiry ? ` Redeem it by ${escapeHtml(expiry)}.` : ''}`)}
    ${button('Redeem my code', redeemUrl)}
    ${supportLine()}
  `
  const text = `You have a ${amount} gift code

The Vitality Project sent you a gift code worth ${amount} in store credit.
${args.note ? `\n${args.note}\n` : ''}
Code: ${args.code}

Sign in, open Account → Credits & Rewards and enter the code: ${redeemUrl}${expiry ? `\nRedeem it by ${expiry}.` : ''}

— The Vitality Project
`
  return { subject: `Your ${amount} gift code from The Vitality Project`, html: wrap(body, { preheader: `${amount} in store credit for you.` }), text }
}

// ─── Membership card billing (QuickBooks Payments) ──────────────────────────
// lib/membership-card.ts. A receipt for each captured charge, and one notice
// per invoice when the card on file is declined.

/** Membership: the card on file was charged (signup, renewal or retry). */
export function membershipCardCharged(args: {
  name: string
  planLabel: string
  amountCents: number
  cardLabel: string
  invoiceNumber: string
  renewsAt: Date | null
}) {
  const renews = args.renewsAt
    ? args.renewsAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : null
  const body = `
    ${h1(`Payment received — ${args.planLabel}`)}
    ${p(`Hi ${escapeHtml(args.name)}, we charged <strong style="color:#ffffff;">${formatMoney(args.amountCents)}</strong> to your ${escapeHtml(args.cardLabel)} for your ${escapeHtml(args.planLabel)} membership.`)}
    ${box(`
      <div style="font-size:13px;color:#d1d5db;line-height:1.8;">
        Invoice <strong style="color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(args.invoiceNumber)}</strong><br/>
        Amount <strong style="color:#ffffff;">${formatMoney(args.amountCents)}</strong><br/>
        ${renews ? `Next renewal <strong style="color:#ffffff;">${escapeHtml(renews)}</strong>, charged to the same card.` : ''}
      </div>
    `)}
    ${p(`You can change your card, switch to Zelle or cancel anytime from your account.`)}
    ${button('View membership', `${APP_URL}/account/membership`)}
    ${supportLine()}
  `
  const text = `Payment received — ${args.planLabel}

Hi ${args.name}, we charged ${formatMoney(args.amountCents)} to your ${args.cardLabel} for your ${args.planLabel} membership.

Invoice: ${args.invoiceNumber}
Amount: ${formatMoney(args.amountCents)}
${renews ? `Next renewal: ${renews}, charged to the same card.\n` : ''}
Change your card, switch to Zelle or cancel anytime: ${APP_URL}/account/membership

— The Vitality Project
`
  return {
    subject: `Receipt: ${args.planLabel} membership — ${formatMoney(args.amountCents)}`,
    html: wrap(body, { preheader: `${formatMoney(args.amountCents)} charged to your ${args.cardLabel}.` }),
    text,
  }
}

/** Membership: the renewal charge on the card on file was declined. */
export function membershipCardDeclined(args: {
  name: string
  planLabel: string
  amountCents: number
  cardLabel: string
  retryOn: Date | null
}) {
  const retry = args.retryOn
    ? args.retryOn.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
    : null
  const body = `
    ${h1(`Your card was declined`)}
    ${p(`Hi ${escapeHtml(args.name)}, we tried to charge <strong style="color:#ffffff;">${formatMoney(args.amountCents)}</strong> to your ${escapeHtml(args.cardLabel)} for your ${escapeHtml(args.planLabel)} renewal, and the card was declined.`)}
    ${p(`Your benefits are still on. Update your card from your account and we'll charge it straight away${retry ? `, or we'll try this card again on ${escapeHtml(retry)}` : ''}. You can also switch to paying by Zelle.`)}
    ${button('Update card', `${APP_URL}/account/membership`)}
    ${supportLine()}
  `
  const text = `Your card was declined

Hi ${args.name}, we tried to charge ${formatMoney(args.amountCents)} to your ${args.cardLabel} for your ${args.planLabel} renewal, and the card was declined.

Your benefits are still on. Update your card from your account and we'll charge it straight away${retry ? `, or we'll try this card again on ${retry}` : ''}. You can also switch to paying by Zelle.

${APP_URL}/account/membership

— The Vitality Project
`
  return {
    subject: `Action needed: your card was declined for ${args.planLabel}`,
    html: wrap(body, { preheader: 'Update your card to keep your membership going.' }),
    text,
  }
}
