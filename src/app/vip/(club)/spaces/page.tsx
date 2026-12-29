import Link from 'next/link'
import { Lock, Megaphone, Shield, Users } from 'lucide-react'
import { requireVipPage } from '@/lib/vip/page-gate'
import { listSpaceCards } from '@/lib/vip/spaces'
import { SpaceJoinButton } from '@/components/vip/spaces'
import { EmptyState, PageHeader, TierBadge } from '@/components/vip/ui'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Spaces' }

/** Every space: the ones you're in first, then the rest. */
export default async function SpacesPage() {
  const viewer = await requireVipPage('community')
  const spaces = await listSpaceCards(viewer)
  const mine = spaces.filter((s) => s.myStatus === 'ACTIVE')
  const rest = spaces.filter((s) => s.myStatus !== 'ACTIVE')

  const Card = ({ s }: { s: (typeof spaces)[number] }) => (
    <li className="vip-surface vip-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <Link href={`/spaces/${s.slug}`} className="vip-focus inline-flex items-center gap-2 rounded font-semibold hover:underline">
          # {s.name}
          {s.visibility === 'PRIVATE' && <Lock className="h-3.5 w-3.5 text-amber-200" aria-label="Private" />}
          {s.adminOnly && <Megaphone className="h-3.5 w-3.5 text-brand-200" aria-label="Team posts only" />}
          {s.minTier && s.minTier !== 'CLUB' && <TierBadge tier={s.minTier} />}
        </Link>
        {s.description && <p className="mt-0.5 line-clamp-2 text-sm text-white/60">{s.description}</p>}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-white/50">
          <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" aria-hidden="true" /> {s.memberCount} member{s.memberCount === 1 ? '' : 's'}</span>
          {s.myRole === 'MODERATOR' && <span className="inline-flex items-center gap-1 text-brand-200"><Shield className="h-3.5 w-3.5" aria-hidden="true" /> You moderate</span>}
          {s.pendingCount > 0 && <Link href={`/spaces/${s.slug}`} className="text-amber-200 hover:underline">{s.pendingCount} waiting to join</Link>}
        </p>
      </div>
      {s.tierLocked && s.minTier ? (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-white/65">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Opens at <TierBadge tier={s.minTier} />
        </span>
      ) : (
        <SpaceJoinButton slug={s.slug} name={s.name} initial={s.myStatus} isPrivate={s.visibility === 'PRIVATE'} size="sm" />
      )}
    </li>
  )

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Spaces" intro="Groups inside the Clubhouse. Join the ones you care about; private spaces open once a moderator lets you in." />
      {spaces.length === 0 ? (
        <EmptyState title="No spaces yet">Posts live in the main feed. Spaces the team adds show up here.</EmptyState>
      ) : (
        <div className="space-y-6">
          {mine.length > 0 && (
            <section aria-labelledby="mine-h">
              <h2 id="mine-h" className="mb-2 text-sm font-semibold text-white/85">Your spaces</h2>
              <ul className="space-y-2">{mine.map((s) => <Card key={s.id} s={s} />)}</ul>
            </section>
          )}
          {rest.length > 0 && (
            <section aria-labelledby="rest-h">
              <h2 id="rest-h" className="mb-2 text-sm font-semibold text-white/85">{mine.length ? 'More spaces' : 'All spaces'}</h2>
              <ul className="space-y-2">{rest.map((s) => <Card key={s.id} s={s} />)}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
