'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, Plus } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { buttonCls, inputCls } from '@/components/admin/list-kit'

type Issued = { codes: Array<{ id: string; code: string; amountCents: number }>; emailed: string | null }

const EMAILED: Record<string, string> = {
  sent: 'Emailed to the recipient.',
  disabled: 'Not emailed: the "Gift code" email is switched off in Notifications settings.',
  failed: 'The email failed to send — copy the code and send it yourself.',
  duplicate: 'Already emailed.',
}

/** Issue gift codes (POST /api/admin/gift-codes, audit-logged). */
export function IssueGiftForm() {
  const router = useRouter()
  const [amount, setAmount] = useState('')
  const [count, setCount] = useState('1')
  const [recipientEmail, setRecipientEmail] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [note, setNote] = useState('')
  const [sendEmail, setSendEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [issued, setIssued] = useState<Issued | null>(null)
  const [copied, setCopied] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setIssued(null)
    const r = await adminFetch<Issued>('/api/admin/gift-codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, count: Number(count) || 1, recipientEmail, expiresAt, note: note || undefined, sendEmail }),
    })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setIssued(r.data)
    setAmount('')
    setCount('1')
    setRecipientEmail('')
    setExpiresAt('')
    setNote('')
    setSendEmail(false)
    router.refresh()
  }

  const codesText = issued?.codes.map((c) => c.code).join('\n') ?? ''

  return (
    <section className="glass rounded-2xl p-5 mb-6" aria-labelledby="gc-issue-h">
      <h2 id="gc-issue-h" className="font-semibold mb-4">Issue gift codes</h2>
      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
        <label className="text-xs text-white/50 md:col-span-1">
          Amount ($)
          <input className={`${inputCls} w-full mt-1`} type="number" min="0.01" max="1000" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="text-xs text-white/50 md:col-span-1">
          How many
          <input className={`${inputCls} w-full mt-1`} type="number" min="1" max="50" step="1" value={count} onChange={(e) => setCount(e.target.value)} disabled={!!recipientEmail} />
        </label>
        <label className="text-xs text-white/50 md:col-span-2">
          Only for this email (optional)
          <input className={`${inputCls} w-full mt-1`} type="email" value={recipientEmail} onChange={(e) => { setRecipientEmail(e.target.value); if (e.target.value) setCount('1') }} placeholder="Anyone can redeem" />
        </label>
        <label className="text-xs text-white/50 md:col-span-2">
          Expires (optional)
          <input className={`${inputCls} w-full mt-1`} type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </label>
        <label className="text-xs text-white/50 md:col-span-4">
          Note (shown in this list and in the email)
          <input className={`${inputCls} w-full mt-1`} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Thank-you for the wholesale referral" />
        </label>
        <label className="flex items-center gap-2 text-sm text-white/70 md:col-span-1 pb-2">
          <input type="checkbox" checked={sendEmail} disabled={!recipientEmail} onChange={(e) => setSendEmail(e.target.checked)} />
          Email the code
        </label>
        <button type="submit" disabled={busy} className={`${buttonCls} md:col-span-1 justify-center bg-brand-500/20 border-brand-500/40 text-brand-200`}>
          <Plus className="w-4 h-4" /> {busy ? 'Issuing…' : 'Issue'}
        </button>
      </form>
      {error ? <p role="alert" className="text-sm text-red-400 mt-3">{error}</p> : null}
      {issued ? (
        <div role="status" className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className="text-sm text-emerald-200">
              Issued {issued.codes.length} {issued.codes.length === 1 ? 'code' : 'codes'}.
              {issued.emailed ? ` ${EMAILED[issued.emailed] ?? ''}` : ''}
            </p>
            <button
              type="button"
              className={buttonCls}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(codesText)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                } catch {
                  /* copy by hand */
                }
              }}
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="font-mono text-sm text-white/80 whitespace-pre-wrap">{codesText}</pre>
        </div>
      ) : null}
    </section>
  )
}
