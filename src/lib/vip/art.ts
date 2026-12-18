import type { StaticImageData } from 'next/image'
import type { VipArticleCategory, VipChallengeMetric } from '@prisma/client'
import landingHero from '@/components/vip/art/landing-hero.webp'
import landingLibrary from '@/components/vip/art/landing-library.webp'
import landingLive from '@/components/vip/art/landing-live.webp'
import landingCommunity from '@/components/vip/art/landing-community.webp'
import landingRewards from '@/components/vip/art/landing-rewards.webp'
import landingFitness from '@/components/vip/art/landing-fitness.webp'
import hdrDashboard from '@/components/vip/art/hdr-dashboard.webp'
import hdrEvents from '@/components/vip/art/hdr-events.webp'
import hdrClassroom from '@/components/vip/art/hdr-classroom.webp'
import hdrFitness from '@/components/vip/art/hdr-fitness.webp'
import hdrPrograms from '@/components/vip/art/hdr-programs.webp'
import hdrChallenges from '@/components/vip/art/hdr-challenges.webp'
import hdrLifestyle from '@/components/vip/art/hdr-lifestyle.webp'
import hdrHealth from '@/components/vip/art/hdr-health.webp'
import hdrRewards from '@/components/vip/art/hdr-rewards.webp'
import hdrMembers from '@/components/vip/art/hdr-members.webp'
import hdrSignin from '@/components/vip/art/hdr-signin.webp'
import hdrLibrary from '@/components/vip/art/hdr-library.webp'
import courseOrientation from '@/components/vip/art/course-orientation.webp'
import courseFoundations from '@/components/vip/art/course-foundations.webp'
import courseReset from '@/components/vip/art/course-reset.webp'
import eventQa from '@/components/vip/art/event-qa.webp'
import eventKickoff from '@/components/vip/art/event-kickoff.webp'
import eventRoundtable from '@/components/vip/art/event-roundtable.webp'
import lifeNutrition from '@/components/vip/art/life-nutrition.webp'
import lifeRecovery from '@/components/vip/art/life-recovery.webp'
import lifeMindset from '@/components/vip/art/life-mindset.webp'
import lifeSleep from '@/components/vip/art/life-sleep.webp'
import lifeConditioning from '@/components/vip/art/life-conditioning.webp'
import { LIBRARY_ART, PEPTIDE_ART, artForCategory, artForPeptide } from '@/components/vip/peptides/art'

/**
 * Clubhouse artwork (src/components/vip/art). Every image is a static import:
 * the .vip host 404s everything under public/ (src/lib/vip/host.ts), while
 * static imports are emitted under /_next/static and get a blurDataURL for
 * next/image's placeholder="blur".
 *
 * Every entry carries descriptive alt text. Components use alt="" only where
 * the picture is pure backdrop (a banner behind a page heading, or a thumbnail
 * inside a link whose text already names the thing).
 */
export interface Art {
  src: StaticImageData
  alt: string
}

const a = (src: StaticImageData, alt: string): Art => ({ src, alt })

// The library's own pictures (its banner, research-area tiles and entry art)
// are declared in components/vip/peptides/art.ts — the one clubhouse surface
// the copy guard lets name compounds — and merged in here.

