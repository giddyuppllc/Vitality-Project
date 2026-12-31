/**
 * Store page copy the owner edits at /admin/content — the definitions.
 *
 * Pure data (no prisma import) so the admin editor (a client component) and
 * the server read side share one source. Every block's `defaults` is the copy
 * the store shipped with, so a block nobody has edited reads exactly as
 * before. Saved edits live in site_settings under `content:<blockId>` as JSON
 * holding only the fields that differ from the defaults (lib/site-content.ts).
 *
 * Kept out of here on purpose: the Research Use Only notices and disclaimers
 * and the membership terms & rules. Those are compliance text, changed with
 * review, not from a form.
 */

import { INFO_BLOCKS } from '@/lib/site-content-info'
import { LEARN_BLOCKS } from '@/lib/site-content-learn'

export type ContentCard = { title: string; desc: string; href?: string; image?: string }
/** One question and answer; `group` is the heading it is listed under. */
export type ContentQA = { group: string; q: string; a: string }
/** One section of an article: a heading and its text (rich-text markup, see RichText). */
export type ContentSection = { heading: string; body: string }
/**
 * One menu link. `group` = the dropdown (navbar) or column (footer) it sits
 * in; empty = a link of its own. href `@categories` stands for the shop's
 * category links (from the catalogue). Hidden links stay saved but not shown.
 */
export type ContentMenuItem = { label: string; href: string; group: string; hidden?: boolean; accent?: boolean }
export const MENU_CATEGORIES = '@categories'
export type ContentValue = string | string[] | ContentCard[] | ContentQA[] | ContentSection[] | ContentMenuItem[]
export type ContentValues = Record<string, ContentValue>

interface FieldBase {
  key: string
  label: string
  hint?: string
}
export type ContentField =
  | (FieldBase & { kind: 'text'; max: number; optional?: boolean })
  | (FieldBase & { kind: 'textarea'; max: number; optional?: boolean })
  /** A link target: a path on this site ("/membership") or an https:// URL. */
  | (FieldBase & { kind: 'link'; optional?: boolean })
  /** An image: an uploaded /uploads/… file, a site path, or an https:// URL. */
  | (FieldBase & { kind: 'image'; optional?: boolean })
  | (FieldBase & { kind: 'select'; options: Array<{ value: string; label: string }> })
  /** An ordered list of short lines. */
  | (FieldBase & { kind: 'list'; maxItems: number; itemMax: number })
  /** An ordered list of cards (title + text, optionally a link and an image). */
  | (FieldBase & { kind: 'cards'; maxItems: number; titleMax: number; descMax: number; withHref?: boolean; withImage?: boolean })
  /** An ordered list of questions and answers, each under a group heading. */
  | (FieldBase & { kind: 'qa'; maxItems: number; qMax: number; aMax: number })
  /** An ordered list of article sections (heading + text). */
  | (FieldBase & { kind: 'sections'; maxItems: number; headingMax: number; bodyMax: number })
  /** An ordered list of menu links (label, link, dropdown/column, show/hide). */
  | (FieldBase & { kind: 'menu'; maxItems: number; withAccent?: boolean })

export interface ContentBlock {
  id: string
  /** The admin group it is listed under. */
  page: string
  /** Where it shows (a link from the editor to the live page). */
  path: string
  title: string
  description: string
  /** `{token}` values filled in from live data when the block is shown. */
  tokens?: Array<{ token: string; means: string }>
  fields: ContentField[]
  defaults: ContentValues
}

const TIER_OPTIONS = [
  { value: 'CLUB', label: 'Level 1' },
  { value: 'PLUS', label: 'Level 2' },
  { value: 'PREMIUM', label: 'Level 3' },
  { value: 'NONE', label: 'No tier' },
]

const MEMBERSHIP_TOKENS = [
  { token: '{freeShippingTiers}', means: 'the open tiers that ship free, e.g. the Level 2 and Level 3 names' },
  { token: '{suppliesTiers}', means: 'the open tiers that include member supplies' },
  { token: '{bottomLine}', means: 'the summary sentence built from the live tier values' },
]

