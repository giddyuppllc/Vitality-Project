'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, ImagePlus, ListChecks, Loader2, Plus, Video, X } from 'lucide-react'
import { MAX_POLL_OPTIONS, MAX_POLL_OPTION_CHARS, MIN_POLL_OPTIONS, POLL_DURATIONS } from '@/lib/vip/poll-limits'
import { Avatar } from './ui'
import { MentionTextarea } from './mention-textarea'
import { uploadVipImage } from './upload'

export const MAX_POST_IMAGES = 6

const DRAFT_KEY = 'vip:draft:post'
const DRAFT_TTL_MS = 14 * 86400e3
interface Draft {
  body: string
  videoUrl: string
  pollOptions: string[] | null
  at: number
}

/** Photo thumbnails with remove buttons (composer + post editor). */
export function ImageTray({ images, onRemove }: { images: string[]; onRemove: (url: string) => void }) {
  if (!images.length) return null
  return (
    <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Attached photos">
      {images.map((url, i) => (
        <li key={url} className="relative aspect-square">
          {/* eslint-disable-next-line @next/next/no-img-element -- members-only media route */}
          <img src={url} alt={`Attached photo ${i + 1}`} className="h-full w-full rounded-xl border border-white/10 object-cover" />
          <button
            type="button"
            onClick={() => onRemove(url)}
            aria-label={`Remove photo ${i + 1}`}
            className="vip-focus absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-black/75"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function Composer({
  viewerName,
  viewerAvatar,
  spaces,
  defaultSpaceId,
  isAdmin,
}: {
  viewerName: string
  viewerAvatar: string | null
  spaces: { id: string; name: string; adminOnly: boolean }[]
  defaultSpaceId?: string | null
  isAdmin: boolean
}) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [body, setBody] = useState('')
  const [spaceId, setSpaceId] = useState(defaultSpaceId ?? '')
  const [images, setImages] = useState<string[]>([])
  const [showVideo, setShowVideo] = useState(false)
  const [videoUrl, setVideoUrl] = useState('')
  const [announce, setAnnounce] = useState(false)
  const [showPoll, setShowPoll] = useState(false)
  const [pollOptions, setPollOptions] = useState<string[]>(['', ''])
  const [pollDays, setPollDays] = useState<number | null>(3)
  const [showSchedule, setShowSchedule] = useState(false)
  const [scheduleAt, setScheduleAt] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [earned, setEarned] = useState<string | null>(null)
  const postable = spaces.filter((s) => isAdmin || !s.adminOnly)
  const [draftNote, setDraftNote] = useState<string | null>(null)
  const restored = useRef(false)

  // Drafts: an unsent post is kept on this device (text, video link, poll)
  // and comes back when the member returns. Photos are not kept (they are
  // uploads tied to the session's tray).
  useEffect(() => {
    if (restored.current) return
    restored.current = true
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY)
      if (!raw) return
      const d = JSON.parse(raw) as Draft
      if (!d || typeof d.body !== 'string' || Date.now() - (d.at ?? 0) > DRAFT_TTL_MS) {
        window.localStorage.removeItem(DRAFT_KEY)
        return
      }
      setBody(d.body)
      if (d.videoUrl) {
        setVideoUrl(d.videoUrl)
        setShowVideo(true)
      }
      if (Array.isArray(d.pollOptions) && d.pollOptions.length >= MIN_POLL_OPTIONS) {
        setPollOptions(d.pollOptions.slice(0, MAX_POLL_OPTIONS).map(String))
        setShowPoll(true)
      }
      if (d.body.trim()) setDraftNote('Draft restored')
    } catch {
      // private mode / storage off: drafts just aren't kept
    }
  }, [])

  useEffect(() => {
    if (!restored.current) return
    const t = setTimeout(() => {
      try {
        const empty = !body.trim() && !videoUrl.trim() && !(showPoll && pollOptions.some((o) => o.trim()))
        if (empty) window.localStorage.removeItem(DRAFT_KEY)
        else {
          const d: Draft = { body, videoUrl: showVideo ? videoUrl : '', pollOptions: showPoll ? pollOptions : null, at: Date.now() }
          window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d))
          setDraftNote('Draft saved on this device')
        }
      } catch {
        // storage full or off
      }
    }, 600)
    return () => clearTimeout(t)
  }, [body, videoUrl, showVideo, showPoll, pollOptions])

  function discardDraft() {
    try {
      window.localStorage.removeItem(DRAFT_KEY)
    } catch {}
    setBody('')
    setVideoUrl('')
    setShowVideo(false)
    setShowPoll(false)
    setPollOptions(['', ''])
    setDraftNote(null)
  }

  async function addFiles(files: File[]) {
    setError(null)
    const room = MAX_POST_IMAGES - images.length
    if (files.length > room) setError(`Add up to ${MAX_POST_IMAGES} photos.`)
    const take = files.slice(0, Math.max(0, room))
    setUploading((n) => n + take.length)
    await Promise.all(
      take.map(async (f) => {
        const r = await uploadVipImage(f)
        setUploading((n) => n - 1)
        if (r.ok) setImages((cur) => (cur.length < MAX_POST_IMAGES && !cur.includes(r.url) ? [...cur, r.url] : cur))
        else setError(r.error)
      }),
    )
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setEarned(null)
    const res = await fetch('/api/vip/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        body,
        spaceId: spaceId || null,
        images,
        videoUrl: showVideo && videoUrl.trim() ? videoUrl.trim() : null,
        isAnnouncement: announce,
        poll: showPoll ? { options: pollOptions.map((o) => o.trim()).filter(Boolean), closesInDays: pollDays } : null,
        scheduledFor: isAdmin && showSchedule && scheduleAt ? new Date(scheduleAt).toISOString() : null,
      }),
    })
    const data = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) {
      setError(data.error || 'Could not post.')
      return
    }
    const pts = (data.points?.firstPost ?? 0) + (data.points?.postDay ?? 0)
    if (data.scheduledFor) setEarned(`Scheduled for ${new Date(data.scheduledFor).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`)
    else if (pts > 0) setEarned(`Posted · +${pts} points`)
    setShowSchedule(false)
    setScheduleAt('')
    setBody('')
    setImages([])
    setVideoUrl('')
    setShowVideo(false)
    setAnnounce(false)
    setShowPoll(false)
    setPollOptions(['', ''])
    setPollDays(3)
    try {
      window.localStorage.removeItem(DRAFT_KEY)
    } catch {}
    setDraftNote(null)
    router.refresh()
  }

  return (
    <form onSubmit={submit} className="vip-surface p-4 sm:p-5" aria-label="New post">
      <div className="flex gap-3">
        <Avatar name={viewerName} src={viewerAvatar} size={40} />
        <label className="min-w-0 flex-1">
          <span className="sr-only">Write a post</span>
          <MentionTextarea
            value={body}
            onValueChange={setBody}
            rows={body.length > 80 ? 5 : 2}
            maxLength={5000}
            placeholder={showPoll ? 'Ask your question…' : 'Share a win, a check-in or a question…'}
            className="vip-focus w-full resize-y rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[15px] text-white placeholder:text-white/40"
          />
        </label>
      </div>

      <div className="sm:pl-[52px]">
        <ImageTray images={images} onRemove={(u) => setImages((cur) => cur.filter((x) => x !== u))} />
        {showVideo && (
          <label className="mt-3 block text-sm text-white/70">
            YouTube or Vimeo link
            <input
              type="url"
              inputMode="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=…"
              className="vip-focus mt-1.5 h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/40"
            />
          </label>
        )}
        {showPoll && (
          <fieldset className="vip-swap mt-3 block rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-white/50">Poll options</legend>
            <ul className="space-y-2">
              {pollOptions.map((o, i) => (
                <li key={i} className="flex items-center gap-2">
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Option {i + 1}</span>
                    <input
                      value={o}
                      maxLength={MAX_POLL_OPTION_CHARS}
                      onChange={(e) => setPollOptions((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder={`Option ${i + 1}`}
                      className="vip-focus h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/40"
                    />
                  </label>
                  {pollOptions.length > MIN_POLL_OPTIONS && (
                    <button
                      type="button"
                      onClick={() => setPollOptions((cur) => cur.filter((_, j) => j !== i))}
                      aria-label={`Remove option ${i + 1}`}
                      className="vip-focus grid h-8 w-8 place-items-center rounded-lg text-white/50 hover:bg-white/[0.06] hover:text-white"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {pollOptions.length < MAX_POLL_OPTIONS && (
                <button
                  type="button"
                  onClick={() => setPollOptions((cur) => [...cur, ''])}
                  className="vip-focus inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-brand-300 hover:bg-white/[0.05] hover:text-brand-200"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" /> Add option
                </button>
              )}
              <label className="ml-auto text-sm text-white/60">
                <span className="mr-1.5">Closes</span>
                <select
                  value={pollDays ?? ''}
                  onChange={(e) => setPollDays(e.target.value ? Number(e.target.value) : null)}
                  className="vip-focus h-8 rounded-lg border border-white/10 bg-[#161a33] px-2 text-sm text-white/80"
                >
                  {POLL_DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      in {d} day{d === 1 ? '' : 's'}
                    </option>
                  ))}
                  <option value="">never</option>
                </select>
              </label>
            </div>
          </fieldset>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
        {earned && <p role="status" className="mt-2 text-sm text-emerald-300">{earned}</p>}
        {draftNote && !earned && (
          <p className="mt-2 flex items-center gap-2 text-xs text-white/45" aria-live="polite">
            {draftNote}
            <button type="button" onClick={discardDraft} className="vip-focus rounded text-white/55 underline-offset-2 hover:text-white hover:underline">
              Discard
            </button>
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 sm:pl-[52px]">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            if (files.length) addFiles(files)
            e.target.value = ''
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading > 0 || images.length >= MAX_POST_IMAGES}
          className="vip-focus inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-white/70 hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
        >
          {uploading > 0 ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="h-4 w-4" aria-hidden="true" />}
          Photos{images.length ? ` ${images.length}/${MAX_POST_IMAGES}` : ''}
        </button>
        <button
          type="button"
          onClick={() => setShowVideo((v) => !v)}
          aria-pressed={showVideo}
          className="vip-focus inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-white/70 hover:bg-white/[0.06] hover:text-white"
        >
          <Video className="h-4 w-4" aria-hidden="true" />
          Video
        </button>
        <button
          type="button"
          onClick={() => setShowPoll((v) => !v)}
          aria-pressed={showPoll}
          className={`vip-focus inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-white/[0.06] hover:text-white ${showPoll ? 'bg-white/[0.06] text-white' : 'text-white/70'}`}
        >
          <ListChecks className="h-4 w-4" aria-hidden="true" />
          Poll
        </button>
        {postable.length > 0 && (
          <label className="text-sm text-white/60">
            <span className="sr-only">Space</span>
            <select
              value={spaceId}
              onChange={(e) => setSpaceId(e.target.value)}
              className="vip-focus h-8 max-w-[11rem] rounded-lg border border-white/10 bg-[#161a33] px-2 text-sm text-white/80"
            >
              <option value="">General</option>
              {postable.map((s) => (
                <option key={s.id} value={s.id}>
                  # {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {isAdmin && (
          <label className="inline-flex items-center gap-1.5 text-sm text-white/60">
            <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} className="accent-brand-500" />
            Announcement
          </label>
        )}
        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowSchedule((v) => !v)}
            aria-pressed={showSchedule}
            className={`vip-focus inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-white/[0.06] hover:text-white ${showSchedule ? 'bg-white/[0.06] text-white' : 'text-white/70'}`}
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Schedule
          </button>
        )}
        {isAdmin && showSchedule && (
          <label className="vip-swap inline-flex items-center gap-1.5 text-sm text-white/60">
            <span className="sr-only">Publish at</span>
            <input
              type="datetime-local"
              value={scheduleAt}
              onChange={(e) => setScheduleAt(e.target.value)}
              className="vip-focus h-8 rounded-lg border border-white/10 bg-[#161a33] px-2 text-sm text-white/80 [color-scheme:dark]"
            />
          </label>
        )}
        <button
          type="submit"
          disabled={busy || uploading > 0 || !body.trim() || (showPoll && pollOptions.filter((o) => o.trim()).length < MIN_POLL_OPTIONS)}
          className="vip-focus ml-auto inline-flex h-9 items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-40"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {isAdmin && showSchedule && scheduleAt ? 'Schedule' : 'Post'}
        </button>
      </div>
    </form>
  )
}
