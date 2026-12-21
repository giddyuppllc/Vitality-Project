'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Flag, Loader2, Pencil, Quote, Reply, ShieldAlert, Trash2 } from 'lucide-react'
import type { CommentView } from '@/lib/vip/feed'
import { renderPostBody } from '@/lib/vip/text'
import { Avatar, TierBadge, timeAgo } from './ui'
import { LikeButton } from './post-card'
import { ReportDialog } from './report-dialog'
import { MentionTextarea } from './mention-textarea'
import { moderatorRemove } from './safety'

function CommentEditor({ c, onDone }: { c: CommentView; onDone: () => void }) {
  const router = useRouter()
  const [body, setBody] = useState(c.body)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/vip/comments/${c.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(false)
    if (!res?.ok) {
      setError(data?.error || 'Could not save.')
      return
    }
    onDone()
    router.refresh()
  }
  return (
    <form onSubmit={save} className="mt-1 flex flex-col gap-2">
      <label>
        <span className="sr-only">Edit comment</span>
        <MentionTextarea
          value={body}
          onValueChange={setBody}
          rows={2}
          maxLength={2000}
          autoFocus
          className="vip-focus w-full resize-y rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white"
        />
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="vip-focus rounded-lg px-3 py-1.5 text-sm text-white/60 hover:bg-white/[0.06]">
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !body.trim() || body.trim() === c.body}
          className="vip-focus inline-flex items-center gap-2 rounded-lg bg-brand-500 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-40"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Save
        </button>
      </div>
    </form>
  )
}

export function CommentForm({
  postId,
  parentId,
  onDone,
  autoFocus,
  placeholder = 'Write a comment',
  initialBody = '',
}: {
  postId: string
  parentId?: string
  /** Prefilled text (a quoted comment). */
  initialBody?: string
  onDone?: () => void
  autoFocus?: boolean
  placeholder?: string
}) {
  const router = useRouter()
  const [body, setBody] = useState(initialBody)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/vip/posts/${postId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body, parentId }),
    })
    const data = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) {
      setError(data.error || 'Could not comment.')
      return
    }
    setBody('')
    onDone?.()
    router.refresh()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label>
        <span className="sr-only">{placeholder}</span>
        <MentionTextarea
          value={body}
          onValueChange={setBody}
          rows={initialBody ? 4 : 2}
          maxLength={2000}
          autoFocus={autoFocus}
          placeholder={placeholder}
          className="vip-focus w-full resize-y rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white placeholder:text-white/40"
        />
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="flex justify-end gap-2">
        {onDone && (
          <button type="button" onClick={onDone} className="vip-focus rounded-lg px-3 py-1.5 text-sm text-white/60 hover:bg-white/[0.06]">
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={busy || !body.trim()}
          className="vip-focus inline-flex items-center gap-2 rounded-lg bg-brand-500 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-40"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {parentId ? 'Reply' : 'Comment'}
        </button>
      </div>
    </form>
  )
}