export const ART = {
  'landing-hero': a(landingHero, 'Members talking around a table in a softly lit lounge above the city at night'),
  'landing-library': a(landingLibrary, 'An open notebook and fountain pen under a brass desk lamp, with lab glassware on the shelf behind'),
  'landing-live': a(landingLive, 'A laptop showing a live video call with a grid of members, a coffee cup beside it'),
  'landing-community': a(landingCommunity, 'Two members laughing as they walk out of the gym, towels over their shoulders'),
  'landing-rewards': a(landingRewards, 'A black membership card with a gold edge resting on dark slate'),
  'landing-fitness': a(landingFitness, 'A runner tying his shoe on a wet track at dusk while another runs on ahead'),

  'hdr-dashboard': a(hdrDashboard, 'A quiet desk in morning light with a tablet, a glass of water and a plant'),
  'hdr-events': a(hdrEvents, 'Two leather armchairs under a spotlight on an empty stage'),
  'hdr-classroom': a(hdrClassroom, 'A study desk with a laptop, an open notebook and a brass lamp in front of full bookshelves'),
  'hdr-fitness': a(hdrFitness, 'A dark, warmly lit private gym with dumbbell racks and a rowing machine'),
  'hdr-programs': a(hdrPrograms, 'An athlete holding a deep barbell squat in a dark gym'),
  'hdr-challenges': a(hdrChallenges, 'Trail runners climbing a forest ridge toward the sunrise'),
  'hdr-lifestyle': a(hdrLifestyle, 'A bowl of greens, berries, avocado and soft-boiled eggs on a dark stone counter'),
  'hdr-health': a(hdrHealth, 'A smartwatch showing a heart-rate wave beside a closed journal'),
  'hdr-rewards': a(hdrRewards, 'A navy gift box tied with gold ribbon on dark velvet'),
  'hdr-members': a(hdrMembers, 'Members chatting on a rooftop terrace under string lights at night'),
  'hdr-signin': a(hdrSignin, 'A heavy front door standing open, warm light spilling onto a cobbled street'),
  'hdr-library': a(hdrLibrary, 'A wood-panelled reading room with framed paintings and lit bookshelves'),

  'course-orientation': a(courseOrientation, 'A leather armchair, reading lamp and coffee in the corner of a panelled clubroom'),
  'course-foundations': a(courseFoundations, 'Three panels: a made bed, a pair of running shoes and a balanced plate of food'),
  'course-reset': a(courseReset, 'Two athletes resting between sets beside a loaded barbell, a training calendar on the wall'),

  'event-qa': a(eventQa, 'A studio microphone on a boom arm against a dark acoustic wall'),
  'event-kickoff': a(eventKickoff, 'New members shaking hands at a warm, busy evening reception'),
  'event-roundtable': a(eventRoundtable, 'A round table set with notebooks and water glasses in a small, dark meeting room'),

  'life-nutrition': a(lifeNutrition, 'Salmon, leafy greens, berries, avocado, nuts and seeds laid out on dark slate'),
  'life-recovery': a(lifeRecovery, 'A woman stretching on a mat beside a foam roller in a dim studio'),
  'life-mindset': a(lifeMindset, 'A person sitting cross-legged by a tall window, looking out over the city at dawn'),
  'life-sleep': a(lifeSleep, 'A calm bedroom at night with navy linen and a small bedside lamp'),
  'life-conditioning': a(lifeConditioning, 'An athlete swinging a kettlebell on a rooftop at sunset'),
  ...LIBRARY_ART,
} as const satisfies Record<string, Art>

export type ArtKey = keyof typeof ART

export const art = (key: ArtKey): Art => ART[key]

// ── Library ──────────────────────────────────────────────────────────────────
// artForCategory(category) and artForPeptide(slug, category) live with the
// library art (see above); re-exported here so callers have one manifest.

export { PEPTIDE_ART, artForCategory, artForPeptide }

// ── Academy ──────────────────────────────────────────────────────────────────

const COURSE_BY_SLUG: Record<string, ArtKey> = {
  'clubhouse-orientation': 'course-orientation',
  foundations: 'course-foundations',
  'performance-reset': 'course-reset',
}

const COURSE_KEYWORDS: Array<[RegExp, ArtKey]> = [
  [/orientation|welcome|getting started/i, 'course-orientation'],
  [/foundations/i, 'course-foundations'],
  [/reset|12-week/i, 'course-reset'],
  [/research|study|studies|certificate of analysis|purity/i, 'hdr-library'],
  [/sleep/i, 'life-sleep'],
  [/nutrition|fuel|food|recipe/i, 'life-nutrition'],
  [/recovery|mobility/i, 'life-recovery'],
  [/mindset|stress|focus|habit/i, 'life-mindset'],
  [/conditioning|cardio|endurance/i, 'life-conditioning'],
  [/strength|training|performance|program/i, 'hdr-programs'],
]

