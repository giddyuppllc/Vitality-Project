'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { PostView } from '@/lib/vip/feed'
import { PostCard } from './post-card'

/**
 * Server renders the first page; this appends later pages from the JSON API
 * (/api/vip/posts by default, /api/vip/bookmarks for saved posts).
 */
export function FeedList({
  initial,
  initialCursor,
  query,
  viewerId,
  endpoint = '/api/vip/posts',
  canModerate = false,
  canHideInSpace = false,
}: {
  initial: PostView[]
  initialCursor: string | null
  query: { space?: string; q?: string; tab?: string; tag?: string; sort?: string }
  viewerId: string
  endpoint?: string
  canModerate?: boolean
  /** A space moderator viewing their space: "Hide (moderator)" on posts. */
  canHideInSpace?: boolean
}) {
  const [posts, setPosts] = useState(initial)
  const [cursor, setCursor] = useState(initialCursor)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)
  const loading = useRef(false)

  // Infinite scroll: the next page loads as the end of the list comes into
  // view. The button stays for keyboards, reduced motion and failed loads.
  useEffect(() => {
    const el = sentinel.current
    if (!el || !cursor || failed || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void more()
    }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-arm when the cursor moves
  }, [cursor, failed])

  async function more() {
    if (!cursor || loading.current) return
    loading.current = true
    setBusy(true)
    setFailed(false)
    const sp = new URLSearchParams({ cursor })
    for (const [k, v] of Object.entries(query)) if (v) sp.set(k, v)
    const res = await fetch(`${endpoint}?${sp}`).catch(() => null)
    if (!res?.ok) setFailed(true)
    else {
      const data = await res.json()
      setPosts((p) => [...p, ...data.posts.filter((n: PostView) => !p.some((o) => o.id === n.id))])
      setCursor(data.nextCursor)
    }
    setBusy(false)
    loading.current = false
  }

  return (
    <div className="space-y-3">
      {posts.map((p) => (
        <PostCard key={p.id} post={p} viewerId={viewerId} canModerate={canModerate} canHideInSpace={canHideInSpace} />
      ))}
      {cursor && (
        <div ref={sentinel} className="flex justify-center pt-2">
          <button
            type="button"
            onClick={more}
            disabled={busy}
            className="vip-focus inline-flex items-center gap-2 rounded-xl border border-white/12 px-4 py-2 text-sm font-medium text-white/75 hover:bg-white/[0.05]"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {failed ? 'Try again' : 'Load more'}
          </button>
          {failed && <p role="alert" className="sr-only">Could not load more posts.</p>}
        </div>
      )}
    </div>
  )
}