export const CONTENT_BLOCKS: ContentBlock[] = [
  /* ───────────── Membership page ───────────── */
  {
    id: 'membership.hero',
    page: 'Membership page',
    path: '/membership',
    title: 'Header and “What’s included”',
    description: 'The top of the membership page, above the plan cards.',
    tokens: MEMBERSHIP_TOKENS,
    fields: [
      { key: 'kicker', label: 'Small label above the title', kind: 'text', max: 60, optional: true },
      { key: 'title', label: 'Title', kind: 'text', max: 80 },
      { key: 'titleHighlight', label: 'Highlighted word(s) after the title', kind: 'text', max: 40, optional: true },
      { key: 'intro', label: 'Intro paragraph', kind: 'textarea', max: 400 },
      { key: 'includedHeading', label: '“What’s included” box heading', kind: 'text', max: 60, optional: true },
      { key: 'included', label: '“What’s included” items', kind: 'list', maxItems: 10, itemMax: 80, hint: 'Leave the list empty to hide the box.' },
    ],
    defaults: {
      kicker: 'Memberships — Live now',
      title: 'Vitalize Your',
      titleHighlight: 'Project',
      intro:
        'Three levels, one community. Members unlock tier pricing with participating partners, the VP Classroom, live time with Kevin and a network that grows with you.',
      includedHeading: 'What’s included',
      included: [
        'Tier pricing with partners',
        'Free shipping with {freeShippingTiers}',
        'Member-exclusive supplies',
        'Early access to new drops',
        'VP Classroom courses',
        'Priority customer support',
      ],
    },
  },
  {
    id: 'membership.plans',
    page: 'Membership page',
    path: '/membership',
    title: 'Plan cards and join box',
    description:
      'Which tier is marked as the favourite, the small badge line on each card, and the join box under the cards. Prices, names, taglines and perks are edited on Membership & promos → Tiers.',
    fields: [
      { key: 'popularTier', label: 'Tier marked with the ribbon', kind: 'select', options: TIER_OPTIONS },
      { key: 'popularLabel', label: 'Ribbon text', kind: 'text', max: 30 },
      { key: 'badgeCLUB', label: 'Badge line on Level 1', kind: 'text', max: 40, optional: true },
      { key: 'badgePLUS', label: 'Badge line on Level 2', kind: 'text', max: 40, optional: true },
      { key: 'badgePREMIUM', label: 'Badge line on Level 3', kind: 'text', max: 40, optional: true },
      { key: 'voucherNote', label: 'Note after the Level 3 voucher line', kind: 'text', max: 60, optional: true },
      { key: 'joinHeading', label: 'Join box heading', kind: 'text', max: 60 },
      { key: 'joinSignedIn', label: 'Join box text (signed in)', kind: 'textarea', max: 300 },
      { key: 'joinSignedOut', label: 'Join box text (signed out)', kind: 'textarea', max: 300 },
      { key: 'joinFootnote', label: 'Small print under the join button', kind: 'text', max: 160, optional: true },
    ],
    defaults: {
      popularTier: 'PLUS',
      popularLabel: 'Most Popular',
      badgeCLUB: '',
      badgePLUS: '',
      badgePREMIUM: 'Fully coached',
      voucherNote: 'some restrictions apply',
      joinHeading: 'Join now',
      joinSignedIn:
        "You're signed in — pick a plan above and tap join. We'll email Zelle instructions and activate you the moment funds clear.",
      joinSignedOut:
        "Choose a plan above, then create an account (30 seconds) and we'll email Zelle instructions to activate your membership.",
      joinFootnote: 'Pay via Zelle. Membership activates as soon as funds clear.',
    },
  },
  {
    id: 'membership.supplies',
    page: 'Membership page',
    path: '/membership',
    title: 'Member supplies panel',
    description: 'The photo panel about member-exclusive supplies. Shown while at least one open tier includes supplies.',
    tokens: MEMBERSHIP_TOKENS,
    fields: [
      { key: 'image', label: 'Photo', kind: 'image' },
      { key: 'imageAlt', label: 'Photo description (for screen readers)', kind: 'text', max: 120 },
      { key: 'kicker', label: 'Small label', kind: 'text', max: 80, optional: true },
      { key: 'heading', label: 'Heading', kind: 'text', max: 80 },
      { key: 'body', label: 'Text', kind: 'textarea', max: 500 },
    ],
    defaults: {
      image: '/images/products/vp-member-supply.webp',
      imageAlt: 'A Vitality Project member supply vial',
      kicker: 'Included with {suppliesTiers}',
      heading: 'Member-exclusive supplies and promos',
      body:
        'The essentials members reach for, set aside for members only and added to your orders, plus promos that never reach the public store. Your level decides what comes with it.',
    },
  },
  {
    id: 'membership.perks',
    page: 'Membership page',
    path: '/membership',
    title: '“What Members Get” cards',
    description: 'The grid of benefit cards. Reorder with the arrows; empty the list to hide the section.',
    tokens: MEMBERSHIP_TOKENS,
    fields: [
      { key: 'heading', label: 'Section heading', kind: 'text', max: 60 },
      { key: 'cards', label: 'Cards', kind: 'cards', maxItems: 8, titleMax: 50, descMax: 240 },
    ],
    defaults: {
      heading: 'What Members Get',
      cards: [
        { title: 'Tier Pricing', desc: 'Your level’s pricing with participating partners on every order, every month. Each level adds more on top.' },
        { title: 'Free Shipping', desc: '{freeShippingTiers} include free shipping.' },
        { title: 'First Access', desc: "New compounds and stacks drop to members first. The public waits. You don't." },
        { title: 'Monthly Live Q&A', desc: 'Bring your questions to Kevin Bay, world-class performance trainer to professional athletes and health & lifestyle coach for those ready to change their lives, live every month.' },
      ],
    },
  },
  {
    id: 'membership.bottom',
    page: 'Membership page',
    path: '/membership',
    title: 'Closing call to action',
    description: 'The box at the bottom of the page, above the terms.',
    tokens: MEMBERSHIP_TOKENS,
    fields: [
      { key: 'heading', label: 'Heading', kind: 'text', max: 80 },
      { key: 'body', label: 'Text', kind: 'textarea', max: 400 },
      { key: 'button', label: 'Button', kind: 'text', max: 30 },
    ],
    defaults: {
      heading: 'Pick your plan and join in 60 seconds.',
      body: '{bottomLine}',
      button: 'Choose a plan',
    },
  },

  /* ───────────── Homepage ───────────── */
  {
    id: 'home.hero',
    page: 'Homepage',
    path: '/',
    title: 'Hero',
    description: 'The full-width photo and headline at the top of the homepage.',
    fields: [
      { key: 'image', label: 'Background photo', kind: 'image' },
      { key: 'title', label: 'Headline', kind: 'text', max: 60 },
      { key: 'titleHighlight', label: 'Highlighted word(s) after the headline', kind: 'text', max: 30, optional: true },
      { key: 'body', label: 'Paragraph', kind: 'textarea', max: 300 },
      { key: 'subline', label: 'Accent line', kind: 'text', max: 120, optional: true },
      { key: 'primaryLabel', label: 'Main button', kind: 'text', max: 30 },
      { key: 'primaryHref', label: 'Main button goes to', kind: 'link' },
      { key: 'secondaryLabel', label: 'Second button', kind: 'text', max: 30, optional: true },
      { key: 'secondaryHref', label: 'Second button goes to', kind: 'link', optional: true },
    ],
    defaults: {
      image: '/images/lifestyle/hero-athlete-sunrise.png',
      title: 'Elevate Your',
      titleHighlight: 'Vitality',
      body: 'Research-grade peptides. Lab-verified purity. Private infrastructure. Built for people who take their biology seriously.',
      subline: 'Members get first access + exclusive pricing.',
      primaryLabel: 'Join The Membership',
      primaryHref: '/membership',
      secondaryLabel: 'Browse Catalog',
      secondaryHref: '/products',
    },
  },
  {
    id: 'home.trust',
    page: 'Homepage',
    path: '/',
    title: 'Trust bar',
    description: 'The four small cards under the hero. Empty the list to hide the row.',
    fields: [{ key: 'cards', label: 'Cards', kind: 'cards', maxItems: 8, titleMax: 40, descMax: 120, withHref: true }],
    defaults: {
      cards: [
        { title: 'Private Infrastructure', desc: 'Dedicated servers. No third-party cloud dependencies.', href: '/about' },
        { title: 'Data Sovereignty', desc: 'Full ownership of your data, transactions, and records.', href: '/privacy' },
        { title: 'Lab Tested', desc: 'Third-party verified. 98%+ purity. CoA on request.', href: '/peptides-safety' },
        { title: 'Discreet Shipping', desc: 'Plain packaging. No branding on exterior.', href: '/shipping' },
      ],
    },
  },
  {
    id: 'home.story',
    page: 'Homepage',
    path: '/',
    title: 'Photo and story panel',
    description: 'The photo beside the “Built for Serious Researchers” text.',
    fields: [
      { key: 'image', label: 'Photo', kind: 'image' },
      { key: 'heading', label: 'Heading', kind: 'text', max: 80 },
      { key: 'body', label: 'Text', kind: 'textarea', max: 600 },
      { key: 'buttonLabel', label: 'Button', kind: 'text', max: 30, optional: true },
      { key: 'buttonHref', label: 'Button goes to', kind: 'link', optional: true },
    ],
    defaults: {
      image: '/images/lifestyle/wellness-morning.png',
      heading: 'Built for Serious Researchers',
      body: 'Every compound in our catalog is sourced from verified synthesis labs, tested independently for purity, and shipped on private infrastructure with zero third-party data exposure. No middlemen. No gray market. No compromises.',
      buttonLabel: 'Our Standards',
      buttonHref: '/about',
    },
  },
  {
    id: 'home.categories',
    page: 'Homepage',
    path: '/',
    title: 'Shop by research area',
    description: 'The four photo tiles linking into the catalogue. Empty the list to hide the section.',
    fields: [
      { key: 'heading', label: 'Heading', kind: 'text', max: 60 },
      { key: 'subheading', label: 'Line under the heading', kind: 'text', max: 120, optional: true },
      { key: 'cards', label: 'Tiles', kind: 'cards', maxItems: 8, titleMax: 40, descMax: 120, withHref: true, withImage: true },
    ],
    defaults: {
      heading: 'Shop by Research Area',
      subheading: 'Curated categories for focused study',
      cards: [
        { title: 'Repair & Recovery', desc: 'Tissue repair, gut health, connective tissue research', href: '/products?category=repair-recovery', image: '/images/lifestyle/outdoor-performance.png' },
        { title: 'Body Composition', desc: 'GH secretagogues, metabolic optimization research', href: '/products?category=body-composition', image: '/images/lifestyle/active-lifestyle.png' },
        { title: 'Longevity & Aesthetics', desc: 'Skin biology, collagen, cellular longevity research', href: '/products?category=longevity-aesthetics', image: '/images/lifestyle/recovery-routine.png' },
        { title: 'Neuro & Mood', desc: 'Anxiolytic, nootropic, cognitive research', href: '/products?category=neuro-mood', image: '/images/lifestyle/focus-discipline.png' },
      ],
    },
  },
  {
    id: 'home.featured',
    page: 'Homepage',
    path: '/',
    title: 'Featured products heading',
    description: 'The heading over the featured product cards. Which products show is set with “Featured on homepage” on each product.',
    fields: [
      { key: 'heading', label: 'Heading', kind: 'text', max: 60 },
      { key: 'subheading', label: 'Line under the heading', kind: 'text', max: 120, optional: true },
    ],
    defaults: { heading: 'Featured Compounds', subheading: 'Our most popular research peptides' },
  },
  {
    id: 'home.quality',
    page: 'Homepage',
    path: '/',
    title: 'Quality banner',
    description: 'The wide lab photo with the purity figure.',
    fields: [
      { key: 'image', label: 'Photo', kind: 'image' },
      { key: 'kicker', label: 'Small label', kind: 'text', max: 40, optional: true },
      { key: 'statValue', label: 'Figure (counts up)', kind: 'text', max: 6, hint: 'A whole number, e.g. 98. Leave empty to show the heading only.', optional: true },
      { key: 'statSuffix', label: 'After the figure', kind: 'text', max: 6, optional: true },
      { key: 'heading', label: 'Heading', kind: 'text', max: 60 },
      { key: 'body', label: 'Text', kind: 'textarea', max: 300 },
      { key: 'buttonLabel', label: 'Button', kind: 'text', max: 30, optional: true },
      { key: 'buttonHref', label: 'Button goes to', kind: 'link', optional: true },
    ],
    defaults: {
      image: '/images/lifestyle/lab-quality.png',
      kicker: 'Quality Guarantee',
      statValue: '98',
      statSuffix: '%+',
      heading: 'Purity Standard',
      body: 'Every vial is third-party tested. Certificate of Analysis available on request. No exceptions.',
      buttonLabel: 'Our Standards',
      buttonHref: '/peptides-safety',
    },
  },
  {
    id: 'home.cta',
    page: 'Homepage',
    path: '/',
    title: 'Membership call to action',
    description: 'The glowing box at the bottom of the homepage.',
    fields: [
      { key: 'heading', label: 'Heading', kind: 'text', max: 60 },
      { key: 'body', label: 'Text', kind: 'textarea', max: 300 },
      { key: 'note', label: 'Accent line', kind: 'text', max: 120, optional: true },
      { key: 'primaryLabel', label: 'Main button', kind: 'text', max: 30 },
      { key: 'primaryHref', label: 'Main button goes to', kind: 'link' },
      { key: 'secondaryLabel', label: 'Second button', kind: 'text', max: 30, optional: true },
      { key: 'secondaryHref', label: 'Second button goes to', kind: 'link', optional: true },
    ],
    defaults: {
      heading: 'Vitalize Your Project',
      body: "Pay less. Get more. Every month. Members get early access, exclusive pricing, and compounds you won't find anywhere else.",
      note: 'Pay by Zelle — your membership activates as soon as funds clear.',
      primaryLabel: 'Join The Membership',
      primaryHref: '/membership',
      secondaryLabel: 'Become an Affiliate',
      secondaryHref: '/affiliate',
    },
  },

  /* ───────────── Every page ───────────── */
  {
    id: 'site.announcement',
    page: 'Every page',
    path: '/',
    title: 'Announcement bar',
    description:
      'A thin bar under the menu on every store page. Leave the text empty to hide it. (A live promotion’s banner text from Membership & promos shows as well.)',
    fields: [
      { key: 'text', label: 'Text', kind: 'text', max: 160, optional: true },
      { key: 'linkLabel', label: 'Link text', kind: 'text', max: 30, optional: true },
      { key: 'linkHref', label: 'Link goes to', kind: 'link', optional: true },
    ],
    defaults: { text: '', linkLabel: '', linkHref: '' },
  },
  {
    id: 'site.footer',
    page: 'Every page',
    path: '/',
    title: 'Footer',
    description: 'The newsletter band and short lines in the footer. The Research Use Only disclaimer stays fixed.',
    fields: [
      { key: 'newsletterHeading', label: 'Newsletter heading', kind: 'text', max: 60 },
      { key: 'newsletterBody', label: 'Newsletter text', kind: 'textarea', max: 200 },
      { key: 'tagline', label: 'Line under the logo', kind: 'textarea', max: 200 },
      { key: 'bottomRight', label: 'Bottom-right line', kind: 'text', max: 100, optional: true },
    ],
    defaults: {
      newsletterHeading: 'Stay in the loop',
      newsletterBody: 'Research updates, product drops, and members-only perks. No spam — unsubscribe anytime.',
      tagline: 'Premium quality research compounds sourced and fulfilled with complete data privacy.',
      bottomRight: 'Private infrastructure. No third-party data sharing.',
    },
  },
  {
    id: 'site.exitIntent',
    page: 'Every page',
    path: '/',
    title: 'Newsletter pop-up',
    description: 'The sign-up box shown once per visitor (every 30 days) when they move to leave the site.',
    fields: [
      { key: 'enabled', label: 'Show the pop-up', kind: 'select', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] },
      { key: 'heading', label: 'Heading', kind: 'text', max: 60 },
      { key: 'body', label: 'Text', kind: 'textarea', max: 240 },
      { key: 'button', label: 'Button', kind: 'text', max: 30 },
      { key: 'footnote', label: 'Small print', kind: 'text', max: 100, optional: true },
      { key: 'doneHeading', label: 'After signing up: heading', kind: 'text', max: 60 },
      { key: 'doneBody', label: 'After signing up: text', kind: 'textarea', max: 240 },
    ],
    defaults: {
      enabled: 'on',
      heading: "Don't miss launch day",
      body: 'Drop a line and we\'ll email you the moment ordering opens — plus member-only pricing on your first stack.',
      button: 'Notify me',
      footnote: 'No spam, unsubscribe anytime.',
      doneHeading: "You're on the list",
      doneBody: "Check your inbox for a confirmation link. We'll let you know the second drop-shipping is live.",
    },
  },
  {
    id: 'site.navMenu',
    page: 'Every page',
    path: '/',
    title: 'Top menu',
    description:
      'The links in the menu bar. Links with the same group make a dropdown; a link with no group sits on the bar itself. Order here is the order on the site. The link “@categories” stands for the shop’s categories.',
    fields: [{ key: 'items', label: 'Links', kind: 'menu', maxItems: 40, withAccent: true }],
    defaults: {
      items: [
        { label: 'All Products', href: '/products', group: 'Shop' },
        { label: 'Stacks', href: '/stacks', group: 'Shop' },
        { label: 'Categories', href: '@categories', group: 'Shop' },
        { label: 'The Biological Blueprint', href: '/what-are-peptides', group: 'Learn' },
        { label: 'How Peptides Work', href: '/how-peptides-work', group: 'Learn' },
        { label: 'Research Applications', href: '/peptides-benefits', group: 'Learn' },
        { label: 'Safety & Quality', href: '/peptides-safety', group: 'Learn' },
        { label: 'Research Hygiene', href: '/learn/research-hygiene', group: 'Learn' },
        { label: 'Legality', href: '/peptides-legality', group: 'Learn' },
        { label: 'Membership', href: '/membership', group: '', accent: true },
        { label: 'Blog', href: '/blog', group: '' },
        { label: 'About', href: '/about', group: '' },
      ],
    },
  },
  {
    id: 'site.footerMenu',
    page: 'Every page',
    path: '/',
    title: 'Footer links',
    description: 'The link columns in the footer. The group is the column heading. “@categories” stands for the shop’s categories.',
    fields: [{ key: 'items', label: 'Links', kind: 'menu', maxItems: 60 }],
    defaults: {
      items: [
        { label: 'All Products', href: '/products', group: 'Shop' },
        { label: 'Stacks', href: '/stacks', group: 'Shop' },
        { label: 'Categories', href: '@categories', group: 'Shop' },
        { label: 'What Are Peptides', href: '/what-are-peptides', group: 'Learn' },
        { label: 'How They Work', href: '/how-peptides-work', group: 'Learn' },
        { label: 'Safety & Quality', href: '/peptides-safety', group: 'Learn' },
        { label: 'Research Hygiene', href: '/learn/research-hygiene', group: 'Learn' },
        { label: 'Blog', href: '/blog', group: 'Learn' },
        { label: 'About', href: '/about', group: 'Company' },
        { label: 'Research', href: '/research', group: 'Company' },
        { label: 'Certificates of Analysis', href: '/coa', group: 'Company' },
        { label: 'FAQ', href: '/faq', group: 'Company' },
        { label: 'Contact', href: '/contact', group: 'Company' },
        { label: 'Track Your Order', href: '/track', group: 'Company' },
        { label: 'Shipping Policy', href: '/shipping', group: 'Company' },
        { label: 'Affiliates', href: '/affiliate', group: 'Company' },
        { label: 'Wholesale', href: '/wholesale', group: 'Company' },
        { label: 'Privacy Policy', href: '/privacy', group: 'Company' },
        { label: 'Terms of Service', href: '/terms', group: 'Company' },
      ],
    },
  },
  ...INFO_BLOCKS,
  ...LEARN_BLOCKS,
]

