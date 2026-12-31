'use client'

import { useEffect, useRef, useState } from 'react'
import { Bot, Loader2, MessageSquarePlus, Send, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { timeAgo } from './ui'

export interface AllowanceView {
  period: string
  resetsAt: string
  limit: number | null
  used: number
  remaining: number | null
}

interface Msg {
  id?: string
  role: 'user' | 'assistant'
  content: string
}

interface ConvRow {
  id: string
  title: string
  updatedAt: string
}

const fmt = (n: number) => n.toLocaleString('en-US')

/** "X of Y tokens left this month" + a bar. */
export function UsageMeter({ allowance }: { allowance: AllowanceView }) {
  const resets = new Date(allowance.resetsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  if (allowance.limit === null) {
    return (
      <div className="vip-surface p-4 text-sm" data-testid="assistant-meter">
        <p className="font-semibold text-white">Unlimited this month</p>
        <p className="mt-0.5 text-xs text-white/55">{fmt(allowance.used)} tokens used so far</p>
      </div>
    )
  }
  const left = allowance.remaining ?? 0
  const pct = allowance.limit > 0 ? Math.min(100, Math.round((allowance.used / allowance.limit) * 100)) : 100
  return (
    <div className="vip-surface p-4 text-sm" data-testid="assistant-meter">
      <p className="font-semibold text-white">
        {fmt(left)} of {fmt(allowance.limit)} tokens left this month
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Tokens used this month">
        <div className={cn('h-full rounded-full', pct >= 90 ? 'bg-amber-400' : 'bg-brand-400')} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-white/50">Resets {resets}. A token is roughly ¾ of a word; longer conversations use more.</p>
    </div>
  )
}

function AssistantAvatar({ url, name }: { url: string | null; name: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={name} className="h-7 w-7 shrink-0 rounded-full object-cover" />
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-500/20 ring-1 ring-brand-400/30" aria-hidden="true">
      <Bot className="h-3.5 w-3.5 text-brand-300" />
    </span>
  )
}

/** Reads `data:` events from an SSE response body. */
async function readEvents(res: Response, on: (ev: Record<string, unknown>) => void) {
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const data = chunk
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n')
      if (!data) continue
      try {
        on(JSON.parse(data))
      } catch {
        // ignore a malformed event
      }
    }
  }
}

