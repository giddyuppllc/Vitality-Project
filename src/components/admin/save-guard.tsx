'use client'

/**
 * Never lose an admin's edits.
 *
 *   useDraft          keeps unsaved edits in localStorage (per page, per admin)
 *                     as they are typed, and offers them back after a reload,
 *                     a crash or a closed tab ("restore / discard").
 *   useLeaveWarning   warns before leaving the page (tab close, reload, or an
 *                     in-app link) while edits are pending.
 *   adminRequest        a save call that tells an expired / signed-out session
 *                     (401/403, or a bounce to the login page) apart from any
 *                     other failure, and never throws.
 *   requestReauth +   a sign-in dialog ON THE SAME PAGE (mounted once in the
 *   <AdminReauth/>    admin layout). The form and its edits stay put; once
 *                     the admin is signed in again "Retry save" resubmits.
 *   <SaveStatus/>     spinner → "✓ Saved" or the specific error. Never silent.
 */

import { isStaffRole } from '@/lib/admin/permissions'
import { useCallback, useEffect, useRef, useState } from 'react'
import { signIn, useSession } from 'next-auth/react'
import { AlertTriangle, Check, Loader2, LogIn, RotateCcw, X } from 'lucide-react'

// ─── drafts ────────────────────────────────────────────────────────────────

const DRAFT_PREFIX = 'vp-admin-draft:v1'

type Stored<T> = { savedAt: number; value: T }

function readStored<T>(key: string): Stored<T> | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const s = JSON.parse(raw) as Stored<T>
    return s && typeof s.savedAt === 'number' && 'value' in s ? s : null
  } catch {
    return null
  }
}

/** The storage key for a page's draft: per admin, per page. */
export const draftKey = (adminId: string, scope: string) => `${DRAFT_PREFIX}:${adminId}:${scope}`

/**
 * Persist `value` while it holds unsaved edits (`isEmpty(value)` false) and
 * offer an earlier draft back on load. `ready` must be true once the page's
 * own data has loaded (so the restore offer isn't racing the first fetch).
 *
 * While an earlier draft is on offer it is kept under a side key, so new
 * typing never overwrites it before the admin chooses restore or discard.
 */
export function useDraft<T>(scope: string, value: T, isEmpty: (v: T) => boolean, ready = true) {
  const { data } = useSession()
  const adminId = (data?.user as { id?: string } | undefined)?.id ?? null
  // Remember the admin even if the session lapses mid-edit (the key must not change).
  const idRef = useRef<string | null>(null)
  if (adminId && !idRef.current) idRef.current = adminId
  const key = idRef.current ? draftKey(idRef.current, scope) : null
  const [pending, setPending] = useState<Stored<T> | null>(null)
  const checked = useRef<string | null>(null)

  // On load: is there an earlier draft?
  useEffect(() => {
    if (!key || !ready || checked.current === key) return
    checked.current = key
    const earlier = readStored<T>(`${key}:earlier`) ?? readStored<T>(key)
    if (earlier && !isEmpty(earlier.value)) {
      try {
        window.localStorage.setItem(`${key}:earlier`, JSON.stringify(earlier))
      } catch {
        /* storage full / disabled: the offer still works this visit */
      }
      setPending(earlier)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready])

  // As the admin types: keep the current edits.
  const serialized = JSON.stringify(value)
  useEffect(() => {
    if (!key || !ready || checked.current !== key) return
    try {
      if (isEmpty(value)) window.localStorage.removeItem(key)
      else window.localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value }))
    } catch {
      /* storage full / disabled */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, serialized])

  const settle = useCallback(() => {
    if (key) {
      try {
        window.localStorage.removeItem(`${key}:earlier`)
      } catch {
        /* ignore */
      }
    }
    setPending(null)
  }, [key])

  return {
    /** An earlier, unrestored draft (show the restore bar while set). */
    pending,
    /** Take the earlier draft (the caller applies it) and stop offering it. */
    restore: useCallback((): T | null => {
      const v = pending?.value ?? null
      settle()
      return v
    }, [pending, settle]),
    discard: settle,
  }
}

