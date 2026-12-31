/**
 * Editable transactional email copy — the definitions (admin: /admin/emails).
 *
 * Pure data, shared by the templates (lib/email-templates.ts), the admin
 * editor and the save API. Each email lists:
 *   fields  the merge fields its sender already passes in, written {{name}}
 *   slots   the pieces of wording the owner may change; `default` is the
 *           wording the email shipped with
 * Saved edits are stored per email in site_settings `emailcopy:<id>` as JSON
 * holding only the slots that differ from the default (lib/email-copy.ts).
 *
 * Never editable: the Research Use Only footer, the company address, the
 * unsubscribe line, the no-refunds notice and the data blocks (Zelle send-to
 * box, item tables, addresses, buttons' targets). Those are rendered by code.
 *
 * Slot markup: **bold**, a blank line starts a new paragraph (multi-line
 * slots), {{field}} inserts a merge field. Everything else is plain text.
 */

export interface EmailCopyField {
  name: string
  means: string
}
export interface EmailCopySlot {
  key: string
  label: string
  /** 'line' = one line (subject, heading, button); 'text' = paragraphs. */
  kind: 'line' | 'text'
  default: string
  /** May be left empty (the piece is then left out of the email). */
  optional?: boolean
}
export interface EmailCopyDef {
  id: string
  group: string
  label: string
  /** When it is sent, in a sentence. */
  when: string
  fields: EmailCopyField[]
  slots: EmailCopySlot[]
}

export const SLOT_MAX = { line: 200, text: 2000 } as const

const F = {
  customerName: { name: 'customerName', means: 'the customer’s name' },
  name: { name: 'name', means: 'the customer’s name' },
  greeting: { name: 'greeting', means: '“Hi” and the first name (just “Hi” when there is no name)' },
  orderNumber: { name: 'orderNumber', means: 'the order number' },
  total: { name: 'total', means: 'the order total, e.g. $120.00' },
  amount: { name: 'amount', means: 'the amount to send, e.g. $25.00' },
  zelleTo: { name: 'zelleTo', means: 'the Zelle send-to handle from Settings' },
  plan: { name: 'plan', means: 'the membership plan name' },
  invoiceNumber: { name: 'invoiceNumber', means: 'the invoice number to put in the Zelle memo' },
  siteName: { name: 'siteName', means: 'the store name from Settings' },
} satisfies Record<string, EmailCopyField>

const signoff: EmailCopySlot = { key: 'signoff', label: 'Sign-off', kind: 'line', default: '— The Vitality Project', optional: true }