export function AssistantChat({
  assistant,
  allowed: initialAllowed,
  initialAllowance,
  initialConversations,
  initialConversation,
}: {
  assistant: { name: string; avatarUrl: string | null; greeting: string }
  allowed: boolean
  initialAllowance: AllowanceView
  initialConversations: ConvRow[]
  initialConversation: { id: string; messages: Msg[] } | null
}) {
  const [allowed, setAllowed] = useState(initialAllowed)
  const [allowance, setAllowance] = useState(initialAllowance)
  const [conversations, setConversations] = useState(initialConversations)
  const [conversationId, setConversationId] = useState<string | null>(initialConversation?.id ?? null)
  const [messages, setMessages] = useState<Msg[]>(initialConversation?.messages ?? [])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingConv, setLoadingConv] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  function setUrl(id: string | null) {
    const url = id ? `?c=${encodeURIComponent(id)}` : window.location.pathname
    window.history.replaceState(null, '', url)
  }

  async function open(id: string) {
    if (busy) return
    setLoadingConv(true)
    setError(null)
    const res = await fetch(`/api/vip/ai/conversations/${encodeURIComponent(id)}`).catch(() => null)
    const d = res ? await res.json().catch(() => null) : null
    setLoadingConv(false)
    if (!res?.ok || !d?.conversation) {
      setError('That conversation could not be opened.')
      return
    }
    setConversationId(id)
    setMessages(d.conversation.messages)
    setUrl(id)
  }

  function startNew() {
    if (busy) return
    setConversationId(null)
    setMessages([])
    setError(null)
    setUrl(null)
  }

  async function remove(id: string) {
    if (!confirm('Delete this conversation? This cannot be undone.')) return
    const res = await fetch(`/api/vip/ai/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) {
      setError('Could not delete that conversation.')
      return
    }
    setConversations((c) => c.filter((x) => x.id !== id))
    if (conversationId === id) startNew()
  }

  async function removeAll() {
    if (!confirm('Delete all your conversations with the assistant? This cannot be undone.')) return
    const res = await fetch('/api/vip/ai/conversations', { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) {
      setError('Could not delete your conversations.')
      return
    }
    setConversations([])
    startNew()
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault()
    const text = input.trim()
    if (!text || busy || !allowed) return
    setBusy(true)
    setError(null)
    setInput('')
    setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: '' }])
    const appendToLast = (t: string) =>
      setMessages((m) => {
        const copy = m.slice()
        const last = copy[copy.length - 1]
        if (last?.role === 'assistant') copy[copy.length - 1] = { ...last, content: last.content + t }
        return copy
      })
    const dropEmptyReply = () => setMessages((m) => (m[m.length - 1]?.role === 'assistant' && !m[m.length - 1].content ? m.slice(0, -1) : m))
    try {
      const res = await fetch('/api/vip/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId, message: text }),
      })
      const type = res.headers.get('content-type') || ''
      if (!res.ok || !type.includes('text/event-stream')) {
        const d = await res.json().catch(() => ({}))
        if (d.allowance) setAllowance(d.allowance)
        if (d.error === 'exhausted' || d.error === 'tier' || d.error === 'no_allowance' || d.error === 'disabled') setAllowed(false)
        setError(typeof d.message === 'string' ? d.message : 'The assistant could not answer just now.')
        dropEmptyReply()
        if (d.error === 'empty' || d.error === 'too_long' || d.error === 'busy' || d.error === 'rate_limited') setInput(text)
        return
      }
      let newId: string | null = conversationId
      await readEvents(res, (ev) => {
        if (ev.type === 'start' && typeof ev.conversationId === 'string') newId = ev.conversationId
        else if (ev.type === 'delta' && typeof ev.text === 'string') appendToLast(ev.text)
        else if (ev.type === 'done' || ev.type === 'error') {
          if (ev.allowance) setAllowance(ev.allowance as AllowanceView)
          if (ev.type === 'error') {
            setError(typeof ev.message === 'string' ? ev.message : 'The assistant could not answer just now.')
            dropEmptyReply()
          }
        }
      })
      if (newId && newId !== conversationId) {
        setConversationId(newId)
        setUrl(newId)
        const id = newId
        setConversations((c) => [{ id, title: text.replace(/\s+/g, ' ').slice(0, 80), updatedAt: new Date().toISOString() }, ...c.filter((x) => x.id !== id)])
      } else if (newId) {
        const id = newId
        setConversations((c) => {
          const row = c.find((x) => x.id === id)
          return row ? [{ ...row, updatedAt: new Date().toISOString() }, ...c.filter((x) => x.id !== id)] : c
        })
      }
    } catch {
      setError('Could not reach the assistant. Check your connection and try again.')
      dropEmptyReply()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-4 lg:order-none">
        <UsageMeter allowance={allowance} />
        <div className="vip-surface p-3">
          <button
            type="button"
            onClick={startNew}
            disabled={busy}
            className="vip-focus flex min-h-[44px] w-full items-center gap-2 rounded-xl bg-white/[0.06] px-3 text-sm font-semibold text-white hover:bg-white/[0.1] disabled:opacity-50"
          >
            <MessageSquarePlus className="h-4 w-4 text-brand-300" aria-hidden="true" /> New conversation
          </button>
          <h2 className="mt-3 px-1 text-xs font-semibold uppercase tracking-wider text-white/45">Your conversations</h2>
          {conversations.length === 0 ? (
            <p className="mt-2 px-1 text-sm text-white/50">Saved here as you chat. Only you can see them.</p>
          ) : (
            <ul className="mt-1.5 space-y-0.5" data-testid="assistant-conversations">
              {conversations.map((c) => (
                <li key={c.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => open(c.id)}
                    className={cn(
                      'vip-focus min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-sm',
                      c.id === conversationId ? 'bg-brand-500/15 text-white' : 'text-white/70 hover:bg-white/[0.05] hover:text-white',
                    )}
                  >
                    <span className="block truncate">{c.title}</span>
                    <span className="block text-[11px] text-white/40">{timeAgo(c.updatedAt)}</span>
                  </button>
                  <button type="button" onClick={() => remove(c.id)} className="vip-focus rounded p-1.5 text-white/35 hover:text-red-300" aria-label={`Delete conversation: ${c.title}`}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {conversations.length > 1 && (
            <button type="button" onClick={removeAll} className="vip-focus mt-3 rounded px-1 text-xs text-white/45 hover:text-red-300">
              Delete all conversations
            </button>
          )}
        </div>
      </aside>

      <section className="vip-surface flex min-h-[520px] flex-col" aria-label={`Chat with ${assistant.name}`}>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5" aria-live="polite">
          {loadingConv && (
            <p className="flex items-center gap-2 text-sm text-white/50">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening…
            </p>
          )}
          {!loadingConv && messages.length === 0 && (
            <div className="flex gap-2.5">
              <AssistantAvatar url={assistant.avatarUrl} name={assistant.name} />
              <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white/[0.06] px-3.5 py-2.5 text-sm leading-relaxed text-white/80">{assistant.greeting}</p>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={m.id ?? i} className={cn('flex gap-2.5', m.role === 'user' ? 'flex-row-reverse' : 'flex-row')}>
              {m.role === 'assistant' && <AssistantAvatar url={assistant.avatarUrl} name={assistant.name} />}
              <div
                className={cn(
                  'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                  m.role === 'user' ? 'rounded-tr-sm bg-brand-500 text-white' : 'rounded-tl-sm bg-white/[0.06] text-white/85',
                )}
              >
                {m.content || (busy && i === messages.length - 1 ? <Loader2 className="h-4 w-4 animate-spin text-white/50" aria-label="Thinking" /> : null)}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        {error && (
          <p className="mx-4 mb-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
            {error}
          </p>
        )}

        <form onSubmit={send} className="border-t border-white/[0.06] p-3 sm:p-4">
          <div className="flex items-end gap-2">
            <label htmlFor="assistant-input" className="sr-only">
              Message {assistant.name}
            </label>
            <textarea
              id="assistant-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void send()
                }
              }}
              disabled={!allowed}
              rows={2}
              maxLength={4000}
              placeholder={allowed ? `Message ${assistant.name}` : 'The assistant is not available on your account right now'}
              className="vip-focus min-h-[44px] flex-1 resize-none rounded-xl border border-white/12 bg-white/[0.05] p-3 text-sm disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={busy || !input.trim() || !allowed}
              className="vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
              Send
            </button>
          </div>
          <p className="mt-2 text-[11px] text-white/40">General wellness and education, not medical advice. Research compounds are for research use only.</p>
        </form>
      </section>
    </div>
  )
}
