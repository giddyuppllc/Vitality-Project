'use client'

import { useEffect, useState } from 'react'
import { Video } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Same window as the attendance rule (lib/vip/events.ts JOIN_EARLY_MS / isEventLive). */
const EARLY_MS = 15 * 60e3
const DEFAULT_LENGTH_MS = 3 * 3600e3

export type JoinPhase = 'early' | 'live' | 'ended'

export function joinPhase(startsAt: string, endsAt: string | null, now = Date.now()): JoinPhase {
  const start = new Date(startsAt).getTime()
  const end = endsAt ? new Date(endsAt).getTime() : start + DEFAULT_LENGTH_MS
  if (now > end) return 'ended'
  return now >= start - EARLY_MS ? 'live' : 'early'
}

/**
 * The session's Join button. For a member who RSVP'd, it turns into a
 * prominent "Join now" from 15 minutes before the start until the end (and
 * re-checks every 30 seconds, so an open page lights up on time). It always
 * goes through /api/vip/events/:id/join, which checks the member's level and
 * records attendance — the link itself is never in the page.
 */
export function JoinNow({
  eventId,
  startsAt,
  endsAt,
  going,
  hasLink,
}: {
  eventId: string
  startsAt: string
  endsAt: string | null
  going: boolean
  hasLink: boolean
}) {
  const [phase, setPhase] = useState<JoinPhase>(() => joinPhase(startsAt, endsAt))
  useEffect(() => {
    const t = setInterval(() => setPhase(joinPhase(startsAt, endsAt)), 30_000)
    return () => clearInterval(t)
  }, [startsAt, endsAt])
  if (phase === 'ended') return null
  const href = `/api/vip/events/${eventId}/join`

  if (!hasLink) {
    if (!going) return null
    const soon = new Date(startsAt).getTime() - Date.now() < 24 * 3600e3
    return soon ? (
      <span className="text-xs text-white/60" data-testid="join-pending">
        Join link not posted yet — we’ll let you know when it is.
      </span>
    ) : null
  }

  if (going && phase === 'live') {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="join-now"
        className="vip-focus inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-white shadow-[0_0_0_3px_rgba(16,185,129,0.25)] hover:bg-emerald-600"
      >
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/80" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
        </span>
        <Video className="h-4 w-4" aria-hidden="true" /> Join now
      </a>
    )
  }

  return (
    <span className="inline-flex flex-col">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn('vip-focus inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 px-3.5 text-sm font-medium hover:bg-white/[0.06]')}
      >
        <Video className="h-4 w-4" aria-hidden="true" /> Join link
      </a>
      {going && phase === 'early' && <span className="mt-1 text-[11px] text-white/55">Join now opens 15 minutes before the start.</span>}
    </span>
  )
}