export const CONTENT_BLOCK_IDS = CONTENT_BLOCKS.map((b) => b.id)
export type ContentBlockId = (typeof CONTENT_BLOCKS)[number]['id']

export function contentBlock(id: string): ContentBlock | undefined {
  return CONTENT_BLOCKS.find((b) => b.id === id)
}

/** The site_settings key a block's edits are stored under. */
export const contentKey = (id: string) => `content:${id}`

const LINK_RE = /^(\/(?!\/)[^\s]*|https:\/\/[^\s]+)$/
/** A link the store may render: a same-site path or an https:// URL. */
export function validLink(v: string): boolean {
  return LINK_RE.test(v) && v.length <= 300
}

/**
 * Rich-text markup for article sections and answers (rendered by
 * components/store/rich-text): a blank line starts a paragraph, lines starting
 * "- " are a bullet list, **bold**, and [link text](/path or https://…).
 */
export const RICH_LINK_RE = /\[([^\]]+)\]\(([^)\s]+)\)/g

/** The first link target in `text` that is not allowed, or null. */
export function badRichLink(text: string): string | null {
  for (const m of text.matchAll(RICH_LINK_RE)) if (!validLink(m[2])) return m[2]
  return null
}

/** Fill `{token}`s from `vars`; unknown tokens are left as written. */
export function fillTokens(text: string, vars: Record<string, string>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (m, k: string) => (k in vars ? vars[k] : m))
}

