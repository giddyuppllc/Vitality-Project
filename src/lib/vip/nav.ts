import type { LucideIcon } from 'lucide-react'
import { Sparkles } from 'lucide-react'
import {
  Apple, BookOpen, Bookmark, CalendarDays, Compass, Crown, Dumbbell, FlaskConical, Gift, Handshake, HeartPulse, Home, Library, MessageCircle, MessageSquareHeart, MessagesSquare,
  PackageCheck, Settings, ShieldCheck, UserRound, Users,
  Clapperboard, Microscope,
  Salad,
} from 'lucide-react'
import { ClipboardList, Video } from 'lucide-react'

/**
 * Clubhouse navigation — ONE data array for the whole shell
 * (components/vip/shell.tsx renders it as the desktop left rail, the mobile
 * bottom tab bar and the mobile "More" sheet).
 *
 * The clubhouse reads as community, education and exploring health and
 * research topics (nothing is sold here), so items are grouped by section:
 * Community · Learn · Explore health · Rewards · Supplies · Account. The
 * desktop rail and the mobile More sheet both show those section headings.
 *
 * Adding a section = adding one line here:
 *   tab: true        → one of the five bottom tabs on mobile (keep it at five)
 *   section          → which heading it sits under (rail + More sheet)
 *   railLabel        → label in the rail / More sheet when it differs from the
 *                      short tab label (the tab "Learn" is "Academy" under the
 *                      Learn heading)
 *   community: true  → hidden from community-suspended members
 *   badge            → which unread counter to show ('notifications' | 'messages';
 *                      the (club) layout fills the counts)
 *   match            → extra path prefixes that light the item up
 *   exclude          → path prefixes owned by another item
 *   public: true     → a public clubhouse page outside the members' shell
 *                      (src/app/vip/<href>, e.g. the research-hygiene guides)
 *   teamLine: true   → shown only when the member's level opens the Team line
 *
 * Every href is a real route; test/vip/events-library-pwa.test.ts checks each
 * one has a page.
 */

export type VipNavBadge = 'notifications' | 'messages'

export type VipNavSection = 'home' | 'community' | 'learn' | 'explore' | 'rewards' | 'supplies' | 'account'

/** Section headings, in rail / More-sheet order. 'home' has no heading. */
export const VIP_NAV_SECTIONS: { key: VipNavSection; label: string | null }[] = [
  { key: 'home', label: null },
  { key: 'community', label: 'Community' },
  { key: 'learn', label: 'Learn' },
  { key: 'explore', label: 'Explore health' },
  { key: 'rewards', label: 'Rewards' },
  { key: 'supplies', label: 'Supplies' },
  { key: 'account', label: 'Account' },
]

export interface VipNavItem {
  key: string
  href: string
  label: string
  /** Rail / More-sheet label when it differs from the (short) tab label. */
  railLabel?: string
  icon: LucideIcon
  section: VipNavSection
  tab?: boolean
  community?: boolean
  badge?: VipNavBadge
  match?: string[]
  /** Path prefixes that belong to another item (e.g. /rewards/partners → Partners). */
  exclude?: string[]
  /** A public page outside the members' shell (src/app/vip/<href>). */
  public?: boolean
  /** One line for the More sheet. */
  hint?: string
  /** Only when the member's level opens the Team line. */
  teamLine?: boolean
}

