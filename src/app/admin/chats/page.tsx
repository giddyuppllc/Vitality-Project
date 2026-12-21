import Link from 'next/link'
import { Bot, Search } from 'lucide-react'
import { EmptyRow, Pager, buttonCls, fmtDateTime, hrefWith, inputCls, tdCls, thCls } from '@/components/admin/list-kit'
import { listChatSessions } from '@/lib/admin/chat-transcripts'

export const dynamic = 'force-dynamic'

export default async function ChatTranscriptsPage({ searchParams }: { searchParams: Promise<{ q?: string; from?: string; to?: string; page?: string }> }) {
  const sp = await searchParams
  const q = (sp.q ?? '').trim()
  const from = sp.from ?? ''
  const to = sp.to ?? ''
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)
  const list = await listChatSessions({ q, from, to, page })
  const base = '/admin/chats'
  const filtered = !!(q || from || to)

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Bot className="w-6 h-6 text-brand-400" /> AI chat transcripts
        </h1>
        <p className="text-white/40 mt-1 max-w-2xl">
          Conversations with the storefront assistant, read-only. Use them to see what shoppers ask and where the answers fall short.
        </p>
      </div>

      <form method="get" action={base} className="glass rounded-2xl p-4 mb-4 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <label htmlFor="chat-q" className="block text-xs text-white/40 mb-1">Words in the conversation</label>
          <input id="chat-q" name="q" defaultValue={q} placeholder="e.g. shipping, Zelle, order" className={`${inputCls} w-full`} />
        </div>
        <div>
          <label htmlFor="chat-from" className="block text-xs text-white/40 mb-1">From</label>
          <input id="chat-from" type="date" name="from" defaultValue={from} className={inputCls} />
        </div>
        <div>
          <label htmlFor="chat-to" className="block text-xs text-white/40 mb-1">To</label>
          <input id="chat-to" type="date" name="to" defaultValue={to} className={inputCls} />
        </div>
        <button type="submit" className={buttonCls}><Search className="w-4 h-4" /> Filter</button>
        {filtered ? <Link href={base} className="text-sm text-white/50 hover:text-white px-2 py-2">Clear</Link> : null}
      </form>

      <p className="text-xs text-white/40 mb-2">{list.matching.toLocaleString()} conversation{list.matching === 1 ? '' : 's'}</p>
      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              <th className={thCls}>First question</th>
              <th className={thCls}>Shopper</th>
              <th className={`${thCls} text-right`}>Messages</th>
              <th className={thCls}>Last message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {list.sessions.map((s) => (
              <tr key={s.id} className="hover:bg-white/[0.02]">
                <td className={`${tdCls} max-w-md`}>
                  <Link href={`/admin/chats/${s.id}`} className="font-medium hover:text-brand-400 line-clamp-2">
                    {s.firstQuestion ?? 'Conversation'}
                  </Link>
                </td>
                <td className={`${tdCls} text-white/60`}>
                  {s.user ? (
                    <Link href={`/admin/customers/${s.user.id}`} className="hover:text-brand-400">
                      {s.user.name || s.user.email}
                    </Link>
                  ) : (
                    'Not signed in'
                  )}
                </td>
                <td className={`${tdCls} text-right tabular-nums`}>{s.messageCount}</td>
                <td className={`${tdCls} text-white/60 whitespace-nowrap`}>{fmtDateTime(s.updatedAt)}</td>
              </tr>
            ))}
            {list.sessions.length === 0 && (
              <EmptyRow colSpan={4}>{filtered ? 'No conversations match these filters.' : 'No one has used the chat assistant yet.'}</EmptyRow>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={list.page} pages={list.pages} href={(n) => hrefWith(base, { q, from, to, page: n > 1 ? n : null })} />
    </div>
  )
}