/**
 * Check and clean an edit of one block. Returns the full set of values
 * (defaults for any field not sent) or an error naming the field.
 */
export function cleanContent(block: ContentBlock, input: unknown): { ok: true; values: ContentValues } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Send the block’s fields as an object.' }
  const raw = input as Record<string, unknown>
  const known = new Set(block.fields.map((f) => f.key))
  const extra = Object.keys(raw).filter((k) => !known.has(k))
  if (extra.length) return { ok: false, error: `Not a field of this block: ${extra.join(', ')}` }
  const out: ContentValues = {}
  for (const f of block.fields) {
    const v = raw[f.key]
    if (v === undefined) {
      out[f.key] = block.defaults[f.key]
      continue
    }
    const name = f.label
    switch (f.kind) {
      case 'text':
      case 'textarea': {
        if (typeof v !== 'string') return { ok: false, error: `${name}: must be text.` }
        const t = f.kind === 'text' ? v.replace(/\s+/g, ' ').trim() : v.replace(/\r\n/g, '\n').trim()
        if (!t && !f.optional) return { ok: false, error: `${name}: cannot be empty.` }
        if (t.length > f.max) return { ok: false, error: `${name}: at most ${f.max} characters.` }
        out[f.key] = t
        break
      }
      case 'link':
      case 'image': {
        if (typeof v !== 'string') return { ok: false, error: `${name}: must be text.` }
        const t = v.trim()
        if (!t && !f.optional) return { ok: false, error: `${name}: cannot be empty.` }
        if (t && !validLink(t)) return { ok: false, error: `${name}: use a path on this site (starting with /) or an https:// address.` }
        out[f.key] = t
        break
      }
      case 'select': {
        if (typeof v !== 'string' || !f.options.some((o) => o.value === v)) return { ok: false, error: `${name}: pick one of the options.` }
        out[f.key] = v
        break
      }
      case 'list': {
        if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) return { ok: false, error: `${name}: must be a list of lines.` }
        const lines = (v as string[]).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
        if (lines.length > f.maxItems) return { ok: false, error: `${name}: at most ${f.maxItems} items.` }
        const long = lines.find((x) => x.length > f.itemMax)
        if (long) return { ok: false, error: `${name}: each item at most ${f.itemMax} characters (“${long.slice(0, 30)}…”).` }
        out[f.key] = lines
        break
      }
      case 'qa': {
        if (!Array.isArray(v)) return { ok: false, error: `${name}: must be a list of questions.` }
        const items: ContentQA[] = []
        for (const [i, c] of (v as unknown[]).entries()) {
          if (!c || typeof c !== 'object') return { ok: false, error: `${name}: question ${i + 1} is not valid.` }
          const r = c as Record<string, unknown>
          const one = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')
          const item: ContentQA = { group: one(r.group), q: one(r.q), a: typeof r.a === 'string' ? r.a.replace(/\r\n/g, '\n').trim() : '' }
          if (!item.q && !item.a) continue
          if (!item.q || !item.a) return { ok: false, error: `${name}: question ${i + 1} needs both a question and an answer.` }
          if (item.group.length > 60) return { ok: false, error: `${name}: question ${i + 1} group heading at most 60 characters.` }
          if (item.q.length > f.qMax) return { ok: false, error: `${name}: question ${i + 1} at most ${f.qMax} characters.` }
          if (item.a.length > f.aMax) return { ok: false, error: `${name}: answer ${i + 1} at most ${f.aMax} characters.` }
          const bad = badRichLink(item.a)
          if (bad) return { ok: false, error: `${name}: answer ${i + 1} has a link that is not a site path or https:// address (${bad}).` }
          items.push(item)
        }
        if (items.length > f.maxItems) return { ok: false, error: `${name}: at most ${f.maxItems} questions.` }
        out[f.key] = items
        break
      }
      case 'menu': {
        if (!Array.isArray(v)) return { ok: false, error: `${name}: must be a list of links.` }
        const items: ContentMenuItem[] = []
        for (const [i, c] of (v as unknown[]).entries()) {
          if (!c || typeof c !== 'object') return { ok: false, error: `${name}: link ${i + 1} is not valid.` }
          const r = c as Record<string, unknown>
          const one = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')
          const item: ContentMenuItem = { label: one(r.label), href: one(r.href), group: one(r.group) }
          if (!item.label && !item.href) continue
          if (item.href !== MENU_CATEGORIES && !item.label) return { ok: false, error: `${name}: link ${i + 1} needs a label.` }
          if (item.label.length > 40) return { ok: false, error: `${name}: link ${i + 1} label at most 40 characters.` }
          if (item.group.length > 30) return { ok: false, error: `${name}: link ${i + 1} group at most 30 characters.` }
          if (item.href !== MENU_CATEGORIES && !validLink(item.href)) {
            return { ok: false, error: `${name}: link ${i + 1} must go to a path on this site (starting with /) or an https:// address.` }
          }
          if (r.hidden === true) item.hidden = true
          if (f.withAccent && r.accent === true) item.accent = true
          items.push(item)
        }
        if (items.length > f.maxItems) return { ok: false, error: `${name}: at most ${f.maxItems} links.` }
        out[f.key] = items
        break
      }
      case 'sections': {
        if (!Array.isArray(v)) return { ok: false, error: `${name}: must be a list of sections.` }
        const items: ContentSection[] = []
        for (const [i, c] of (v as unknown[]).entries()) {
          if (!c || typeof c !== 'object') return { ok: false, error: `${name}: section ${i + 1} is not valid.` }
          const r = c as Record<string, unknown>
          const item: ContentSection = {
            heading: typeof r.heading === 'string' ? r.heading.replace(/\s+/g, ' ').trim() : '',
            body: typeof r.body === 'string' ? r.body.replace(/\r\n/g, '\n').trim() : '',
          }
          if (!item.heading && !item.body) continue
          if (!item.body) return { ok: false, error: `${name}: section ${i + 1} needs some text.` }
          if (item.heading.length > f.headingMax) return { ok: false, error: `${name}: section ${i + 1} heading at most ${f.headingMax} characters.` }
          if (item.body.length > f.bodyMax) return { ok: false, error: `${name}: section ${i + 1} text at most ${f.bodyMax} characters.` }
          const bad = badRichLink(item.body)
          if (bad) return { ok: false, error: `${name}: section ${i + 1} has a link that is not a site path or https:// address (${bad}).` }
          items.push(item)
        }
        if (items.length > f.maxItems) return { ok: false, error: `${name}: at most ${f.maxItems} sections.` }
        out[f.key] = items
        break
      }
      case 'cards': {
        if (!Array.isArray(v)) return { ok: false, error: `${name}: must be a list of cards.` }
        const cards: ContentCard[] = []
        for (const [i, c] of (v as unknown[]).entries()) {
          if (!c || typeof c !== 'object') return { ok: false, error: `${name}: card ${i + 1} is not valid.` }
          const r = c as Record<string, unknown>
          const s = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')
          const card: ContentCard = { title: s(r.title), desc: s(r.desc) }
          if (!card.title && !card.desc && !s(r.href) && !s(r.image)) continue // a blank row is dropped
          if (!card.title) return { ok: false, error: `${name}: card ${i + 1} needs a title.` }
          if (card.title.length > f.titleMax) return { ok: false, error: `${name}: card ${i + 1} title at most ${f.titleMax} characters.` }
          if (card.desc.length > f.descMax) return { ok: false, error: `${name}: card ${i + 1} text at most ${f.descMax} characters.` }
          if (f.withHref) {
            const href = s(r.href)
            if (!href || !validLink(href)) return { ok: false, error: `${name}: card ${i + 1} needs a link (a path starting with / or an https:// address).` }
            card.href = href
          }
          if (f.withImage) {
            const image = s(r.image)
            if (!image || !validLink(image)) return { ok: false, error: `${name}: card ${i + 1} needs a photo.` }
            card.image = image
          }
          cards.push(card)
        }
        if (cards.length > f.maxItems) return { ok: false, error: `${name}: at most ${f.maxItems} cards.` }
        out[f.key] = cards
        break
      }
    }
  }
  return { ok: true, values: out }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Only the fields that differ from the defaults (what is stored). */
