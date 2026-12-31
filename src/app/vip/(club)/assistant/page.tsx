import Link from 'next/link'
import { Lock, Sparkles } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { clubhouseState, getConversation, listConversations } from '@/lib/ai/clubhouse'
import { getTierAllowances } from '@/lib/ai/allowance'
import { ASSIGNABLE_TIERS } from '@/lib/ai/config'
import { AssistantChat } from '@/components/vip/ai-assistant'
import { PageHeader, TierBadge } from '@/components/vip/ui'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Assistant' }

const fmt = (n: number) => n.toLocaleString('en-US')

/**
 * The members' AI assistant. Which tiers may use it, its monthly token
 * allowance per tier, its name, prompt and model are all set by the team in
 * admin → AI tools. Member gate, so a member paused from the community still
 * has it.
 */
export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const viewer = await requireVipPage('member')
  const sp = await searchParams
  const [{ assistant, access }, conversations, names, tierAllowances] = await Promise.all([
    clubhouseState(viewer),
    listConversations(viewer.userId),
    getTierLabels(),
    getTierAllowances(),
  ])
  const current = sp.c ? await getConversation(viewer.userId, sp.c) : null
  const a = access.allowance
  // Levels that include the assistant, with their allowance — for the upgrade card.
  const levels = ASSIGNABLE_TIERS.filter((t) => assistant.tiers.includes(t) && (tierAllowances[t].unlimited || tierAllowances[t].monthlyTokens > 0)).map((t) => ({
    tier: t,
    label: names[t],
    tokens: tierAllowances[t].unlimited ? 'unlimited tokens' : `${fmt(tierAllowances[t].monthlyTokens)} tokens a month`,
  }))
  const resets = new Date(a.resetsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })

  const locked = !access.allowed && (access.reason === 'tier' || access.reason === 'no_allowance' || access.reason === 'exhausted')
  const unavailable = !access.allowed && (access.reason === 'disabled' || access.reason === 'not_configured')

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={assistant.name}
        intro="Ask about training, nutrition, recovery and research topics, or where to find something in the Clubhouse. General wellness and education only, not medical advice."
      />

      {unavailable && (
        <div className="vip-surface mb-6 p-5 text-sm text-white/70" data-testid="assistant-unavailable">
          <p className="font-semibold text-white">The assistant is not available right now.</p>
          <p className="mt-1">Your saved conversations are still here. For anything urgent about your membership, use the Team line or reply to any Clubhouse email.</p>
        </div>
      )}

      {locked && (
        <div className="vip-surface-strong mb-6 p-5 text-sm text-white/75" data-testid="assistant-upgrade">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-white">
            {access.reason === 'exhausted' ? <Sparkles className="h-4 w-4 text-brand-300" aria-hidden="true" /> : <Lock className="h-4 w-4 text-amber-200" aria-hidden="true" />}
            {access.reason === 'exhausted' ? `You have used this month’s ${fmt(a.limit ?? 0)} tokens.` : `${assistant.name} is not part of ${names[viewer.accessTier] ?? 'your level'}.`}
          </p>
          <p className="mt-1">
            {access.reason === 'exhausted'
              ? `Your allowance resets on ${resets}.${levels.length ? ' Higher levels include more:' : ''}`
              : levels.length
                ? 'It is included with:'
                : 'Your level and what each one includes are on your membership page.'}
          </p>
          {levels.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {levels.map((l) => (
                <li key={l.tier} className="flex flex-wrap items-center gap-2">
                  <TierBadge tier={l.tier} />
                  <span className="text-white/65">{l.tokens}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/membership" className="vip-focus mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-400">
            See membership levels
          </Link>
        </div>
      )}

      <AssistantChat
        assistant={{ name: assistant.name, avatarUrl: assistant.avatarUrl, greeting: assistant.greeting }}
        allowed={access.allowed}
        initialAllowance={a}
        initialConversations={conversations}
        initialConversation={current}
      />
    </div>
  )
}
