'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { SOCIAL_COPY } from '@/lib/vip/social-copy'

const S = SOCIAL_COPY.safety
const btn = 'vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:bg-white/[0.06] disabled:opacity-60'

type NotifyType = keyof typeof S.notifyRows

/** In-app social notification toggles (Settings). Each change saves at once. */
export function NotifyPrefsForm({ initialOff }: { initialOff: string[] }) {
  const [off, setOff] = useState<Set<string>>(new Set(initialOff))
  const [msg, setMsg] = useState<string | null>(null)
  async function toggle(type: NotifyType) {
    const next = new Set(off)
    if (next.has(type)) next.delete(type)
    else next.add(type)
    const before = off
    setOff(next)
    setMsg(null)
    const res = await fetch('/api/vip/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notifyOff: [...next] }),
    }).catch(() => null)
    if (res?.ok) setMsg('Saved.')
    else {
      setOff(before)
      setMsg('Could not save — try again.')
    }
  }
  return (
    <section id="notifications" className="vip-surface mt-5 p-5" aria-labelledby="notify-h">
      <h2 id="notify-h" className="font-semibold">{S.notifyTitle}</h2>
      <p className="mt-1 text-sm text-white/55">{S.notifyIntro}</p>
      <ul className="mt-4 divide-y divide-white/[0.06]">
        {(Object.keys(S.notifyRows) as NotifyType[]).map((type) => {
          const [title, desc] = S.notifyRows[type]
          const on = !off.has(type)
          return (
            <li key={type} className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-white/50">{desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={title}
                onClick={() => toggle(type)}
                className={`vip-focus relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-brand-500' : 'bg-white/15'}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </li>
          )
        })}
      </ul>
      {msg && <p role="status" className="mt-2 text-xs text-white/55">{msg}</p>}
    </section>
  )
}

/** Pause / resume / delete the member's community profile (Settings). */
export function CommunityProfileControls({ paused, locked }: { paused: boolean; locked: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  async function run(action: 'pause' | 'resume' | 'delete') {
    setBusy(action)
    setError(null)
    const res = await fetch('/api/vip/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action === 'delete' ? { action, confirm: confirmText } : { action }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(null)
    if (!res?.ok) {
      setError(data?.error || 'Could not save — try again.')
      return
    }
    if (action === 'delete') {
      setDeleting(false)
      setDone('Your community data was deleted. Your profile stays paused until you switch it back on.')
    }
    router.refresh()
  }

  return (
    <section id="community-profile" className="vip-surface mt-5 space-y-4 p-5 text-sm" aria-labelledby="cp-h">
      <div>
        <h2 id="cp-h" className="font-semibold">{S.profileTitle}</h2>
        <p className="mt-1 text-white/55">{S.profileIntro}</p>
      </div>
      {paused && <p role="status" className="rounded-xl border border-brand-400/30 bg-brand-500/10 p-3 text-white/85">{S.pausedBanner}</p>}
      {done && <p role="status" className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-white/80">{done}</p>}
      {locked ? (
        <p className="text-white/60">These choices are unavailable while the team has paused your community access.</p>
      ) : (
        <>
          <div>
            {paused ? (
              <button type="button" className={btn} disabled={!!busy} onClick={() => run('resume')}>
                {busy === 'resume' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {S.resumeLabel}
              </button>
            ) : (
              <>
                <button type="button" className={btn} disabled={!!busy} onClick={() => run('pause')}>
                  {busy === 'pause' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {S.pauseLabel}
                </button>
                <p className="mt-1.5 text-xs text-white/50">{S.pauseHelp}</p>
              </>
            )}
          </div>
          <div className="border-t border-white/[0.06] pt-4">
            {deleting ? (
              <div className="space-y-2">
                <p className="text-white/70">{S.deleteHelp}</p>
                <label className="block text-white/75">
                  {S.deleteConfirm}
                  <input
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    autoComplete="off"
                    className="vip-focus mt-1.5 block w-full max-w-xs rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={confirmText !== 'DELETE' || !!busy}
                    onClick={() => run('delete')}
                    className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-red-500/80 px-4 font-semibold text-white hover:bg-red-500 disabled:opacity-40"
                  >
                    {busy === 'delete' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {S.deleteLabel}
                  </button>
                  <button type="button" className="vip-focus rounded-xl px-4 text-white/70 hover:bg-white/[0.06]" onClick={() => setDeleting(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button type="button" className={`${btn} text-red-200`} onClick={() => setDeleting(true)}>
                  {S.deleteLabel}
                </button>
                <p className="mt-1.5 text-xs text-white/50">{S.deleteHelp}</p>
              </>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </section>
  )
}

/** One appeal per notice (Notices page). */
export function AppealForm({ actionId }: { actionId: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="vip-focus mt-3 inline-flex min-h-[40px] items-center rounded-xl border border-white/15 px-3.5 text-sm font-semibold hover:bg-white/[0.06]">
        {S.appealLabel}
      </button>
    )
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const res = await fetch('/api/vip/appeals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionId, text }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(false)
    if (!res?.ok) {
      setError(data?.error || 'Could not send — try again.')
      return
    }
    router.refresh()
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-2">
      <label className="block text-sm text-white/75">
        {S.appealHelp}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          minLength={10}
          maxLength={2000}
          rows={4}
          className="vip-focus mt-1.5 w-full rounded-xl border border-white/12 bg-white/[0.05] p-3 text-sm"
        />
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || text.trim().length < 10} className="vip-focus inline-flex items-center gap-1.5 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Send appeal
        </button>
        <button type="button" onClick={() => setOpen(false)} className="vip-focus rounded-xl px-4 py-2 text-sm text-white/70 hover:bg-white/[0.06]">
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Unmute (the muted-members list and the profile menu). */
export function UnmuteButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await fetch(`/api/vip/members/${userId}/mute`, { method: 'DELETE' }).catch(() => null)
        setBusy(false)
        router.refresh()
      }}
      aria-label={`Unmute ${name}`}
      className="vip-focus inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 px-3.5 text-sm font-medium hover:bg-white/[0.06] disabled:opacity-60"
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      Unmute
    </button>
  )
}

/**
 * Team accounts only: remove a post or comment from inside the clubhouse,
 * with the note the author receives (lib/vip/moderation.ts).
 */
export async function moderatorRemove(target: { postId: string } | { commentId: string }): Promise<boolean> {
  const notice = window.prompt('Remove for everyone. What should the author be told? (they see this in their notice)')
  if (!notice || notice.trim().length < 3) return false
  const body = 'postId' in target
    ? { action: 'remove_post', postId: target.postId, notice: notice.trim() }
    : { action: 'remove_comment', commentId: target.commentId, notice: notice.trim() }
  const res = await fetch('/api/vip/moderation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null)
  if (!res?.ok) {
    window.alert('Could not remove it — try again or use the moderation queue.')
    return false
  }
  return true
}