export function contentDiff(block: ContentBlock, values: ContentValues): ContentValues {
  const out: ContentValues = {}
  for (const f of block.fields) if (!same(values[f.key], block.defaults[f.key])) out[f.key] = values[f.key]
  return out
}

/** Stored JSON → the block's values (defaults for anything missing or unreadable). */
export function contentFromStored(block: ContentBlock, stored: string | null | undefined): ContentValues {
  if (!stored) return { ...block.defaults }
  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return { ...block.defaults }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...block.defaults }
  const p = parsed as Record<string, unknown>
  const out: ContentValues = { ...block.defaults }
  for (const f of block.fields) {
    if (!(f.key in p)) continue
    // Re-check stored values so a hand-edited row can never break a page.
    const one = cleanContent({ ...block, fields: [f] }, { [f.key]: p[f.key] })
    if (one.ok) out[f.key] = one.values[f.key]
  }
  return out
}

/** Typed readers for page code. */
export const str = (v: ContentValues, k: string): string => (typeof v[k] === 'string' ? (v[k] as string) : '')
export const list = (v: ContentValues, k: string): string[] =>
  Array.isArray(v[k]) && (v[k] as unknown[]).every((x) => typeof x === 'string') ? (v[k] as string[]) : []
export const cards = (v: ContentValues, k: string): ContentCard[] =>
  Array.isArray(v[k]) && (v[k] as unknown[]).every((x) => x && typeof x === 'object') ? (v[k] as ContentCard[]) : []

