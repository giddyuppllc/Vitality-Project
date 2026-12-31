import { ExternalLink, Lock, PlayCircle } from 'lucide-react'
import type { MembershipTier } from '@prisma/client'
import type { VideoCard } from '@/lib/vip/knowledge/videos'
import { TierBadge } from '@/components/vip/ui'
import { GLOBAL_LINKS } from '@/lib/vip/links'

/**
 * One library video: our own file through the members-only stream route
 * (HTML5 player, seeking via HTTP Range), a direct https file, a private
 * YouTube/Vimeo embed, or a plain link. Locked videos show the level they
 * open at, never a source.
 */
export function VideoPlayer({ video, className }: { video: VideoCard; className?: string }) {
  if (!video.allowed || !video.playback) return <LockedVideo minTier={video.minTier} posterUrl={video.posterUrl} className={className} />
  const p = video.playback
  const frame = `aspect-video overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl shadow-black/40 ${className ?? ''}`
  if (p.kind === 'file' || p.kind === 'direct') {
    return (
      <div className={frame}>
        <video
          controls
          playsInline
          preload="metadata"
          poster={video.posterUrl ?? undefined}
          className="h-full w-full bg-black"
          controlsList="nodownload"
          data-testid="knowledge-video"
          aria-label={`Video: ${video.title}`}
        >
          <source src={p.src} {...(p.kind === 'file' && p.mimeType !== 'video/quicktime' ? { type: p.mimeType } : {})} />
        </video>
      </div>
    )
  }
  if (p.kind === 'iframe') {
    return (
      <div className={frame}>
        <iframe
          src={p.src}
          title={`Video: ${video.title}`}
          className="h-full w-full"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          loading="lazy"
        />
      </div>
    )
  }
  return (
    <a
      href={p.href}
      target="_blank"
      rel="noopener noreferrer"
      className={`vip-focus inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:bg-white/[0.06] ${className ?? ''}`}
    >
      <PlayCircle className="h-4 w-4 text-brand-300" aria-hidden="true" /> Watch the video <ExternalLink className="h-3.5 w-3.5 text-white/50" aria-hidden="true" />
    </a>
  )
}

export function LockedVideo({ minTier, posterUrl, className }: { minTier: MembershipTier; posterUrl: string | null; className?: string }) {
  return (
    <div
      className={`relative isolate flex aspect-video flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-white/10 bg-[#070b14] p-6 text-center ${className ?? ''}`}
      data-testid="knowledge-video-locked"
    >
      {posterUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={posterUrl} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-25 blur-sm" />
      )}
      <Lock className="h-6 w-6 text-white/70" aria-hidden="true" />
      <p className="flex flex-wrap items-center justify-center gap-2 text-sm text-white/80">
        This video opens at <TierBadge tier={minTier} />
      </p>
      <a href={GLOBAL_LINKS.manageMembership()} className="text-sm font-semibold text-brand-300 hover:text-brand-200">
        Change level at vitalityproject.global →
      </a>
    </div>
  )
}