export const EMAIL_COPY: EmailCopyDef[] = [
  /* ───────────── Payment (Zelle) ───────────── */
  {
    id: 'zelle.instructions',
    group: 'Payment',
    label: 'Order placed: Zelle instructions',
    when: 'Right after a customer places an order, with the Zelle details to pay it.',
    fields: [F.customerName, F.orderNumber, F.total, F.zelleTo],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Send Zelle to complete order #{{orderNumber}} — {{total}}' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Send {{total}} via Zelle to {{zelleTo}} — memo #{{orderNumber}}', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Order received, {{customerName}}' },
      {
        key: 'intro',
        label: 'Opening paragraph',
        kind: 'text',
        default: "We've reserved your items. The next step is yours: send payment via Zelle and we'll ship as soon as the funds arrive (usually same day).",
      },
      {
        key: 'memoNote',
        label: 'Memo reminder (under the Zelle box)',
        kind: 'text',
        default: '**Important:** include the order number **#{{orderNumber}}** in the Zelle memo so we can match your payment to this order. Without it, fulfillment is delayed.',
        optional: true,
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'View order' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: 'Questions? Reply to this email — a real human reads it.', optional: true },
      signoff,
    ],
  },
  {
    id: 'zelle.paymentConfirmed',
    group: 'Payment',
    label: 'Payment received',
    when: 'When an order is marked paid.',
    fields: [F.customerName, F.orderNumber, F.total],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Payment received — order #{{orderNumber}} is being fulfilled' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'We got your Zelle for {{total}} — order #{{orderNumber}} is moving', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Payment received — fulfilling now' },
      {
        key: 'intro',
        label: 'Opening paragraph',
        kind: 'text',
        default: 'Hey {{customerName}}, we received your Zelle payment of **{{total}}** for order **#{{orderNumber}}**. Your order is moving into fulfillment now.\n\nWe\'ll email tracking info as soon as it ships.',
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'View order' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: 'Reply with any questions.', optional: true },
      signoff,
    ],
  },
  {
    id: 'order.paymentReminder',
    group: 'Payment',
    label: 'Unpaid order reminder',
    when: 'Once, when an order has waited 3 or more days for its Zelle payment.',
    fields: [F.greeting, F.orderNumber, F.amount, { name: 'ageText', means: 'how long ago it was placed, e.g. “3 days”' }, F.zelleTo],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Reminder — Zelle payment for order {{orderNumber}}' },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'A quick reminder about your order' },
      { key: 'greeting', label: 'Greeting', kind: 'line', default: '{{greeting}},' },
      {
        key: 'intro',
        label: 'Main paragraph',
        kind: 'text',
        default:
          'Just a friendly heads-up — your order **#{{orderNumber}}** placed {{ageText}} ago is still waiting on Zelle payment of **{{amount}}**. Once funds arrive we ship the same day, so getting it sent now is the fastest path.',
      },
      {
        key: 'closing',
        label: 'Closing paragraph (under the Zelle box)',
        kind: 'text',
        default: "Already sent it? Ignore this email — we'll catch up to the deposit and get your order moving. Replies come straight to our team if anything's off.",
        optional: true,
      },
      signoff,
    ],
  },

  /* ───────────── Membership ───────────── */
  {
    id: 'membership.invoice',
    group: 'Membership',
    label: 'Membership invoice (new signup)',
    when: 'When someone picks a membership level, with the Zelle details for the first month.',
    fields: [F.greeting, F.plan, F.amount, F.invoiceNumber, F.zelleTo, { name: 'upperTiers', means: 'the names of Level 2 and Level 3, e.g. “A + B”' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Activate your {{plan}} membership — Zelle {{amount}}' },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Welcome to {{plan}}' },
      { key: 'greeting', label: 'Greeting', kind: 'line', default: '{{greeting}},' },
      {
        key: 'intro',
        label: 'Main paragraph',
        kind: 'text',
        default:
          'Thanks for joining The Vitality Project. To activate your **{{plan}}** membership, send **{{amount}}** via Zelle. Membership turns on the moment funds arrive — usually same day.',
      },
      {
        key: 'closing',
        label: 'Closing paragraph (under the Zelle box)',
        kind: 'text',
        default:
          "Once your membership is active you'll get the discount on every order, free bac water + syringes ({{upperTiers}}), and 1–3 free peptides per cycle ({{upperTiers}}). Cancel anytime by replying to this email.",
        optional: true,
      },
      signoff,
    ],
  },
  {
    id: 'membership.renewalInvoice',
    group: 'Membership',
    label: 'Membership renewal invoice',
    when: 'Before each monthly renewal, with the Zelle details for the next month.',
    fields: [F.greeting, F.plan, F.amount, F.invoiceNumber, F.zelleTo],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: '{{plan}} renewal — {{amount}} via Zelle (memo {{invoiceNumber}})' },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Your {{plan}} membership renews soon' },
      { key: 'greeting', label: 'Greeting', kind: 'line', default: '{{greeting}},' },
      { key: 'intro', label: 'Main paragraph', kind: 'text', default: 'Your monthly **{{plan}}** membership renews soon. Send **{{amount}}** via Zelle to keep benefits active.' },
      { key: 'closing', label: 'Closing paragraph (under the Zelle box)', kind: 'text', default: '', optional: true },
      signoff,
    ],
  },
  {
    id: 'membership.signupReminder',
    group: 'Membership',
    label: 'Membership signup not paid yet',
    when: '2, 5 and 10 days after a signup whose first payment has not arrived.',
    fields: [F.greeting, F.plan, F.amount, F.invoiceNumber, F.zelleTo, { name: 'signedUpOn', means: 'the signup date' }, { name: 'daysWaiting', means: 'how long since signup, e.g. “5 days”' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Reminder: activate your {{plan}} membership ({{amount}} via Zelle)' },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Activate your {{plan}} membership' },
      { key: 'greeting', label: 'Greeting', kind: 'line', default: '{{greeting}},' },
      {
        key: 'intro',
        label: 'Main paragraph',
        kind: 'text',
        default: "Quick nudge — your **{{plan}}** signup from **{{signedUpOn}}** is still waiting on payment. Send **{{amount}}** via Zelle and we'll activate it the moment funds clear.",
      },
      {
        key: 'closing',
        label: 'Closing paragraph (under the Zelle box)',
        kind: 'text',
        default: "It's been **{{daysWaiting}}** since you signed up. If you no longer want the membership, just ignore this — pending signups auto-close after 14 days.",
        optional: true,
      },
      signoff,
    ],
  },
  {
    id: 'membership.activated',
    group: 'Membership',
    label: 'Membership activated',
    when: 'When a membership’s first payment is confirmed.',
    fields: [F.name, F.plan, { name: 'creditsWord', means: '“credit” or “credits”, to match the count' }, { name: 'isAre', means: '“is” or “are”, to match the count' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Your Vitality Project membership is active' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Your {{plan}} membership is live.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Membership activated, {{name}}' },
      { key: 'intro', label: 'Opening paragraph', kind: 'text', default: 'Your **{{plan}}** membership is now live.' },
      { key: 'benefitsTitle', label: 'Benefits box title', kind: 'line', default: 'Your member benefits:' },
      {
        key: 'credits',
        label: 'Free-product paragraph (only when the tier has vouchers)',
        kind: 'text',
        default: "Your free peptide {{creditsWord}} for this month {{isAre}} ready now — add any peptide to your cart and the price drops to $0 at checkout. Credits reset every month, so use them while they're fresh.",
        optional: true,
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'Start shopping' },
      signoff,
    ],
  },
  {
    id: 'membership.cycleCredits',
    group: 'Membership',
    label: 'Monthly vouchers refreshed',
    when: 'On each paid renewal of a tier with free product vouchers.',
    fields: [F.name, F.plan, { name: 'vouchers', means: 'the voucher count, e.g. “3 free peptides”' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Your {{plan}} peptide credits are ready' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: '{{vouchers}} waiting to use this month.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Your {{plan}} credits just refreshed' },
      { key: 'intro', label: 'Opening paragraph', kind: 'text', default: "Hi {{name}}, your payment cleared and this month's member credits are loaded." },
      { key: 'boxTitle', label: 'Box title', kind: 'line', default: 'Ready to use this cycle:' },
      {
        key: 'note',
        label: 'Paragraph under the box',
        kind: 'text',
        default: 'Heads up: credits are use-it-or-lose-it — they reset at your next renewal, so grab them this month.',
        optional: true,
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'Redeem your credits' },
      signoff,
    ],
  },
  {
    id: 'membership.cancelled',
    group: 'Membership',
    label: 'Membership cancelled',
    when: 'When a member cancels.',
    fields: [F.name, F.plan, { name: 'endsOn', means: 'the date benefits end (empty when they have already ended)' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Your {{plan}} membership is cancelled' },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Your {{plan}} membership is cancelled' },
      { key: 'intro', label: 'Opening paragraph', kind: 'text', default: "Hi {{name}}, we've cancelled your membership — no further charges." },
      { key: 'rejoin', label: 'Paragraph above the button', kind: 'text', default: 'Changed your mind? You can rejoin anytime and pick up the same benefits.', optional: true },
      { key: 'button', label: 'Button', kind: 'line', default: 'Rejoin' },
      signoff,
    ],
  },
  {
    id: 'membership.renewalOverdue',
    group: 'Membership',
    label: 'Renewal overdue (grace period)',
    when: 'While a renewal is unpaid but benefits are still on.',
    fields: [F.greeting, F.plan, F.amount, F.invoiceNumber, F.zelleTo, { name: 'daysOverdue', means: 'how late, e.g. “3 days”' }, { name: 'daysLeft', means: 'grace time left, e.g. “4 days”' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Your {{plan}} renewal is overdue ({{amount}} via Zelle)' },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Your {{plan}} renewal is overdue' },
      { key: 'greeting', label: 'Greeting', kind: 'line', default: '{{greeting}},' },
      {
        key: 'intro',
        label: 'Main paragraph',
        kind: 'text',
        default:
          "Your **{{plan}}** renewal is **{{daysOverdue}}** past due. Nothing has changed yet — your discount, free shipping and this cycle's peptide credits all keep working for another **{{daysLeft}}**.",
      },
      {
        key: 'closing',
        label: 'Closing paragraph (under the Zelle box)',
        kind: 'text',
        default: 'Already sent it? Ignore this — Zelle can take a day or two to land and we will pick it up.',
        optional: true,
      },
      signoff,
    ],
  },
  {
    id: 'membership.suspended',
    group: 'Membership',
    label: 'Benefits paused (renewal unpaid)',
    when: 'Once, when the grace period ends without payment.',
    fields: [F.greeting, F.plan, F.amount, F.invoiceNumber, F.zelleTo, { name: 'daysOverdue', means: 'how late, e.g. “10 days”' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Your {{plan}} benefits are paused' },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Your {{plan}} benefits are paused' },
      { key: 'greeting', label: 'Greeting', kind: 'line', default: '{{greeting}},' },
      {
        key: 'intro',
        label: 'Main paragraphs',
        kind: 'text',
        default:
          'Your renewal has been unpaid for **{{daysOverdue}}**, so your member discount, free shipping and peptide credits are paused for now.\n\nYour membership has **not** been cancelled — your tier and history are exactly where you left them. Send the renewal and everything switches back on with a fresh cycle.',
      },
      signoff,
    ],
  },
  {
    id: 'membership.tierChanged',
    group: 'Membership',
    label: 'Plan changed',
    when: 'When a member moves to another level and the payment clears.',
    fields: [F.name, { name: 'fromPlan', means: 'the plan they left' }, { name: 'toPlan', means: 'the plan they are on now' }, { name: 'vouchers', means: 'this cycle’s vouchers, e.g. “3 free peptide credits”' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'You’re now on {{toPlan}}' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Your plan change is live.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: "You're now on {{toPlan}}" },
      {
        key: 'intro',
        label: 'Opening paragraph',
        kind: 'text',
        default: 'Hi {{name}}, your payment came through and your membership has moved from {{fromPlan}} to **{{toPlan}}**. The new benefits apply from today.',
      },
      { key: 'credits', label: 'Voucher line (only when the plan has vouchers)', kind: 'text', default: 'This cycle includes **{{vouchers}}**.', optional: true },
      { key: 'button', label: 'Button', kind: 'line', default: 'View membership' },
    ],
  },

  /* ───────────── Orders ───────────── */
  {
    id: 'order.confirmed',
    group: 'Orders',
    label: 'Order confirmed',
    when: 'When an order is confirmed (paid by another method than Zelle).',
    fields: [F.customerName, F.orderNumber, F.total],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Order confirmed — #{{orderNumber}}' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Your order #{{orderNumber}} is confirmed.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Order confirmed, {{customerName}}' },
      { key: 'intro', label: 'Opening paragraph', kind: 'text', default: "Thanks for your order. We're preparing it for fulfillment now and will email you tracking info as soon as it ships." },
      { key: 'button', label: 'Button', kind: 'line', default: 'View order' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: 'If you have any questions about your order, just reply to this email — a real human reads it.', optional: true },
      signoff,
    ],
  },
  {
    id: 'order.processing',
    group: 'Orders',
    label: 'Order being packed',
    when: 'When a paid order moves to processing (off unless turned on in Notifications).',
    fields: [F.customerName, F.orderNumber],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'We’re preparing order #{{orderNumber}}' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Order #{{orderNumber}} is being packed.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: "We're preparing your order" },
      { key: 'intro', label: 'Paragraph', kind: 'text', default: "Hi {{customerName}}, order **#{{orderNumber}}** is being packed. We'll email tracking as soon as it ships." },
      { key: 'button', label: 'Button', kind: 'line', default: 'View order' },
      signoff,
    ],
  },
  {
    id: 'order.shipped',
    group: 'Orders',
    label: 'Order shipped',
    when: 'When an order is marked shipped.',
    fields: [F.customerName, F.orderNumber, { name: 'carrier', means: 'the carrier name (may be empty)' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Shipped — Order #{{orderNumber}}' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Order #{{orderNumber}} is on its way.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Your order is on its way, {{customerName}}' },
      { key: 'intro', label: 'Opening line', kind: 'text', default: 'Order **#{{orderNumber}}** just shipped.' },
      { key: 'trackButton', label: 'Button (with a tracking link)', kind: 'line', default: 'Track shipment' },
      { key: 'button', label: 'Button (without a tracking link)', kind: 'line', default: 'View order' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: 'Delivery usually takes 2–5 business days within the US.', optional: true },
      signoff,
    ],
  },
  {
    id: 'order.delivered',
    group: 'Orders',
    label: 'Order delivered',
    when: 'When an order is marked delivered.',
    fields: [F.customerName, F.orderNumber],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Delivered — Order #{{orderNumber}}' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Order #{{orderNumber}} has arrived.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Delivered, {{customerName}}' },
      {
        key: 'intro',
        label: 'Paragraphs',
        kind: 'text',
        default: 'Order **#{{orderNumber}}** has been delivered.\n\nStore your research compounds properly (most require refrigeration once reconstituted) and record your lot number for your research log.',
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'Leave a review' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: "Anything off with your order? Just reply — we'll make it right.", optional: true },
      signoff,
    ],
  },
  {
    id: 'order.refunded',
    group: 'Orders',
    label: 'Refund issued',
    when: 'When a refund is recorded on an order.',
    fields: [F.customerName, F.orderNumber, { name: 'amount', means: 'the refund amount' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Refund processed — #{{orderNumber}}' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'A refund of {{amount}} has been issued.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Refund issued, {{customerName}}' },
      {
        key: 'intro',
        label: 'Paragraphs',
        kind: 'text',
        default: "We've processed a refund of **{{amount}}** against order **#{{orderNumber}}**.\n\nRefunds typically appear on your statement within 5–10 business days, depending on your bank.",
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'View order' },
      signoff,
    ],
  },
  {
    id: 'order.cancelled',
    group: 'Orders',
    label: 'Order cancelled by the store',
    when: 'When the store cancels an order.',
    fields: [F.customerName, F.orderNumber],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Order #{{orderNumber}} has been cancelled' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Order #{{orderNumber}} was cancelled.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Order #{{orderNumber}} has been cancelled' },
      { key: 'intro', label: 'Opening line', kind: 'text', default: 'Hi {{customerName}}, order **#{{orderNumber}}** has been cancelled.' },
      { key: 'paidNote', label: 'Line for paid orders', kind: 'text', default: "If a payment was made, any refund is handled separately and you'll get a refund confirmation by email.", optional: true },
      { key: 'closing', label: 'Closing line', kind: 'text', default: "If you didn't expect this, reply to this email and we'll look into it.", optional: true },
      { key: 'button', label: 'Button', kind: 'line', default: 'View your orders' },
      signoff,
    ],
  },
  {
    id: 'order.expired',
    group: 'Orders',
    label: 'Unpaid order cancelled',
    when: 'When an order is cancelled because its payment never arrived.',
    fields: [F.customerName, F.orderNumber, { name: 'days', means: 'the payment window, e.g. “7 days”' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Order #{{orderNumber}} was cancelled — payment not received' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Order #{{orderNumber}} was cancelled.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Order #{{orderNumber}} was cancelled' },
      {
        key: 'intro',
        label: 'Opening paragraph',
        kind: 'text',
        default: "Hi {{customerName}}, we didn't receive payment for order **#{{orderNumber}}** within {{days}}, so it has been cancelled and the items released.",
      },
      {
        key: 'closing',
        label: 'Closing paragraph',
        kind: 'text',
        default: "Still want it? Place a new order any time — and if you already sent the payment, reply to this email with the Zelle confirmation and we'll sort it out right away.",
        optional: true,
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'Shop again' },
      signoff,
    ],
  },
  {
    id: 'order.reviewRequest',
    group: 'Orders',
    label: 'Review request',
    when: 'After delivery, asking for a product review (marketing; customers can turn it off).',
    fields: [F.name, F.orderNumber],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'How did order #{{orderNumber}} go?' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'A quick review helps other researchers.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'How did your order go?' },
      {
        key: 'intro',
        label: 'Paragraph above the product list',
        kind: 'text',
        default: 'Hi {{name}}, your order **#{{orderNumber}}** should have arrived. A short review of the product quality, packaging and delivery helps other researchers choose.',
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'Leave a review' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: "Something not right? Reply to this email and we'll make it right.", optional: true },
      signoff,
    ],
  },

  /* ───────────── Account ───────────── */
  {
    id: 'account.welcome',
    group: 'Account',
    label: 'Welcome',
    when: 'When someone creates an account.',
    fields: [F.name],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Welcome to The Vitality Project' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: "You're in. Here's what to expect.", optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Welcome, {{name}}' },
      {
        key: 'intro',
        label: 'Opening paragraph',
        kind: 'text',
        default: "You're in. The Vitality Project supplies research-grade peptides to scientists, clinicians, and serious longevity researchers — all shipped from our licensed Florida partner facilities.",
      },
      { key: 'boxTitle', label: 'Box title', kind: 'line', default: 'A few things worth knowing:', optional: true },
      {
        key: 'boxLines',
        label: 'Box lines (one per line)',
        kind: 'text',
        default: '· Every vial ships with a batch-specific CoA\n· Peptides are stored and shipped refrigerated\n· Orders over $200 ship free within the US',
        optional: true,
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'Browse the catalog' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: 'Questions? Reply to this email — a real human reads it.', optional: true },
      signoff,
    ],
  },
  {
    id: 'account.passwordReset',
    group: 'Account',
    label: 'Password reset',
    when: 'When someone asks to reset their password. The reset link is always included.',
    fields: [F.name],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Reset your Vitality Project password' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Reset your password (link expires in 1 hour).', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Reset your password' },
      { key: 'intro', label: 'Paragraph above the button', kind: 'text', default: 'Hi {{name}}, we received a request to reset the password on your Vitality Project account.' },
      { key: 'button', label: 'Button', kind: 'line', default: 'Reset password' },
      {
        key: 'closing',
        label: 'Paragraph under the button',
        kind: 'text',
        default: "This link expires in 1 hour. If you didn't request a reset, you can safely ignore this email — your password won't change.",
        optional: true,
      },
      signoff,
    ],
  },
  {
    id: 'account.verifyEmail',
    group: 'Account',
    label: 'Confirm email address',
    when: 'When someone needs to confirm their email. The confirmation link is always included.',
    fields: [F.name],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Confirm your email — The Vitality Project' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'Verify your email to finish signup.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'Confirm your email' },
      { key: 'intro', label: 'Paragraph above the button', kind: 'text', default: 'Hi {{name}}, please confirm your email address to finish setting up your Vitality Project account.' },
      { key: 'button', label: 'Button', kind: 'line', default: 'Verify email' },
      { key: 'closing', label: 'Paragraph under the button', kind: 'text', default: "This link expires in 24 hours. If you didn't create an account, you can ignore this message.", optional: true },
      signoff,
    ],
  },

  /* ───────────── Stock & gifts ───────────── */
  {
    id: 'stock.restockAlert',
    group: 'Stock & gifts',
    label: 'Back in stock (requested)',
    when: 'Once, when a size someone asked to hear about is available again.',
    fields: [{ name: 'product', means: 'the product (and size) name' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: '{{product}} is back in stock' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'You asked to hear when {{product}} was back.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: '{{product}} is back in stock' },
      { key: 'intro', label: 'Paragraph', kind: 'text', default: 'You asked us to email you when {{product}} was available again. It is now.' },
      { key: 'button', label: 'Button', kind: 'line', default: 'View product' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: "Stock on research compounds moves quickly — we can't hold items.", optional: true },
      signoff,
    ],
  },
  {
    id: 'stock.backInStock',
    group: 'Stock & gifts',
    label: 'Wishlist item back in stock',
    when: 'When a product on someone’s wishlist is available again (marketing; customers can turn it off).',
    fields: [F.name, { name: 'product', means: 'the product name' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: '{{product}} is back in stock' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: 'An item on your wishlist is available again.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: '{{product}} is back in stock' },
      { key: 'intro', label: 'Paragraph', kind: 'text', default: 'Hi {{name}}, an item on your wishlist is available again.' },
      { key: 'button', label: 'Button', kind: 'line', default: 'View product' },
      { key: 'closing', label: 'Closing line', kind: 'text', default: "Stock on research compounds moves quickly — we can't hold items.", optional: true },
      signoff,
    ],
  },
  {
    id: 'gift.codeIssued',
    group: 'Stock & gifts',
    label: 'Gift code issued',
    when: 'When the admin issues a gift code to an email address.',
    fields: [{ name: 'amount', means: 'the gift value' }, { name: 'expiresOn', means: 'the last day to redeem (empty when it never expires)' }],
    slots: [
      { key: 'subject', label: 'Subject', kind: 'line', default: 'Your {{amount}} gift code from The Vitality Project' },
      { key: 'preheader', label: 'Inbox preview line', kind: 'line', default: '{{amount}} in store credit for you.', optional: true },
      { key: 'heading', label: 'Heading', kind: 'line', default: 'You have a {{amount}} gift code' },
      { key: 'intro', label: 'Paragraph above the code', kind: 'text', default: 'The Vitality Project sent you a gift code worth **{{amount}}** in store credit.' },
      {
        key: 'howTo',
        label: 'How to redeem (under the code)',
        kind: 'text',
        default: 'Sign in (or create an account with this email address), open **Account → Credits & Rewards** and enter the code. The credit is applied at checkout.',
      },
      { key: 'button', label: 'Button', kind: 'line', default: 'Redeem my code' },
      signoff,
    ],
  },
]

export function emailCopyDef(id: string): EmailCopyDef | undefined {
  return EMAIL_COPY.find((d) => d.id === id)
}

export const emailCopyKey = (id: string) => `emailcopy:${id}`

export type EmailSlots = Record<string, string>

export function defaultSlots(def: EmailCopyDef): EmailSlots {
  return Object.fromEntries(def.slots.map((s) => [s.key, s.default]))
}

/** The {{fields}} a piece of copy uses. */
export function mergeFieldsIn(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([a-zA-Z]+)\s*\}\}/g)].map((m) => m[1])
}

