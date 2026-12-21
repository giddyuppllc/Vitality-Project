'use client'

import { useEffect, useRef, useState } from 'react'
import { History, Loader2, X } from 'lucide-react'
import { renderPostBody } from '@/lib/vip/text'

interface Version {
  body: string
  replacedAt: string | null
}

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** The "edited" marker on a post; opens every earlier version. */
export function EditedMarker({ postId, editedAt }: { postId: string; editedAt: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="vip-focus rounded hover:text-white/80 hover:underline" title={`Edited ${new Date(editedAt).toLocaleString('en-US')} — see earlier versions`}>
        edited
      </button>
      {open && <EditHistoryDialog postId={postId} onClose={() => setOpen(false)} />}
    </>
  )
}

function EditHistoryDialog({ postId, onClose }: { postId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [data, setData] = useState<{ current: Version; earlier: Version[]; createdAt: string } | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    fetch(`/api/vip/posts/${postId}/history`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setError(true))
  }, [postId])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="hist-title"
      className="vip-surface-strong m-auto w-[min(36rem,calc(100vw-2rem))] max-h-[80vh] overflow-y-auto p-0 text-white backdrop:bg-black/60"
    >
      <div className="sticky top-0 flex items-center justify-between border-b border-white/[0.07] bg-[#0f1729] px-5 py-3">
        <h2 id="hist-title" className="flex items-center gap-2 font-semibold">
          <History className="h-4 w-4 text-brand-300" aria-hidden="true" /> Edit history
        </h2>
        <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="vip-focus grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:bg-white/[0.06] hover:text-white">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="space-y-4 p-5">
        {error && <p role="alert" className="text-sm text-red-300">Couldn’t load the history.</p>}
        {!data && !error && <Loader2 className="mx-auto h-5 w-5 animate-spin text-white/50" aria-label="Loading" />}
        {data && (
          <ol className="space-y-4">
            <li>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-emerald-200/80">Now</p>
              <div className="vip-body rounded-xl bg-white/[0.04] p-3 text-sm text-white/90" dangerouslySetInnerHTML={{ __html: renderPostBody(data.current.body, { hashtags: true }) }} />
            </li>
            {data.earlier.map((v, i) => (
              <li key={i}>
                <p className="mb-1 text-xs text-white/50">
                  {i === data.earlier.length - 1 ? `Original, posted ${when(data.createdAt)}` : 'Earlier version'} · replaced {when(v.replacedAt!)}
                </p>
                <div className="vip-body rounded-xl border border-white/[0.06] p-3 text-sm text-white/70" dangerouslySetInnerHTML={{ __html: renderPostBody(v.body) }} />
              </li>
            ))}
            {data.earlier.length === 0 && <li className="text-sm text-white/55">Only the photos or video link were changed; the text is the same as when it was posted.</li>}
          </ol>
        )}
      </div>
    </dialog>
  )
}