/** The page-copy blocks the membership page reads (admin: /admin/content → Membership page). */
export const MEMBERSHIP_BLOCKS = ['membership.hero', 'membership.plans', 'membership.supplies', 'membership.perks', 'membership.bottom'] as const
export type MembershipContent = Record<(typeof MEMBERSHIP_BLOCKS)[number], ContentValues>

/** The shipped membership copy, for callers that pass no content. */
export function defaultMembershipContent(): MembershipContent {
  return Object.fromEntries(MEMBERSHIP_BLOCKS.map((id) => [id, { ...contentBlock(id)!.defaults }])) as MembershipContent
}
export const qaList = (v: ContentValues, k: string): ContentQA[] =>
  Array.isArray(v[k]) ? (v[k] as unknown[]).filter((x): x is ContentQA => !!x && typeof x === 'object' && 'q' in x) : []
export const sectionList = (v: ContentValues, k: string): ContentSection[] =>
  Array.isArray(v[k]) ? (v[k] as unknown[]).filter((x): x is ContentSection => !!x && typeof x === 'object' && 'body' in x) : []
export const menuList = (v: ContentValues, k: string): ContentMenuItem[] =>
  Array.isArray(v[k]) ? (v[k] as unknown[]).filter((x): x is ContentMenuItem => !!x && typeof x === 'object' && 'href' in x) : []

/** Visible links grouped in order of first appearance: [{ group, items }] ('' = links of their own). */
export function menuGroups(items: ContentMenuItem[]): Array<{ group: string; items: ContentMenuItem[] }> {
  const out: Array<{ group: string; items: ContentMenuItem[] }> = []
  for (const it of items) {
    if (it.hidden) continue
    // Each ungrouped link is its own entry (so its place in the order is kept).
    const g = it.group ? out.find((x) => x.group === it.group) : undefined
    if (g) g.items.push(it)
    else out.push({ group: it.group, items: [it] })
  }
  return out
}