function byKeywords(text: string, table: Array<[RegExp, ArtKey]>): ArtKey | null {
  for (const [re, key] of table) if (re.test(text)) return key
  return null
}

/** Course artwork by slug, then title keywords; the Academy banner otherwise. */
export function artForCourse(course: { slug?: string | null; title?: string | null }): Art {
  const bySlug = course.slug ? COURSE_BY_SLUG[course.slug] : undefined
  return ART[bySlug ?? byKeywords(course.title ?? '', COURSE_KEYWORDS) ?? 'hdr-classroom']
}

// ── Events ───────────────────────────────────────────────────────────────────

/** Event artwork by title (the three monthly series), then kind; the Events banner otherwise. */
export function artForEvent(event: { title?: string | null; kind?: string | null }): Art {
  const title = event.title ?? ''
  if (/q\s*&\s*a|\bama\b|ask (me|the)/i.test(title)) return ART['event-qa']
  if (/kick-?off|welcome|new member/i.test(title)) return ART['event-kickoff']
  if (/roundtable|round table|hot-?seat|office hours/i.test(title)) return ART['event-roundtable']
  switch (event.kind) {
    case 'AMA':
      return ART['event-qa']
    case 'WORKSHOP':
    case 'OFFICE_HOURS':
      return ART['event-roundtable']
    case 'CLASS':
      return ART['hdr-fitness']
    default:
      return ART['hdr-events']
  }
}

// ── Fitness hub ──────────────────────────────────────────────────────────────

const FITNESS_KEYWORDS: Array<[RegExp, ArtKey]> = [
  [/sleep/i, 'life-sleep'],
  [/nutrition|fuel|protein|recipe|meal/i, 'life-nutrition'],
  [/recovery|mobility|stretch|deload/i, 'life-recovery'],
  [/mindset|stress|breath|meditat|focus/i, 'life-mindset'],
  [/conditioning|cardio|hiit|engine|endurance|kettlebell/i, 'life-conditioning'],
]

/** Training pictures a program or challenge with no keyword match draws from (stable per slug). */
const PROGRAM_POOL: ArtKey[] = ['hdr-programs', 'course-reset', 'life-conditioning', 'landing-fitness', 'hdr-fitness']
const CHALLENGE_POOL: ArtKey[] = ['hdr-challenges', 'landing-fitness', 'life-conditioning', 'landing-community']

/** Same seed → same picture, so a card never changes between visits. */
function pick(seed: string, pool: ArtKey[]): Art {
  let h = 0
  for (const ch of seed) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0
  return ART[pool[Math.abs(h) % pool.length]]
}

/**
 * Program artwork from its title; else one of the training pictures, chosen
 * by slug so a list of programs doesn't repeat the Programs banner on every card.
 */
export function artForProgram(program: { slug?: string | null; title?: string | null }): Art {
  const k = byKeywords(program.title ?? '', FITNESS_KEYWORDS)
  if (k) return ART[k]
  const seed = program.slug || program.title
  return seed ? pick(seed, PROGRAM_POOL) : ART['hdr-programs']
}

/** Challenge artwork from its title, then its metric; else a training picture chosen by slug. */
export function artForChallenge(challenge: { slug?: string | null; title?: string | null; metric?: VipChallengeMetric | null }): Art {
  const k = byKeywords(challenge.title ?? '', FITNESS_KEYWORDS)
  if (k) return ART[k]
  if (challenge.metric === 'WORKOUTS') return ART['hdr-programs']
  const seed = challenge.slug || challenge.title
  return seed ? pick(seed, CHALLENGE_POOL) : ART['hdr-challenges']
}

const ARTICLE_ART: Record<VipArticleCategory, ArtKey> = {
  NUTRITION: 'life-nutrition',
  RECIPES: 'hdr-lifestyle',
  RECOVERY: 'life-recovery',
  SLEEP: 'life-sleep',
  MINDSET: 'life-mindset',
}

/** Lifestyle guide artwork by category; the Lifestyle banner otherwise. */
export function artForArticle(article: { category?: VipArticleCategory | null }): Art {
  return ART[(article.category && ARTICLE_ART[article.category]) || 'hdr-lifestyle']
}
