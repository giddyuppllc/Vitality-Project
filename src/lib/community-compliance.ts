/**
 * Content compliance filter for member-written text on vitalityproject.vip
 * (posts, comments, direct messages, profile fields, group names).
 *
 * The clubhouse is an education and research community and the products are
 * research-use-only, so member text must not turn it into a marketplace or a
 * use-instructions forum. This module holds the TERM LIST the filter matches
 * against. It lives outside src/lib/vip on purpose: the clubhouse copy guard
 * (test/vip/seed-and-copy.test.ts) scans every file there for words that must
 * never be rendered as clubhouse copy, and a blocklist has to contain them.
 * Nothing in this file is rendered except the three NOTICE strings, which
 * carry none of those words.
 *
 * Outcomes:
 *   block  — refused with a NOTICE; the member edits and tries again.
 *   review — published, and an automatic flag goes to the moderation queue
 *            (posts and comments only; private messages are never flagged by
 *            the machine, so the team never gains access to a conversation
 *            without a member's report).
 *   allow
 */

// CUSTOM = a term from the team's own list (/admin/vip/filters, lib/vip/filters.ts).
export type ComplianceCategory = 'SELLING' | 'USE_ADVICE' | 'OFF_PLATFORM' | 'MEDICAL_CLAIM' | 'CUSTOM'

export interface ComplianceResult {
  action: 'allow' | 'block' | 'review'
  category?: ComplianceCategory
  /** Member-facing explanation (block) — never echoes the matched text. */
  message?: string
  /** What matched (for the moderation queue, never shown to the member). */
  matched?: string
}

export const COMPLIANCE_NOTICE: Record<'SELLING' | 'USE_ADVICE' | 'OFF_PLATFORM' | 'CUSTOM', string> = {
  CUSTOM: 'That includes a word or phrase the team has asked members not to use here. Please edit and try again.',
  SELLING:
    'The Clubhouse isn’t a marketplace. Buying, selling, prices, payment handles and discount codes aren’t allowed here. Please edit and try again.',
  USE_ADVICE:
    'The Clubhouse is for education and research discussion. Amounts, schedules and how-to-use details aren’t allowed here. Please edit and try again.',
  OFF_PLATFORM:
    'Please keep conversations inside the Clubhouse. Links or invitations to outside chat apps aren’t allowed.',
}

/** Undo common obfuscation: leetspeak, zero-width characters, s p a c e d letters. */
export function normaliseForScan(text: string): string {
  let t = text.normalize('NFKC').replace(/[​-‍⁠﻿­]/g, '').toLowerCase()
  // "d o s e" / "v.e.n.m.o" → "dose" / "venmo" (runs of 3+ single letters split by one separator)
  t = t.replace(/\b(?:[a-z][\s._*-]){2,}[a-z]\b/g, (m) => m.replace(/[\s._*-]/g, ''))
  const leet: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a' }
  // Only inside words (so "5 mg" keeps its number): a digit/@ between letters.
  t = t.replace(/(?<=[a-z])[013457@](?=[a-z])/g, (c) => leet[c] ?? c)
  return t
}

type Rule = { re: RegExp; category: ComplianceCategory; action: 'block' | 'review' }

const N = String.raw`\d+(?:[.,]\d+)?`
const FREQ = String.raw`(?:daily|a day|per day|\/day|twice|x ?\d|times a (?:day|week)|weekly|a week|per week|\/week|eod|e3d|every (?:other )?(?:day|morning|night)|before bed|at night|in the morning|mon(?:day)?[\s/,-]+(?:wed|thu|fri))`

