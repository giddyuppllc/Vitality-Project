import Link from 'next/link'
import { requireAdminPage } from '@/lib/vip/page-gate'
import { communityInsights, INSIGHT_WINDOWS } from '@/lib/vip/insights'
import { vipBaseUrl } from '@/lib/vip/email-prefs'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

/** How alive the community is: activity totals, a daily chart, top posts, spaces and contributors. */
export default async function AdminVipInsightsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  await requireAdminPage()
  const d = Number((await searchParams).days)
  const days = (INSIGHT_WINDOWS as readonly number[]).includes(d) ? d : 30
  const i = await communityInsights(days)
  const vip = vipBaseUrl()
  const max = Math.max(1, ...i.daily.map((x) => x.posts + x.comments))
  const stats: Array<[string, number]> = [
    ['Active members', i.activeMembers],
    ['Active in the last day', i.activeToday],
    ['New members', i.newMembers],
    ['Posts', i.posts],
    ['Comments', i.comments],
    ['Reactions', i.reactions],
    ['Poll votes', i.pollVotes],
    ['Direct messages', i.messages],
    ['Session RSVPs', i.rsvps],
  ]
  return (
    <div className="space-y-5">
      <nav className="flex gap-1.5" aria-label="Window">
        {INSIGHT_WINDOWS.map((w) => (
          <Link key={w} href={`/admin/vip/insights?days=${w}`} aria-current={w === days ? 'page' : undefined} className={cn('rounded-lg px-3 py-1.5 text-xs font-medium', w === days ? 'bg-brand-500/20 text-brand-100' : 'bg-white/5 text-white/60 hover:text-white')}>
            Last {w} days
          </Link>
        ))}
      </nav>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map(([k, v]) => (
          <div key={k} className="glass rounded-2xl p-4">
            <dt className="text-xs uppercase tracking-wider text-white/40">{k}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums">{v.toLocaleString('en-US')}</dd>
          </div>
        ))}
      </dl>
      <section className="glass rounded-2xl p-5" aria-labelledby="daily-h">
        <h2 id="daily-h" className="font-semibold">Posts and comments per day</h2>
        <p className="mb-3 text-xs text-white/40"><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-brand-400" />posts <span className="ml-3 mr-1 inline-block h-2 w-2 rounded-sm bg-brand-400/35" />comments</p>
        <div className="flex h-40 items-end gap-[2px]" role="img" aria-label={`Daily posts and comments over ${days} days`}>
          {i.daily.map((x) => (
            <div key={x.day} className="flex h-full flex-1 flex-col justify-end" title={`${x.day}: ${x.posts} posts, ${x.comments} comments`}>
              <div className="rounded-t-[2px] bg-brand-400/35" style={{ height: `${(x.comments / max) * 100}%` }} />
              <div className="bg-brand-400" style={{ height: `${(x.posts / max) * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-white/35">
          <span>{i.daily[0]?.day}</span>
          <span>{i.daily[i.daily.length - 1]?.day}</span>
        </div>
      </section>
      <div className="grid gap-5 lg:grid-cols-3">
        <section className="glass rounded-2xl p-5 lg:col-span-2" aria-labelledby="top-h">
          <h2 id="top-h" className="mb-3 font-semibold">Top posts</h2>
          {i.topPosts.length === 0 ? (
            <p className="text-sm text-white/40">No posts in this window.</p>
          ) : (
            <ol className="space-y-2">
              {i.topPosts.map((p) => (
                <li key={p.id} className="rounded-xl bg-white/[0.03] p-3 text-sm">
                  <a href={`${vip}/posts/${p.id}`} className="line-clamp-2 hover:underline">{p.excerpt}</a>
                  <p className="mt-1 text-xs text-white/45">{p.author} · {p.reactions} reactions · {p.comments} comments</p>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="glass rounded-2xl p-5" aria-labelledby="con-h">
          <h2 id="con-h" className="mb-3 font-semibold">Top contributors</h2>
          {i.topContributors.length === 0 ? (
            <p className="text-sm text-white/40">Nobody has posted in this window.</p>
          ) : (
            <ol className="space-y-2 text-sm">
              {i.topContributors.map((c) => (
                <li key={c.userId} className="flex justify-between gap-2">
                  <Link href={`/admin/vip/members/${c.userId}`} className="truncate hover:underline">{c.name}</Link>
                  <span className="shrink-0 text-xs text-white/45">{c.posts} posts · {c.comments} comments</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      <section className="glass rounded-2xl p-5" aria-labelledby="sp-h">
        <h2 id="sp-h" className="mb-3 font-semibold">Spaces</h2>
        {i.spaces.length === 0 ? (
          <p className="text-sm text-white/40">No spaces yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wider text-white/40"><th className="py-2">Space</th><th className="py-2 text-right">Posts</th><th className="py-2 text-right">Members</th></tr></thead>
            <tbody className="divide-y divide-white/5">
              {i.spaces.map((s) => (
                <tr key={s.slug}><td className="py-2"># {s.name}</td><td className="py-2 text-right tabular-nums">{s.posts}</td><td className="py-2 text-right tabular-nums">{s.members}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
