import Link from 'next/link'
import { Lock, Sparkles } from 'lucide-react'
import type { TopicCard } from '@/lib/vip/knowledge/topics'
import { TierBadge } from '@/components/vip/ui'

export function TopicTile({ topic }: { topic: TopicCard }) {
  return (
    <Link href={`/research/${topic.slug}`} className="vip-surface vip-focus group flex h-full flex-col overflow-hidden" data-testid="topic-tile">
      {topic.coverImage ? (
        <span className="block aspect-[16/7] overflow-hidden bg-[#070b14]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={topic.coverImage}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        </span>
      ) : (
        <span className="block h-2 bg-gradient-to-r from-brand-500/60 via-sky-400/40 to-transparent" aria-hidden="true" />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-4">
        <span className="flex flex-wrap items-center gap-2">
          {topic.featured && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#ead7a8]">
              <Sparkles className="h-3 w-3" aria-hidden="true" /> Featured
            </span>
          )}
          {!topic.allowed && (
            <>
              <Lock className="h-3.5 w-3.5 text-white/60" aria-label="Locked" />
              <TierBadge tier={topic.minTier} />
            </>
          )}
        </span>
        <span className="font-bold leading-snug">{topic.title}</span>
        {topic.summary && <span className="line-clamp-3 text-sm leading-snug text-white/65">{topic.summary}</span>}
        {topic.tags.length > 0 && (
          <span className="mt-auto flex flex-wrap gap-1.5 pt-2">
            {topic.tags.slice(0, 4).map((t) => (
              <span key={t} className="rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-white/60">#{t}</span>
            ))}
          </span>
        )}
      </span>
    </Link>
  )
}
