'use client'

import { useState } from 'react'
import { Loader2, Save, TestTube2 } from 'lucide-react'
import { adminInput } from './admin-vip-ui'

/** The team's block / review word lists, plus a tester. */
export function FilterLists({ initial }: { initial: { block: string[]; review: string[] } }) {
  const [block, setBlock] = useState(initial.block.join('\n'))
  const [review, setReview] = useState(initial.review.join('\n'))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [sample, setSample] = useState('')
  const [result, setResult] = useState<{ action: string; category: string | null; matched: string | null } | null>(null)
  const [testing, setTesting] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const res = await fetch('/api/admin/vip/filters', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ block, review }) })
    const d = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setMsg({ ok: false, text: d.error || 'Could not save' })
    setBlock(d.block.join('\n'))
    setReview(d.review.join('\n'))
    setMsg({ ok: true, text: `Saved: ${d.block.length} blocked, ${d.review.length} sent to review. Live within a minute.` })
  }

  async function test(e: React.FormEvent) {
    e.preventDefault()
    setTesting(true)
    const res = await fetch('/api/admin/vip/filters', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: sample }) })
    setTesting(false)
    if (res.ok) setResult(await res.json())
  }

  const count = (s: string) => s.split('\n').filter((l) => l.trim()).length
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <form onSubmit={save} className="glass space-y-4 rounded-2xl p-5">
        <div>
          <h2 className="font-semibold">Your word lists</h2>
          <p className="mt-1 text-sm text-white/40">
            These add to the built-in rules (selling, prices, use instructions, outside chat apps, health claims), which always stay on. One word or phrase per line;
            matching ignores case, spacing tricks and look-alike digits, and only whole words count. Team posts are never filtered.
          </p>
        </div>
        <label className="block text-sm text-white/70">
          Block ({count(block)}) — the member sees a notice and edits
          <textarea value={block} onChange={(e) => setBlock(e.target.value)} rows={8} className={`${adminInput} mt-1 font-mono`} spellCheck={false} />
        </label>
        <label className="block text-sm text-white/70">
          Send to review ({count(review)}) — published, and flagged in the moderation queue (posts and comments)
          <textarea value={review} onChange={(e) => setReview(e.target.value)} rows={6} className={`${adminInput} mt-1 font-mono`} spellCheck={false} />
        </label>
        {msg && <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>{msg.text}</p>}
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />} Save lists
        </button>
      </form>
      <form onSubmit={test} className="glass space-y-3 rounded-2xl p-5">
        <h2 className="font-semibold">Test a message</h2>
        <p className="text-sm text-white/40">Saved lists only. Shows what would happen if a member posted it.</p>
        <textarea value={sample} onChange={(e) => setSample(e.target.value)} rows={5} maxLength={5000} className={adminInput} placeholder="Paste a post or comment" />
        <button type="submit" disabled={testing || !sample.trim()} className="inline-flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50">
          {testing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <TestTube2 className="h-4 w-4" aria-hidden="true" />} Test
        </button>
        {result && (
          <p role="status" className={result.action === 'block' ? 'text-sm text-red-300' : result.action === 'review' ? 'text-sm text-amber-200' : 'text-sm text-emerald-300'}>
            {result.action === 'block' ? 'Blocked' : result.action === 'review' ? 'Published and flagged for review' : 'Allowed'}
            {result.category && ` · ${result.category === 'CUSTOM' ? 'your list' : result.category.replace('_', ' ').toLowerCase()}`}
            {result.matched && ` · matched “${result.matched}”`}
          </p>
        )}
      </form>
    </div>
  )
}
