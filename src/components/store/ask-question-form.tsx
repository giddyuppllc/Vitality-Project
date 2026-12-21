'use client'

import { useState } from 'react'
import { useSession } from 'next-auth/react'
import { MessageCircleQuestion, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

const field =
  'w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white text-sm placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500'

export function AskQuestionForm({ productId, notice }: { productId: string; notice: string }) {
  const { data: session } = useSession()
  const signedIn = !!session?.user?.email
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [website, setWebsite] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  if (sent) {
    return (
      <div className="glass rounded-2xl p-5" role="status">
        <p className="font-medium">Thanks — your question was sent.</p>
        <p className="text-sm text-white/50 mt-1">We&apos;ll email you when it&apos;s answered. Answers are reviewed before they appear here.</p>
      </div>
    )
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-500/15 text-brand-400 hover:bg-brand-500/25 transition-colors text-sm font-medium"
      >
        <MessageCircleQuestion className="w-4 h-4" /> Ask a question
      </button>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    setBusy(true)
    try {
      const res = await fetch('/api/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, question, ...(signedIn ? {} : { email, name: name || undefined }), ...(website ? { website } : {}) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) return setErr(body?.error ?? 'Could not send your question.')
      setSent(true)
    } catch {
      setErr('Network error — try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="glass rounded-2xl p-5 space-y-4 w-full" aria-labelledby="ask-h">
      <h3 id="ask-h" className="font-semibold">Ask a question</h3>
      <p className="text-xs text-amber-200/80 bg-amber-500/5 border border-amber-500/20 rounded-lg px-3 py-2" role="note">{notice}</p>
      <div>
        <label htmlFor="ask-q" className="block text-sm text-white/60 mb-1.5">Your question</label>
        <textarea id="ask-q" required minLength={10} maxLength={1000} rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} className={`${field} resize-none`} placeholder="e.g. How is it shipped, and does it come with a CoA?" />
      </div>
      {!signedIn ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="ask-email" className="block text-sm text-white/60 mb-1.5">Email (we&apos;ll tell you when it&apos;s answered)</label>
            <input id="ask-email" type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          </div>
          <div>
            <label htmlFor="ask-name" className="block text-sm text-white/60 mb-1.5">First name (optional, shown with the question)</label>
            <input id="ask-name" type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={field} />
          </div>
        </div>
      ) : null}
      {/* Honeypot for bots — hidden from people and screen readers. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" />
      {err ? <p role="alert" className="text-sm text-red-400">{err}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Send question
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  )
}
