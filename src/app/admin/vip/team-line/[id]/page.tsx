import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { getTierLabels } from '@/lib/tier-benefits'
import { BODY_MAX, getThreadForTeam } from '@/lib/vip/team-line'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'
import { TeamThreadReply } from '@/components/vip/team-line'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) + ' UTC'

/** One Team line conversation for the team: the history (with which admin wrote each reply), reply, close / reopen. */
export default async function AdminVipTeamThreadPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  const [t, names] = await Promise.all([getThreadForTeam(id, { markRead: true }), getTierLabels()])
  if (!t) notFound()
  const E = '/api/admin/vip/team-line'
  return (
    <div className="space-y-5">
      <Link href="/admin/vip/team-line" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Team line
      </Link>
      <div className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{t.subject}</h2>
            <p className="mt-1 text-xs text-white/40">
              <Link href={`/admin/vip/members/${t.member.id}`} className="hover:underline">{t.member.displayName}</Link> · {t.member.email} ·{' '}
              {t.member.tier === 'NONE' ? 'no active membership' : names[t.member.tier as 'CLUB' | 'PLUS' | 'PREMIUM']} · started {when(t.createdAt)} · {t.status === 'CLOSED' ? 'closed' : 'open'}
            </p>
          </div>
          <AdminActionButton endpoint={E} label={t.status === 'CLOSED' ? 'Reopen' : 'Close'} body={{ op: t.status === 'CLOSED' ? 'reopen' : 'close', id: t.id }} />
        </div>
        <ol className="mt-5 space-y-3" data-testid="admin-team-messages">
          {t.messages.map((m) => (
            <li key={m.id} className={cn('rounded-xl p-3 text-sm', m.fromTeam ? 'bg-brand-500/10' : 'bg-white/[0.03]')}>
              <p className="text-xs text-white/45">
                {m.fromTeam ? `Team — ${t.authors[m.id]}` : t.member.displayName} · {when(m.createdAt)}
              </p>
              <p className="mt-1 whitespace-pre-line text-white/85">{m.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-5">
          <TeamThreadReply endpoint={E} extra={{ op: 'reply', id: t.id }} bodyMax={BODY_MAX} label="Reply as the Vitality team" />
        </div>
      </div>
    </div>
  )
}