export function RestoreDraftBar({ savedAt, onRestore, onDiscard, what = 'changes' }: { savedAt: number; onRestore: () => void; onDiscard: () => void; what?: string }) {
  const when = new Date(savedAt)
  const sameDay = when.toDateString() === new Date().toDateString()
  return (
    <div role="alert" data-testid="restore-draft-bar" className="rounded-xl border border-amber-400/50 bg-amber-400/10 px-4 py-3 text-sm text-amber-100 flex flex-wrap items-center gap-3 shadow-[0_0_24px_-8px_rgba(251,191,36,0.6)]">
      <RotateCcw className="w-4 h-4 shrink-0 text-amber-300" aria-hidden="true" />
      <span className="flex-1 min-w-[14rem]">
        You have unsaved {what} from earlier ({sameDay ? when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : when.toLocaleString()}) — restore them?
      </span>
      <span className="flex gap-2">
        <button type="button" onClick={onRestore} className="min-h-[40px] px-4 rounded-lg bg-amber-400 text-black font-semibold hover:bg-amber-300">Restore</button>
        <button type="button" onClick={onDiscard} className="min-h-[40px] px-4 rounded-lg bg-white/[0.08] hover:bg-white/15">Discard</button>
      </span>
    </div>
  )
}

// ─── leaving with pending edits ─────────────────────────────────────────────

