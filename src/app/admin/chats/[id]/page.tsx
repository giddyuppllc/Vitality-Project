import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Bot, User } from 'lucide-react'
import { fmtDateTime } from '@/components/admin/list-kit'
import { getChatTranscript } from '@/lib/admin/chat-transcripts'

export const dynamic = 'force-dynamic'

export default async function ChatTranscriptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const t = await getChatTranscript(id)
  if (!t) notFound()

  return (
    <div className="max-w-3xl">
      <Link href="/admin/chats" className="inline-flex items-center gap-1.5 text-sm text-white/40 hover:text-white mb-4">
        <ArrowLeft className="w-4 h-4" /> All transcripts
      </Link>
      <div className="glass rounded-2xl p-5 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Conversation</h1>
          <p className="text-sm text-white/40 mt-0.5">
            Started {fmtDateTime(t.createdAt)} · {t.messages.length} message{t.messages.length === 1 ? '' : 's'}
          </p>
        </div>
        {t.user ? (
          <Link href={`/admin/customers/${t.user.id}`} className="text-sm text-brand-400 hover:text-brand-300">
            {t.user.name || t.user.email} →
          </Link>
        ) : (
          <span className="text-sm text-white/40">Shopper was not signed in</span>
        )}
      </div>

      <ol className="space-y-3">
        {t.messages.map((m) => {
          const mine = m.role === 'user'
          return (
            <li key={m.id} className={`flex gap-3 ${mine ? '' : 'flex-row-reverse text-right'}`}>
              <span className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${mine ? 'bg-white/10' : 'bg-brand-500/20'}`}>
                {mine ? <User className="w-4 h-4 text-white/70" /> : <Bot className="w-4 h-4 text-brand-300" />}
              </span>
              <div className={`rounded-2xl px-4 py-3 max-w-[85%] text-left ${mine ? 'bg-white/5' : 'bg-brand-500/10 border border-brand-400/20'}`}>
                <p className="text-sm whitespace-pre-wrap break-words">{m.content}</p>
                <p className="text-[11px] text-white/35 mt-1.5">
                  {mine ? 'Shopper' : 'Assistant'} · {fmtDateTime(m.createdAt)}
                </p>
              </div>
            </li>
          )
        })}
        {t.messages.length === 0 ? <li className="text-sm text-white/40">This conversation has no messages.</li> : null}
      </ol>
    </div>
  )
}
