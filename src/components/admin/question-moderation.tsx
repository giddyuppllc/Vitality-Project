'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { buttonCls, inputCls } from '@/components/admin/list-kit'

type Action = 'save' | 'publish' | 'unpublish' | 'reject'

export function QuestionModeration({ id, status, answer, reminder }: { id: string; status: string; answer: string | null; reminder: string }) {
  const router = useRouter()
  const [text, setText] = useState(answer ?? '')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const run = async (action: Action | 'delete') => {
    if (action === 'delete' && !confirm('Delete this question for good?')) return
    if (action === 'publish' && !confirm('Publish this answer on the product page and email the shopper?')) return
    setBusy(action)
    setMsg(null)
    const r =
      action === 'delete'
        ? await adminFetch(`/api/admin/questions/${id}`, { method: 'DELETE' })
        : await adminFetch(`/api/admin/questions/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, answer: text }),
          })
    setBusy(null)
    if (!r.ok) return setMsg({ ok: false, text: r.error })
    setMsg({ ok: true, text: action === 'save' ? 'Answer saved (not public yet).' : 'Done.' })
    router.refresh()
  }

  const btn = (action: Action | 'delete', label: string, tone = '') => (
    <button type="button" disabled={busy !== null} onClick={() => run(action)} className={`${buttonCls} ${tone} disabled:opacity-50`}>
      {busy === action ? <Loader2 className="w-4 h-4 animate-spin" /> : action === 'delete' ? <Trash2 className="w-4 h-4" /> : null}
      {label}
    </button>
  )

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 text-xs text-amber-300/90 bg-amber-500/5 border border-amber-500/20 rounded-lg px-3 py-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-px" aria-hidden /> {reminder}
      </p>
      <label htmlFor={`qa-${id}`} className="sr-only">Answer</label>
      <textarea
        id={`qa-${id}`}
        rows={3}
        maxLength={4000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Write the answer shoppers will see"
        className={`${inputCls} w-full resize-y`}
      />
      <div className="flex flex-wrap gap-2">
        {btn('save', 'Save answer')}
        {status !== 'PUBLISHED' ? btn('publish', 'Publish', 'text-emerald-300') : btn('unpublish', 'Unpublish', 'text-amber-300')}
        {status !== 'REJECTED' ? btn('reject', 'Reject', 'text-red-300') : null}
        {btn('delete', 'Delete', 'text-red-300')}
      </div>
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</p> : null}
    </div>
  )
}