const RULES: Rule[] = [
  // ── Selling / marketplace ────────────────────────────────────────────────
  { category: 'SELLING', action: 'block', re: /\b(?:for sale|selling (?:my|some|extra|a few)|wts|wtb|want to (?:buy|sell)|looking to (?:buy|sell)|price ?list|pricing list|dm (?:me )?for (?:price|prices|pricing|info|a source|source|details)|pm (?:me )?for (?:price|prices|pricing)|hit me up for|i can (?:get|source|supply|ship) (?:you|it|them|some)|got (?:extra|spare)s? for sale|group ?buy|bulk (?:order|pricing|discount)|discreet (?:shipping|packaging)|ships? (?:worldwide|discreetly)|accepting (?:crypto|cash ?app|venmo|zelle|paypal|btc|usdt))\b/ },
  { category: 'SELLING', action: 'block', re: /\b(?:use (?:my )?(?:code|link)|discount code|promo code|coupon code|referral link|affiliate link|my code is)\b/ },
  { category: 'SELLING', action: 'block', re: /\b(?:cash ?app|venmo|zelle|paypal|crypto|btc|usdt)\b[^.\n]{0,40}\b(?:me|pay|send|payment|only|accepted)\b|\bpaypal\.me\/|\bcash\.app\/|\bvenmo\.com\/(?:u\/)?\w/ },
  { category: 'SELLING', action: 'block', re: /(?:\$\s?\d+|\d+\s?(?:usd|dollars|bucks))[^.\n]{0,40}\b(?:each|per (?:vial|kit|box|unit|bottle)|shipped|plus shipping|obo|firm|or best offer)\b/ },
  { category: 'SELLING', action: 'review', re: /\b(?:cash ?app|venmo|zelle|paypal|btc|bitcoin|usdt)\b|(?:^|\s)\$[a-z][a-z0-9_]{2,}\b/ },

  // ── Off-platform contact (the usual route to a sale) ─────────────────────
  { category: 'OFF_PLATFORM', action: 'block', re: /\b(?:t\.me|telegram\.me|wa\.me|chat\.whatsapp\.com|signal\.me|discord\.gg|discord\.com\/invite)\// },
  { category: 'OFF_PLATFORM', action: 'block', re: /\b(?:add|message|text|hmu|contact|find|dm|reach) (?:me )?(?:on|via|at) (?:telegram|whatsapp|signal|wickr|kik|snap(?:chat)?|session|threema|wechat)\b/ },
  { category: 'OFF_PLATFORM', action: 'review', re: /\b(?:telegram|whatsapp|wickr|kik|threema|wechat)\b/ },

  // ── Use instructions: amounts, schedules, administration ─────────────────
  { category: 'USE_ADVICE', action: 'block', re: /\b(?:dos(?:e|es|ed|ing|age|ages)|micro-?dos\w*|titrat\w*|reconstitut\w*|bac(?:teriostatic)? water|insulin (?:syringe|needle|pin)s?|syringes?|slin ?pins?|inject(?:ed|ing|ion|ions|able|ables|s)?|subq|sub-q|sub q|subcutaneous(?:ly)?|intramuscular(?:ly)?|intranasal(?:ly)?|pinning (?:it|daily|twice|every|in|my|\d)|pin (?:it )?(?:daily|twice|every|in the)|draw (?:up|\d))\b/ },
  { category: 'USE_ADVICE', action: 'block', re: new RegExp(String.raw`\b${N}\s?(?:mcg|µg|ug|iu|i\.u\.)(?![a-z])`) },
  { category: 'USE_ADVICE', action: 'block', re: new RegExp(String.raw`\b${N}\s?mg\b[^.\n]{0,40}${FREQ}|${FREQ}[^.\n]{0,40}\b${N}\s?mg\b`) },
  { category: 'USE_ADVICE', action: 'block', re: /\bhow (?:much|many|often|long) (?:should|do|did|would|can) (?:i|you|we|they) (?:take|run|use|stack|cycle|do|start)\b|\b(?:what|which) (?:protocol|stack|amount) (?:should|do|did|would) (?:i|you)\b|\b(?:my|your|the) (?:protocol|stack) (?:is|was|for)\b/ },
  { category: 'USE_ADVICE', action: 'review', re: new RegExp(String.raw`\b${N}\s?(?:mg|ml|cc|units?)\b|\b(?:on cycle|off cycle|pct|blast and cruise|loading phase)\b`) },

  // ── Medical claims (published, flagged for the team) ─────────────────────
  { category: 'MEDICAL_CLAIM', action: 'review', re: /\b(?:cures?d?|curing|treats? (?:my|your|the|disease|illness|cancer|diabetes)|heals? (?:my|your|disease)|instead of (?:my |your )?(?:meds|medication|medicine|doctor)|stop(?:ped)? (?:taking )?(?:my |your )?(?:meds|medication)|reverses? (?:disease|diabetes|aging))\b/ },
]

/**
 * Scan member text. Block rules win over review rules; the first match in
 * each tier decides the category.
 */
export function scanContent(...parts: Array<string | null | undefined>): ComplianceResult {
  const raw = parts.filter(Boolean).join('\n')
  if (!raw.trim()) return { action: 'allow' }
  const variants = [raw.toLowerCase(), normaliseForScan(raw)]
  let review: ComplianceResult | null = null
  for (const rule of [...RULES, ...customRules]) {
    for (const v of variants) {
      const m = rule.re.exec(v)
      if (!m) continue
      if (rule.action === 'block') {
        const category = rule.category as 'SELLING' | 'USE_ADVICE' | 'OFF_PLATFORM' | 'CUSTOM'
        return { action: 'block', category, message: COMPLIANCE_NOTICE[category], matched: m[0].slice(0, 80) }
      }
      review ??= { action: 'review', category: rule.category, matched: m[0].slice(0, 80) }
    }
  }
  return review ?? { action: 'allow' }
}

// ─── The team's own terms ───────────────────────────────────────────────────
// Extra block / review terms the owner keeps on /admin/vip/filters (stored in
// site_settings, loaded by lib/vip/filters.ts). Plain words or phrases,
// matched case-insensitively as whole words on the same normalised text.

let customRules: Rule[] = []

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function customTermRegex(term: string): RegExp {
  const t = term.trim().toLowerCase().replace(/\s+/g, ' ')
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(t).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}])`, 'u')
}

export function setCustomTerms(terms: { block: string[]; review: string[] }): void {
  customRules = [
    ...terms.block.filter(Boolean).map((t) => ({ re: customTermRegex(t), category: 'CUSTOM' as const, action: 'block' as const })),
    ...terms.review.filter(Boolean).map((t) => ({ re: customTermRegex(t), category: 'CUSTOM' as const, action: 'review' as const })),
  ]
}
