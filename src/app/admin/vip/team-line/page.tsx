import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { listInbox, type InboxFilter } from '@/lib/vip/team-line'
import { getTeamLineSetting } from '@/lib/vip/levels'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const FILTERS: Array<{ key: InboxFilter; label: string }> = [
  { key: 'waiting', label: 'Waiting on the team' },
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
  { key: 'all', label: 'All' },
]

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) + ' UTC'

/** The Team line inbox: members' private conversations with the team (lib/vip/team-line.ts). */
export default async function AdminVipTeamLinePage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  await requireAdminPage()
  const { filter: raw } = await searchParams
  const filter: InboxFilter = raw === 'open' || raw === 'closed' || raw === 'all' ? raw : 'waiting'
  const [threads, names, setting] = await Promise.all([listInbox(filter), getTierLabels(), getTeamLineSetting()])
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="font-semibold">Team line</h2>
      <p className="mt-1 text-sm text-white/40">
        Private conversations members start with the team. Members see every reply as “The Vitality team”; each reply is logged with who wrote it.{' '}
        {setting === 'OFF' ? 'The Team line is off for every level' : `Open to ${names[setting]}${setting === 'PREMIUM' ? '' : ' and up'}`} —{' '}
        <Link href="/admin/vip/levels" className="text-brand-300 hover:underline">change on Levels</Link>.
      </p>
      <nav className="mt-4 flex flex-wrap gap-1" aria-label="Filter">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={f.key === 'waiting' ? '/admin/vip/team-line' : `/admin/vip/team-line?filter=${f.key}`}
            aria-current={filter === f.key ? 'page' : undefined}
            className={cn('rounded-lg px-3 py-1.5 text-sm', filter === f.key ? 'bg-brand-500/20 text-white' : 'text-white/50 hover:text-white')}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      {threads.length === 0 ? (
        <p className="mt-6 text-sm text-white/30">{filter === 'waiting' ? 'Nothing is waiting on the team.' : 'No conversations here.'}</p>
      ) : (
        <ul className="mt-4 divide-y divide-white/5" data-testid="team-line-inbox">
          {threads.map((t) => (
            <li key={t.id}>
              <Link href={`/admin/vip/team-line/${t.id}`} className="block py-3 hover:bg-white/[0.02]">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className={cn('font-medium', t.unread && 'text-white')}>
                    {t.unread && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-brand-400 align-middle" aria-label="Unread" />}
                    {t.subject}
                  </p>
                  <span className="text-xs text-white/40">{when(t.lastMessageAt)}</span>
                </div>
                <p className="text-xs text-white/40">
                  {t.member.displayName} · {t.member.email} · {t.member.tier === 'NONE' ? 'no active membership' : names[t.member.tier as 'CLUB' | 'PLUS' | 'PREMIUM']} · {t.messageCount} message{t.messageCount === 1 ? '' : 's'} ·{' '}
                  {t.status === 'CLOSED' ? 'closed' : t.lastFrom === 'MEMBER' ? 'waiting on the team' : 'answered'}
                </p>
                <p className="mt-1 truncate text-sm text-white/60">{t.preview}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