export function useLeaveWarning(dirty: boolean, message = 'You have unsaved changes. Leave without saving?') {
  useEffect(() => {
    if (!dirty) return
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    // In-app links (Next <Link>) don't fire beforeunload: catch them first.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      if (!window.confirm(message)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [dirty, message])
}

export function UnsavedBadge({ count, label }: { count?: number; label?: string }) {
  return (
    <span data-testid="unsaved-indicator" className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-200">
      <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" aria-hidden="true" />
      {label ?? (count != null ? `${count} unsaved change${count === 1 ? '' : 's'}` : 'Unsaved changes')}
    </span>
  )
}

// ─── saving ─────────────────────────────────────────────────────────────────

export type AdminRequestResult<T = Record<string, unknown>> = {
  ok: boolean
  status: number
  data: T & { error?: string }
  /** Signed out / session expired / not an admin any more: sign in and retry. */
  authLost: boolean
  /** The request never reached the server (offline, DNS, CORS…). */
  network: boolean
}

/** A JSON admin call that never throws and recognises a lost session. */
export async function adminRequest<T = Record<string, unknown>>(input: string, init?: RequestInit): Promise<AdminRequestResult<T>> {
  let res: Response
  try {
    res = await fetch(input, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' })
  } catch {
    return { ok: false, status: 0, data: { error: 'Could not reach the server — check your connection. Nothing was lost; try again.' } as T & { error?: string }, authLost: false, network: true }
  }
  const bounced = res.redirected && /\/auth\/login/.test(res.url)
  const isJson = (res.headers.get('content-type') ?? '').includes('application/json')
  const data = (isJson ? await res.json().catch(() => ({})) : {}) as T & { error?: string }
  const authLost = res.status === 401 || res.status === 403 || bounced
  if (authLost) (data as { error?: string }).error = 'Your admin sign-in has expired. Your edits are kept — sign in again, then retry the save.'
  else if (!res.ok && !data.error) (data as { error?: string }).error = `The server refused the save (${res.status}). Nothing was lost; try again.`
  return { ok: res.ok && !bounced && (isJson || res.status === 204), status: res.status, data, authLost, network: false }
}

const REAUTH_EVENT = 'vp-admin-reauth'

/** Open the sign-in dialog; `retry` runs when the admin presses "Retry save". */
export function requestReauth(retry?: () => unknown) {
  window.dispatchEvent(new CustomEvent(REAUTH_EVENT, { detail: { retry } }))
}

/**
 * Mounted once in the admin layout. Signs the admin back in with an inline
 * form (no navigation, so nothing on the page is lost), or in a new tab, and
 * then offers "Retry save".
 */
export function AdminReauth() {
  const { update } = useSession()
  const [open, setOpen] = useState(false)
  const retryRef = useRef<(() => unknown) | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signedIn, setSignedIn] = useState(false)

  useEffect(() => {
    const on = (e: Event) => {
      retryRef.current = (e as CustomEvent<{ retry?: () => unknown }>).detail?.retry ?? null
      setSignedIn(false)
      setError('')
      setPassword('')
      setOpen(true)
    }
    window.addEventListener(REAUTH_EVENT, on)
    return () => window.removeEventListener(REAUTH_EVENT, on)
  }, [])

  const checkAdmin = useCallback(async () => {
    const r = await fetch('/api/auth/session', { cache: 'no-store' }).catch(() => null)
    const s = r && r.ok ? await r.json().catch(() => null) : null
    // Staff (FULFILMENT) re-sign in here too — lib/admin/permissions.ts.
    const ok = isStaffRole(s?.user?.role)
    if (ok) {
      setSignedIn(true)
      setError('')
      update?.().catch(() => {})
    }
    return ok
  }, [update])

  // Signed in in another tab? Notice when the admin comes back to this one.
  useEffect(() => {
    if (!open || signedIn) return
    const onFocus = () => {
      checkAdmin()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [open, signedIn, checkAdmin])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await signIn('credentials', { email, password, redirect: false }).catch(() => null)
    if (!res || res.error) {
      setBusy(false)
      setError(res ? 'That email/username or password is not right.' : 'Could not reach the server — try again.')
      return
    }
    const ok = await checkAdmin()
    setBusy(false)
    if (!ok) setError('Signed in, but this account is not an admin.')
  }

  const retry = async () => {
    const fn = retryRef.current
    setOpen(false)
    await fn?.()
  }

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="reauth-title" data-testid="reauth-dialog">
      <div className="w-full sm:max-w-md bg-dark-800 border border-white/10 rounded-t-2xl sm:rounded-2xl p-6 space-y-4 shadow-[0_0_60px_-15px_rgba(99,102,241,0.6)]">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 rounded-full bg-amber-400/15 p-2 text-amber-300"><LogIn className="w-5 h-5" aria-hidden="true" /></span>
          <div className="flex-1">
            <h2 id="reauth-title" className="text-lg font-semibold">{signedIn ? 'Signed in — ready to retry' : 'Sign in again to save'}</h2>
            <p className="text-sm text-white/60 mt-1">
              {signedIn
                ? 'You are signed in again. Your edits are exactly as you left them.'
                : 'Your admin sign-in expired, so the save did not go through. Your edits are still on this page and kept on this device — nothing is lost.'}
            </p>
          </div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1 text-white/40 hover:text-white"><X className="w-4 h-4" /></button>
        </div>
        {signedIn ? (
          <button type="button" onClick={retry} autoFocus data-testid="reauth-retry" className="w-full min-h-[48px] rounded-xl bg-brand-500 hover:bg-brand-400 text-white font-semibold inline-flex items-center justify-center gap-2 transition-all hover:shadow-[0_0_24px_-4px_rgba(99,102,241,0.8)]">
            <RotateCcw className="w-4 h-4" /> {retryRef.current ? 'Retry save' : 'Continue — press Save again'}
          </button>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email or username" autoComplete="username" aria-label="Email or username"
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-base focus:outline-none focus:ring-2 focus:ring-brand-500" />
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" aria-label="Password"
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-base focus:outline-none focus:ring-2 focus:ring-brand-500" />
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <button type="submit" disabled={busy || !email || !password} className="w-full min-h-[48px] rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-40 text-white font-semibold inline-flex items-center justify-center gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />} Sign in
            </button>
            <p className="text-xs text-white/45 text-center">
              Or{' '}
              <a href="/auth/login?next=/admin" target="_blank" rel="noopener" className="underline hover:text-white">sign in in a new tab</a>
              , then{' '}
              <button type="button" onClick={async () => { if (!(await checkAdmin())) setError('Still not signed in as an admin.') }} className="underline hover:text-white">check again</button>.
            </p>
          </form>
        )}
      </div>
    </div>
  )
}

export type SaveState = { kind: 'idle' } | { kind: 'saving'; text?: string } | { kind: 'saved'; text?: string } | { kind: 'error'; text: string }

export function SaveStatus({ state }: { state: SaveState }) {
  if (state.kind === 'idle') return null
  if (state.kind === 'saving')
    return (
      <span role="status" className="inline-flex items-center gap-2 text-sm text-white/70" data-testid="save-status">
        <Loader2 className="w-4 h-4 animate-spin text-brand-400" /> {state.text ?? 'Saving…'}
      </span>
    )
  if (state.kind === 'saved')
    return (
      <span role="status" className="inline-flex items-center gap-2 text-sm text-emerald-300 animate-[fadeIn_.2s_ease-out]" data-testid="save-status">
        <Check className="w-4 h-4" /> {state.text ?? 'Saved'}
      </span>
    )
  return (
    <span role="alert" className="inline-flex items-start gap-2 text-sm text-red-300" data-testid="save-status">
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {state.text}
    </span>
  )
}