export const VIP_NAV: VipNavItem[] = [
  // Mobile bottom bar — exactly five tabs (+ "More").
  { key: 'home', href: '/dashboard', label: 'Home', icon: Home, section: 'home', tab: true, match: ['/welcome'] },
  { key: 'community', href: '/feed', label: 'Community', railLabel: 'Feed', icon: MessagesSquare, section: 'community', tab: true, community: true, match: ['/posts', '/tags'] },
  { key: 'learn', href: '/classroom', label: 'Learn', railLabel: 'Academy', icon: BookOpen, section: 'learn', tab: true, match: ['/certificate'] },
  { key: 'fitness', href: '/fitness', label: 'Fitness', icon: Dumbbell, section: 'explore', tab: true, exclude: ['/fitness/health', '/fitness/lifestyle'] },
  { key: 'rewards', href: '/rewards', label: 'Rewards', icon: Gift, section: 'rewards', tab: true, exclude: ['/rewards/partners'] },
  // Everything else: the rail under its section heading + the mobile More sheet.
  { key: 'messages', href: '/messages', label: 'Messages', icon: MessageCircle, section: 'community', community: true, badge: 'messages', hint: 'Private conversations' },
  { key: 'members', href: '/members', label: 'Members', icon: Users, section: 'community', community: true, hint: 'Find people in the Clubhouse' },
  { key: 'events', href: '/events', label: 'Events', icon: CalendarDays, section: 'community', hint: 'Live sessions and recordings' },
  { key: 'discover', href: '/discover', label: 'Discover', icon: Compass, section: 'community', community: true, hint: 'Trending tags and people' },
  { key: 'saved', href: '/saved', label: 'Saved', icon: Bookmark, section: 'community', community: true, hint: 'Posts you bookmarked' },
  { key: 'library', href: '/library', label: 'Library', icon: Library, section: 'learn', hint: 'Guides, PDFs and replays' },
  { key: 'peptides', href: '/peptides', label: 'Peptide library', icon: FlaskConical, section: 'learn', hint: 'Research library and member prices' },
  { key: 'research', href: '/research', label: 'Research topics', icon: Microscope, section: 'learn', hint: 'Explainers on what research is looking at' },
  { key: 'videos', href: '/videos', label: 'Videos', icon: Clapperboard, section: 'learn', hint: 'Explainers and training sessions' },
  { key: 'hygiene', href: '/research-hygiene', label: 'Research hygiene', icon: ShieldCheck, section: 'learn', public: true, hint: 'Clean technique and safe disposal guides' },
  { key: 'health', href: '/fitness/health', label: 'Health', icon: HeartPulse, section: 'explore', hint: 'Check-ins, measurements and photos' },
  { key: 'assistant', href: '/assistant', label: 'Assistant', icon: Sparkles, section: 'explore', hint: 'AI help with training, nutrition and research topics' },
  { key: 'lifestyle', href: '/fitness/lifestyle', label: 'Lifestyle', icon: Apple, section: 'explore', hint: 'Nutrition, recovery, sleep and mindset' },
  { key: 'partners', href: '/rewards/partners', label: 'Partners', icon: Handshake, section: 'rewards', hint: 'Member pricing with participating partners' },
  { key: 'nutrition', href: '/nutrition', label: 'Nutrition', icon: Salad, section: 'explore', hint: 'Your plan, targets and food log' },
  { key: 'coaching', href: '/coaching', label: 'Coaching calls', icon: Video, section: 'explore', exclude: ['/coaching/plan'], hint: 'Book a one-on-one call with a coach' },
  { key: 'training-plan', href: '/coaching/plan', label: 'My training plan', icon: ClipboardList, section: 'explore', hint: 'Your custom program and training intake' },
  { key: 'partners', href: '/rewards/partners', label: 'Partners', icon: Handshake, section: 'rewards', hint: 'Earn and spend points nearby' },
  { key: 'supplies', href: '/supplies', label: 'Supplies', icon: PackageCheck, section: 'supplies', hint: 'Sanitary and research supplies' },
  { key: 'membership', href: '/membership', label: 'My membership', icon: Crown, section: 'account', hint: 'Your level and what it includes' },
  { key: 'team-line', href: '/team-line', label: 'Team line', icon: MessageSquareHeart, section: 'account', teamLine: true, hint: 'A private line to the Vitality team' },
  { key: 'profile', href: '/profile', label: 'Profile', icon: UserRound, section: 'account', hint: 'Your photo, bio and privacy' },
  { key: 'settings', href: '/settings', label: 'Settings', icon: Settings, section: 'account', hint: 'Notifications, app and account' },
]

/** Items grouped under their section headings, in section order (empty sections dropped). */
export function navSections(items: VipNavItem[]): { key: VipNavSection; label: string | null; items: VipNavItem[] }[] {
  return VIP_NAV_SECTIONS.map((s) => ({ ...s, items: items.filter((i) => i.section === s.key) })).filter((s) => s.items.length > 0)
}

export function visibleNav(opts: { suspended: boolean; teamLine?: boolean }): VipNavItem[] {
  return VIP_NAV.filter((n) => !(opts.suspended && n.community) && !(n.teamLine && !opts.teamLine))
}

const under = (pathname: string, p: string) => pathname === p || pathname.startsWith(`${p}/`)

export function isActive(item: Pick<VipNavItem, 'href' | 'match' | 'exclude'>, pathname: string): boolean {
  if (item.exclude?.some((p) => under(pathname, p))) return false
  return [item.href, ...(item.match ?? [])].some((p) => under(pathname, p))
}