/**
 * Check an edit. Unknown slots, unknown merge fields, unbalanced braces,
 * required slots left empty and over-long text are refused.
 */
export function cleanSlots(def: EmailCopyDef, input: unknown): { ok: true; slots: EmailSlots } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Send the email’s wording as an object.' }
  const raw = input as Record<string, unknown>
  const known = new Map(def.slots.map((s) => [s.key, s]))
  const extra = Object.keys(raw).filter((k) => !known.has(k))
  if (extra.length) return { ok: false, error: `Not part of this email: ${extra.join(', ')}` }
  const fields = new Set(def.fields.map((f) => f.name))
  const out: EmailSlots = {}
  for (const s of def.slots) {
    const v = raw[s.key]
    if (v === undefined) {
      out[s.key] = s.default
      continue
    }
    if (typeof v !== 'string') return { ok: false, error: `${s.label}: must be text.` }
    const t = s.kind === 'line' ? v.replace(/\s+/g, ' ').trim() : v.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    if (!t && !s.optional) return { ok: false, error: `${s.label}: cannot be empty.` }
    if (t.length > SLOT_MAX[s.kind]) return { ok: false, error: `${s.label}: at most ${SLOT_MAX[s.kind]} characters.` }
    const unknown = mergeFieldsIn(t).filter((f) => !fields.has(f))
    if (unknown.length) return { ok: false, error: `${s.label}: {{${unknown[0]}}} is not a merge field of this email. Use one of: ${def.fields.map((f) => `{{${f.name}}}`).join(', ')}.` }
    const stray = t.replace(/\{\{\s*[a-zA-Z]+\s*\}\}/g, '')
    if (/\{\{|\}\}/.test(stray)) return { ok: false, error: `${s.label}: a merge field is not closed — write it as {{name}}.` }
    if (/<[a-z/!]/i.test(t)) return { ok: false, error: `${s.label}: plain text only (use **bold** for emphasis).` }
    out[s.key] = t
  }
  return { ok: true, slots: out }
}

/** Only the slots that differ from the default (what is stored). */
export function slotsDiff(def: EmailCopyDef, slots: EmailSlots): EmailSlots {
  return Object.fromEntries(def.slots.filter((s) => slots[s.key] !== s.default).map((s) => [s.key, slots[s.key]]))
}

/** Stored JSON → the email's live wording (defaults for anything missing or invalid). */
export function slotsFromStored(def: EmailCopyDef, stored: string | null | undefined): EmailSlots {
  const out = defaultSlots(def)
  if (!stored) return out
  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return out
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out
  for (const s of def.slots) {
    const v = (parsed as Record<string, unknown>)[s.key]
    if (v === undefined) continue
    const one = cleanSlots({ ...def, slots: [s] }, { [s.key]: v })
    if (one.ok) out[s.key] = one.slots[s.key]
  }
  return out
}