/** A reply that starts with the quoted comment (up to 280 characters, quote lines stripped). */
function quoteOf(c: CommentView): string {
  const own = c.body
    .split(/\r?\n/)
    .filter((l) => !/^>/.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  const cut = own.length > 280 ? `${own.slice(0, 277)}…` : own
  return `> ${c.author.displayName}: ${cut}\n\n${c.author.username ? `@${c.author.username} ` : ''}`
}

function CommentItem({
  c,
  postId,
  viewerId,
  isReply,
  canModerate,
}: {
  c: CommentView
  postId: string
  viewerId: string
  isReply?: boolean
  canModerate?: boolean
}) {
  const router = useRouter()
  const [replying, setReplying] = useState(false)
  const [quoting, setQuoting] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [editing, setEditing] = useState(false)
  const mine = c.author.id === viewerId

  async function teamRemove() {
    if (await moderatorRemove({ commentId: c.id })) router.refresh()
  }

  if (c.deleted && !canModerate) {
    return (
      <li className={isReply ? 'mt-3' : ''}>
        <p className="rounded-2xl bg-white/[0.03] px-3.5 py-2.5 text-sm italic text-white/45">This comment was deleted.</p>
        {c.replies.length > 0 && (
          <ul className="mt-1 border-l border-white/[0.08] pl-3" aria-label="Replies">
            {c.replies.map((r) => (
              <CommentItem key={r.id} c={r} postId={postId} viewerId={viewerId} isReply canModerate={canModerate} />
            ))}
          </ul>
        )}
      </li>
    )
  }

  async function remove() {
    if (!confirm('Delete this comment?')) return
    const res = await fetch(`/api/vip/comments/${c.id}`, { method: 'DELETE' })
    if (res.ok) router.refresh()
  }

  return (
    <li className={isReply ? 'mt-3' : ''}>
      <div className="flex gap-3">
        <Link href={`/members/${c.author.id}`} tabIndex={-1} aria-hidden="true">
          <Avatar name={c.author.displayName} src={c.author.avatarUrl} size={isReply ? 30 : 36} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="rounded-2xl bg-white/[0.045] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Link href={`/members/${c.author.id}`} className="text-sm font-semibold hover:underline">
                {c.author.displayName}
              </Link>
              <TierBadge tier={c.author.tier} admin={c.author.isAdmin} />
              {c.hidden && <span className="text-[11px] font-semibold text-amber-200">hidden</span>}
              {c.deleted && <span className="text-[11px] font-semibold text-amber-200">deleted by author</span>}
              {c.editedAt && <span className="text-[11px] text-white/40" title={`Edited ${new Date(c.editedAt).toLocaleString('en-US')}`}>edited</span>}
            </div>
            {editing ? (
              <CommentEditor c={c} onDone={() => setEditing(false)} />
            ) : (
              <div className="vip-body mt-1 text-sm text-white/85" dangerouslySetInnerHTML={{ __html: renderPostBody(c.body) }} />
            )}
          </div>
          <div className="mt-1 flex items-center gap-1 pl-1 text-xs text-white/45">
            <time dateTime={c.createdAt} className="mr-1">{timeAgo(c.createdAt)}</time>
            <LikeButton
              target={{ commentId: c.id }}
              initialLiked={c.likedByMe}
              initialCount={c.likeCount}
              initialKind={c.myReaction}
              initialCounts={c.reactionCounts}
              size="sm"
            />
            <button
              type="button"
              onClick={() => {
                setQuoting(false)
                setReplying((r) => !r || quoting)
              }}
              className="vip-focus inline-flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-white/[0.05] hover:text-white"
            >
              <Reply className="h-3.5 w-3.5" aria-hidden="true" /> Reply
            </button>
            {!c.deleted && c.body && (
              <button
                type="button"
                onClick={() => {
                  setQuoting(true)
                  setReplying(true)
                }}
                className="vip-focus inline-flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-white/[0.05] hover:text-white"
              >
                <Quote className="h-3.5 w-3.5" aria-hidden="true" /> Quote
              </button>
            )}
            {mine ? (
              <>
                {!c.deleted && (
                  <button type="button" onClick={() => setEditing((e) => !e)} className="vip-focus inline-flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-white/[0.05] hover:text-white">
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                  </button>
                )}
                <button type="button" onClick={remove} className="vip-focus inline-flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-white/[0.05] hover:text-white">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setReporting(true)} className="vip-focus inline-flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-white/[0.05] hover:text-white">
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" /> Report
                </button>
                {canModerate && !c.hidden && (
                  <button type="button" onClick={teamRemove} className="vip-focus inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-amber-200/80 hover:bg-white/[0.05] hover:text-amber-100">
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> Remove (team)
                  </button>
                )}
              </>
            )}
          </div>
          {replying && (
            <div className="mt-2">
              <CommentForm
                key={quoting ? 'q' : 'r'}
                postId={postId}
                parentId={c.id}
                autoFocus
                placeholder={`Reply to ${c.author.displayName}`}
                initialBody={quoting ? quoteOf(c) : ''}
                onDone={() => {
                  setReplying(false)
                  setQuoting(false)
                }}
              />
            </div>
          )}
          {c.replies.length > 0 && (
            <ul className="mt-1 border-l border-white/[0.08] pl-3" aria-label={`Replies to ${c.author.displayName}`}>
              {c.replies.map((r) => (
                <CommentItem key={r.id} c={r} postId={postId} viewerId={viewerId} isReply canModerate={canModerate} />
              ))}
            </ul>
          )}
        </div>
      </div>
      {reporting && <ReportDialog target={{ commentId: c.id }} onClose={() => setReporting(false)} />}
    </li>
  )
}

export function CommentThread({
  postId,
  comments,
  viewerId,
  canModerate = false,
}: {
  postId: string
  comments: CommentView[]
  viewerId: string
  canModerate?: boolean
}) {
  return (
    <section aria-label="Comments" className="vip-surface mt-3 p-4 sm:p-5">
      <CommentForm postId={postId} />
      {comments.length > 0 ? (
        <ul className="mt-5 space-y-4">
          {comments.map((c) => (
            <CommentItem key={c.id} c={c} postId={postId} viewerId={viewerId} canModerate={canModerate} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-white/45">No comments yet.</p>
      )}
    </section>
  )
}
