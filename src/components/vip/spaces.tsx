'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Check, Clock, Loader2, LogOut, Shield, ShieldOff, UserMinus, UserPlus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Avatar } from './ui'

type Status = 'ACTIVE' | 'PENDING' | null

/** Join / Request to join / Requested / Leave for one space. */
export function SpaceJoinButton({
  slug,
  name,
  initial,
  isPrivate,
  size = 'md',
}: {
  slug: string
  name: string
  initial: Status
  isPrivate: boolean
  size?: 'sm' | 'md'
}) {
  const router = useRouter()
  const [status, setStatus] = useState<Status>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function act(action: 'join' | 'leave') {
    if (action === 'leave' && status === 'ACTIVE' && isPrivate && !confirm(`Leave ${name}? You’ll need to ask again to get back in.`)) return
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/vip/spaces/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) {
      setError(d.error || 'That didn’t work. Try again.')
      return
    }
    setStatus(d.status ?? null)
    router.refresh()
  }

  const base = cn(
    'vip-focus inline-flex items-center gap-1.5 rounded-xl font-semibold transition-colors disabled:opacity-50',
    size === 'sm' ? 'h-8 px-3 text-xs' : 'h-9 px-4 text-sm',
  )
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {status === 'ACTIVE' ? (
        <button type="button" onClick={() => act('leave')} disabled={busy} className={cn(base, 'group border border-white/15 text-white/80 hover:border-red-300/40 hover:text-red-200')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4 group-hover:hidden" aria-hidden="true" />}
          {!busy && <LogOut className="hidden h-4 w-4 group-hover:block" aria-hidden="true" />}
          <span key="joined" className="vip-swap group-hover:hidden">Joined</span>
          <span className="hidden group-hover:inline">Leave</span>
        </button>
      ) : status === 'PENDING' ? (
        <button type="button" onClick={() => act('leave')} disabled={busy} className={cn(base, 'border border-white/15 text-white/70 hover:text-white')} title="Cancel your request">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Clock className="h-4 w-4" aria-hidden="true" />}
          <span key="req" className="vip-swap">Requested</span>
        </button>
      ) : (
        <button type="button" onClick={() => act('join')} disabled={busy} className={cn(base, 'bg-brand-500 text-white hover:bg-brand-600')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <UserPlus className="h-4 w-4" aria-hidden="true" />}
          {isPrivate ? 'Ask to join' : 'Join'}
        </button>
      )}
      {error && <span role="alert" className="text-xs text-red-300">{error}</span>}
    </span>
  )
}

interface Row {
  userId: string
  displayName: string
  avatarUrl: string | null
  role: 'MEMBER' | 'MODERATOR'
  status: 'ACTIVE' | 'PENDING'
}

/** Members (and requests) of a space, with moderator / team actions. */
export function SpaceRoster({
  slug,
  rows,
  pending,
  canModerate,
  isTeam,
  viewerId,
}: {
  slug: string
  rows: Row[]
  pending: Row[]
  canModerate: boolean
  isTeam: boolean
  viewerId: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function act(userId: string, action: 'approve' | 'decline' | 'remove' | 'promote' | 'demote') {
    if (action === 'remove' && !confirm('Remove this member from the space?')) return
    setBusy(`${userId}:${action}`)
    setError(null)
    const res = await fetch(`/api/vip/spaces/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, userId }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    setBusy(null)
    if (!res?.ok) setError(d.error || 'That didn’t work.')
    else router.refresh()
  }

  const btn = 'vip-focus inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium disabled:opacity-50'
  const spin = (k: string) => busy === k && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {canModerate && pending.length > 0 && (
        <section className="vip-surface vip-rise-soft" aria-labelledby="req-h">
          <h2 id="req-h" className="px-4 pb-1 pt-4 text-sm font-semibold text-amber-100">Requests to join ({pending.length})</h2>
          <ul className="divide-y divide-white/[0.06]">
            {pending.map((r) => (
              <li key={r.userId} className="flex items-center gap-3 px-4 py-3">
                <Link href={`/members/${r.userId}`} className="vip-focus flex min-w-0 flex-1 items-center gap-3 rounded-xl">
                  <Avatar name={r.displayName} src={r.avatarUrl} size={36} />
                  <span className="truncate font-medium">{r.displayName}</span>
                </Link>
                <button type="button" disabled={!!busy} onClick={() => act(r.userId, 'approve')} className={cn(btn, 'bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25')}>
                  {spin(`${r.userId}:approve`) || <Check className="h-3.5 w-3.5" aria-hidden="true" />} Approve
                </button>
                <button type="button" disabled={!!busy} onClick={() => act(r.userId, 'decline')} className={cn(btn, 'bg-white/5 text-white/70 hover:bg-white/10')}>
                  {spin(`${r.userId}:decline`) || <X className="h-3.5 w-3.5" aria-hidden="true" />} Decline
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="vip-surface" aria-labelledby="mem-h">
        <h2 id="mem-h" className="px-4 pb-1 pt-4 text-sm font-semibold text-white/85">Members ({rows.length})</h2>
        {rows.length === 0 ? (
          <p className="px-4 pb-4 pt-1 text-sm text-white/55">Nobody has joined yet. Be the first.</p>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {rows.map((r) => (
              <li key={r.userId} className="flex items-center gap-3 px-4 py-3">
                <Link href={`/members/${r.userId}`} className="vip-focus flex min-w-0 flex-1 items-center gap-3 rounded-xl">
                  <Avatar name={r.displayName} src={r.avatarUrl} size={36} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.displayName}</span>
                    {r.role === 'MODERATOR' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-brand-200">
                        <Shield className="h-3 w-3" aria-hidden="true" /> Moderator
                      </span>
                    )}
                  </span>
                </Link>
                {isTeam && r.role === 'MEMBER' && (
                  <button type="button" disabled={!!busy} onClick={() => act(r.userId, 'promote')} className={cn(btn, 'bg-brand-500/15 text-brand-100 hover:bg-brand-500/25')}>
                    {spin(`${r.userId}:promote`) || <Shield className="h-3.5 w-3.5" aria-hidden="true" />} Make moderator
                  </button>
                )}
                {isTeam && r.role === 'MODERATOR' && (
                  <button type="button" disabled={!!busy} onClick={() => act(r.userId, 'demote')} className={cn(btn, 'bg-white/5 text-white/70 hover:bg-white/10')}>
                    {spin(`${r.userId}:demote`) || <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />} Remove moderator
                  </button>
                )}
                {canModerate && r.userId !== viewerId && (isTeam || r.role === 'MEMBER') && (
                  <button type="button" disabled={!!busy} onClick={() => act(r.userId, 'remove')} aria-label={`Remove ${r.displayName} from the space`} className={cn(btn, 'text-white/50 hover:bg-white/[0.06] hover:text-red-200')}>
                    {spin(`${r.userId}:remove`) || <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
