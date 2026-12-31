import Link from 'next/link'
import { Lock, PlayCircle } from 'lucide-react'
import type { VideoCard } from '@/lib/vip/knowledge/videos'
import { formatDuration } from '@/lib/vip/knowledge/shared'
import { TierBadge } from '@/components/vip/ui'
import { VideoPlayer } from './video-player'

/** Library grid card → the video's own page. */
export function VideoTile({ video }: { video: VideoCard }) {
  const dur = formatDuration(video.durationSeconds)
  return (
    <Link href={`/videos/${video.id}`} className="vip-surface vip-focus group flex h-full flex-col overflow-hidden" data-testid="video-tile">
      <span className="relative block aspect-video overflow-hidden bg-[#070b14]">
        {video.posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={video.posterUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-500/25 via-[#0d1424] to-[#070b14]" aria-hidden="true" />
        )}
        <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
          {video.allowed ? (
            <PlayCircle className="h-12 w-12 text-white/90 drop-shadow-lg transition-transform duration-300 group-hover:scale-110 motion-reduce:transition-none" />
          ) : (
            <Lock className="h-8 w-8 text-white/80 drop-shadow-lg" />
          )}
        </span>
        {dur && <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums">{dur}</span>}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1 p-4">
        <span className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">
          {video.category && <span>{video.category}</span>}
          {!video.allowed && <TierBadge tier={video.minTier} />}
        </span>
        <span className="font-bold leading-snug">{video.title}</span>
        {video.description && <span className="line-clamp-2 text-sm leading-snug text-white/65">{video.description}</span>}
      </span>
    </Link>
  )
}

/** "Videos" section embedded on a topic, a product synopsis or a lesson. */
export function VideoEmbeds({ videos, heading = 'Videos' }: { videos: VideoCard[]; heading?: string }) {
  if (videos.length === 0) return null
  return (
    <section className="mb-6" aria-label={heading} data-testid="video-embeds">
      <h2 className="mb-3 text-lg font-bold">{heading}</h2>
      <ul className="space-y-5">
        {videos.map((v) => (
          <li key={v.id}>
            <VideoPlayer video={v} />
            <p className="mt-2 font-semibold">
              <Link href={`/videos/${v.id}`} className="vip-focus hover:text-brand-200">{v.title}</Link>
              {formatDuration(v.durationSeconds) && <span className="ml-2 text-xs font-normal text-white/50">{formatDuration(v.durationSeconds)}</span>}
            </p>
            {v.description && <p className="mt-0.5 line-clamp-3 text-sm text-white/65">{v.description}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
