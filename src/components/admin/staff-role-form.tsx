'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, UserPlus } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { buttonCls, inputCls } from '@/components/admin/list-kit'

type Role = 'CUSTOMER' | 'FULFILMENT' | 'ADMIN'

async function setRole(email: string, role: Role) {
  return adminFetch<{ ok: true; unchanged?: boolean }>('/api/admin/staff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, role }),
  })
}

/** "Give someone access" — an existing store account by email. */
export function StaffAddForm({ initialEmail = '' }: { initialEmail?: string }) {
  const router = useRouter()
  const [email, setEmail] = useState(initialEmail)
  const [role, setRoleValue] = useState<Role>('FULFILMENT')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const r = await setRole(email, role)
    setBusy(false)
    if (!r.ok) return setMsg({ ok: false, text: r.error })
    setMsg({ ok: true, text: r.data.unchanged ? 'They already have that role.' : `${email} is now ${role === 'FULFILMENT' ? 'fulfilment staff' : role.toLowerCase()}.` })
    setEmail('')
    router.refresh()
  }

  return (
    <form onSubmit={submit} className="glass rounded-2xl p-5 flex flex-wrap items-end gap-3">
      <div className="flex-1 min-w-[16rem]">
        <label htmlFor="staff-email" className="block text-xs text-white/40 mb-1">Account email</label>
        <input id="staff-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="their store account email" className={`${inputCls} w-full`} />
      </div>
      <div>
        <label htmlFor="staff-role" className="block text-xs text-white/40 mb-1">Role</label>
        <select id="staff-role" value={role} onChange={(e) => setRoleValue(e.target.value as Role)} className={inputCls}>
          <option value="FULFILMENT">Fulfilment staff</option>
          <option value="ADMIN">Admin (everything)</option>
        </select>
      </div>
      <button type="submit" disabled={busy} className={buttonCls}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />} Give access
      </button>
      {msg ? (
        <p role={msg.ok ? 'status' : 'alert'} className={`w-full text-sm ${msg.ok ? 'text-emerald-400' : 'text-red-400'}`}>
          {msg.text}
        </p>
      ) : null}
    </form>
  )
}

/** Per-row role switch on the staff list. */
export function StaffRoleSelect({ email, role, self }: { email: string; role: Role; self: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (self) return <span className="text-xs text-white/35">You</span>

  const change = async (next: Role) => {
    if (next === role) return
    if (next === 'CUSTOMER' && !confirm(`Remove console access for ${email}?`)) return
    setBusy(true)
    setErr(null)
    const r = await setRole(email, next)
    setBusy(false)
    if (!r.ok) setErr(r.error)
    router.refresh()
  }

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label={`Role for ${email}`}
        value={role}
        disabled={busy}
        onChange={(e) => change(e.target.value as Role)}
        className={inputCls}
      >
        <option value="FULFILMENT">Fulfilment staff</option>
        <option value="ADMIN">Admin</option>
        <option value="CUSTOMER">No access (customer)</option>
      </select>
      {busy ? <Loader2 className="w-4 h-4 animate-spin text-white/40" /> : null}
      {err ? <span role="alert" className="text-xs text-red-400">{err}</span> : null}
    </div>
  )
}
