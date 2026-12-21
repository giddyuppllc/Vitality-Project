import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { AdminActionButton } from '@/components/admin/vip/admin-vip-ui'
import { liftExpiredSuspensions, REPORT_CATEGORY_LABELS, type ReportCategory } from '@/lib/vip/moderation'

export const dynamic = 'force-dynamic'

const M = '/api/admin/vip/moderation'

function snippet(s: string, n = 220) {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

const ACTION_LABEL: Record<string, string> = {
  WARN: 'Warning',
  REMOVE_POST: 'Post removed',
  REMOVE_COMMENT: 'Comment removed',
  SUSPEND: 'Suspended',
  BAN: 'Banned',
  LIFT: 'Suspension lifted',
  UNBAN: 'Ban lifted',
}

/** Member-facing follow-ups offered on every report about a member's content. */
function MemberActions({ userId, reportId }: { userId: string; reportId: string }) {
  return (
    <>
      <AdminActionButton
        endpoint={M}
        label="Warn member"
        body={{ action: 'warn_member', userId, reportId }}
        prompt={{ field: 'notice', question: 'What should the member be told? (they see this)' }}
      />
      <AdminActionButton
        endpoint={M}
        label="Suspend 7 days"
        confirmText="Pause this member's community access for 7 days? They keep classroom, events and rewards."
        body={{ action: 'suspend_member', userId, days: 7, reportId }}
        prompt={{ field: 'notice', question: 'What should the member be told? (they see this)' }}
      />
      <AdminActionButton
        endpoint={M}
        tone="danger"
        label="Ban from community"
        confirmText="Remove this member from the community for good? Their posts and comments are hidden (restored if you lift the ban). Membership is not affected."
        body={{ action: 'ban_member', userId, reportId }}
        prompt={{ field: 'notice', question: 'What should the member be told? (they see this)' }}
      />
    </>
  )
}

/** Moderation queue: appeals and open reports first, then recent posts, hidden items and the log. */
export default async function AdminVipModerationPage() {
  await requireAdminPage()
  await liftExpiredSuspensions()
  const [appeals, log] = await Promise.all([
    prisma.vipModerationAction.findMany({ where: { appealStatus: 'OPEN' }, orderBy: { appealedAt: 'asc' }, take: 100 }),
    prisma.vipModerationAction.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
  ])
  const [reports, posts, hiddenComments] = await Promise.all([
    prisma.vipReport.findMany({
      where: { status: 'OPEN' },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        reporter: { select: { email: true, name: true } },
        post: { select: { id: true, body: true, hiddenAt: true, authorId: true, author: { select: { email: true } } } },
        comment: { select: { id: true, body: true, hiddenAt: true, authorId: true, author: { select: { email: true } } } },
        message: { select: { id: true, body: true, imageUrl: true, senderId: true, sender: { select: { email: true } } } },
      },
    }),
    prisma.vipPost.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        author: { select: { id: true, email: true, name: true } },
        space: { select: { name: true } },
        _count: { select: { comments: true, reactions: true, reports: true } },
      },
    }),
    prisma.vipComment.findMany({
      where: { hiddenAt: { not: null } },
      orderBy: { hiddenAt: 'desc' },
      take: 30,
      include: { author: { select: { email: true } } },
    }),
  ])
  const userIds = [
    ...new Set([
      ...appeals.map((a) => a.userId),
      ...log.flatMap((a) => [a.userId, a.actorId]),
      ...(reports.map((r) => r.reportedUserId).filter(Boolean) as string[]),
    ]),
  ]
  const emails = new Map(
    (await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } })).map((u) => [u.id, u.email]),
  )
  const catLabel = (c: string | null) => (c ? (c === 'CUSTOM' ? 'Team word list' : REPORT_CATEGORY_LABELS[c as ReportCategory] ?? c) : null)

  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 text-lg font-semibold">
          Open appeals <span className="text-white/40">({appeals.length})</span>
        </h2>
        {appeals.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-sm text-white/40">No open appeals.</p>
        ) : (
          <ul className="space-y-3">
            {appeals.map((a) => (
              <li key={a.id} className="glass rounded-2xl p-5">
                <p className="text-xs text-white/40">
                  {formatDate(a.appealedAt ?? a.createdAt)} · {emails.get(a.userId) ?? a.userId} appealed: {ACTION_LABEL[a.action] ?? a.action} ({formatDate(a.createdAt)})
                </p>
                {a.reason && <p className="mt-2 text-sm"><span className="text-white/50">They were told:</span> {a.reason}</p>}
                {a.note && <p className="mt-1 text-sm text-white/60"><span className="text-white/40">Internal note:</span> {a.note}</p>}
                {a.excerpt && (
                  <blockquote className="mt-2 whitespace-pre-line rounded-xl bg-white/5 p-3 text-sm text-white/70">{snippet(a.excerpt)}</blockquote>
                )}
                <p className="mt-2 whitespace-pre-line text-sm"><span className="text-white/50">Appeal:</span> {a.appealText}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <AdminActionButton
                    endpoint={M}
                    tone="primary"
                    label="Accept and reverse"
                    confirmText="Reverse the decision? Removed content is restored; a suspension or ban is lifted."
                    body={{ action: 'resolve_appeal', actionId: a.id, decision: 'REVERSED' }}
                    prompt={{ field: 'response', question: 'Reply to the member (they see this)' }}
                  />
                  <AdminActionButton
                    endpoint={M}
                    label="Uphold"
                    body={{ action: 'resolve_appeal', actionId: a.id, decision: 'UPHELD' }}
                    prompt={{ field: 'response', question: 'Reply to the member (they see this)' }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">
          Open reports <span className="text-white/40">({reports.length})</span>
        </h2>
        {reports.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-sm text-white/40">No open reports.</p>
        ) : (
          <ul className="space-y-3">
            {reports.map((r) => {
              if (r.message) {
                const m = r.message
                return (
                  <li key={r.id} className="glass rounded-2xl p-5">
                    <p className="text-xs text-white/40">
                      {formatDate(r.createdAt)} · reported by {r.reporter.email} · direct message
                    </p>
                    <p className="mt-2 text-sm">
                      <span className="text-white/50">Reason:</span> {r.reason}
                    </p>
                    <blockquote className="mt-2 whitespace-pre-line rounded-xl bg-white/5 p-3 text-sm text-white/80">
                      {m.body ? snippet(m.body) : m.imageUrl ? '(photo)' : '(shared post)'}
                      <footer className="mt-1 text-xs text-white/40">by {m.sender.email}</footer>
                    </blockquote>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {r.conversationId && (
                        <a
                          href={`/admin/vip/conversations/${r.conversationId}`}
                          className="rounded-xl bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10"
                        >
                          Open reported conversation
                        </a>
                      )}
                      <MemberActions userId={m.senderId} reportId={r.id} />
                      <AdminActionButton endpoint={M} tone="primary" label="Resolve" body={{ action: 'resolve_report', reportId: r.id }} />
                      <AdminActionButton endpoint={M} label="Dismiss" body={{ action: 'dismiss_report', reportId: r.id }} />
                    </div>
                  </li>
                )
              }
              if (r.reportedUserId) {
                return (
                  <li key={r.id} className="glass rounded-2xl p-5">
                    <p className="text-xs text-white/40">
                      {formatDate(r.createdAt)} · reported by {r.reporter.email} · member {emails.get(r.reportedUserId) ?? r.reportedUserId}
                      {r.category && <span className="ml-2 text-amber-300">{catLabel(r.category)}</span>}
                    </p>
                    <p className="mt-2 text-sm"><span className="text-white/50">Reason:</span> {r.reason}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <MemberActions userId={r.reportedUserId} reportId={r.id} />
                      <AdminActionButton endpoint={M} tone="primary" label="Resolve" body={{ action: 'resolve_report', reportId: r.id }} />
                      <AdminActionButton endpoint={M} label="Dismiss" body={{ action: 'dismiss_report', reportId: r.id }} />
                    </div>
                  </li>
                )
              }
              const item = r.post ?? r.comment
              const isPost = !!r.post
              const auto = r.source === 'AUTO'
              return (
                <li key={r.id} className="glass rounded-2xl p-5">
                  <p className="text-xs text-white/40">
                    {formatDate(r.createdAt)} · {auto ? 'automatic flag (content filter)' : `reported by ${r.reporter.email}`} · {isPost ? 'post' : 'comment'}
                    {r.category && <span className="ml-2 text-amber-300">{catLabel(r.category)}</span>}
                    {item?.hiddenAt && <span className="ml-2 text-amber-300">already hidden</span>}
                  </p>
                  <p className="mt-2 text-sm">
                    <span className="text-white/50">Reason:</span> {r.reason}
                  </p>
                  {item && (
                    <blockquote className="mt-2 whitespace-pre-line rounded-xl bg-white/5 p-3 text-sm text-white/80">
                      {snippet(item.body)}
                      <footer className="mt-1 text-xs text-white/40">by {item.author.email}</footer>
                    </blockquote>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {item && !item.hiddenAt && (
                      <AdminActionButton
                        endpoint={M}
                        tone="danger"
                        label={isPost ? 'Remove post + tell author' : 'Remove comment + tell author'}
                        body={isPost ? { action: 'remove_post', postId: item.id, reportId: r.id } : { action: 'remove_comment', commentId: item.id, reportId: r.id }}
                        prompt={{ field: 'notice', question: 'What should the author be told? (they see this, with the removed text)' }}
                      />
                    )}
                    {item && !item.hiddenAt && (
                      <AdminActionButton
                        endpoint={M}
                        label={isPost ? 'Hide silently' : 'Hide comment silently'}
                        body={isPost ? { action: 'hide_post', postId: item.id } : { action: 'hide_comment', commentId: item.id }}
                        prompt={isPost ? { field: 'reason', question: 'Internal note for hiding (optional)' } : undefined}
                      />
                    )}
                    {item && <MemberActions userId={item.authorId} reportId={r.id} />}
                    <AdminActionButton endpoint={M} tone="primary" label="Resolve" body={{ action: 'resolve_report', reportId: r.id }} />
                    <AdminActionButton endpoint={M} label="Dismiss" body={{ action: 'dismiss_report', reportId: r.id }} />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Recent posts</h2>
        {posts.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-sm text-white/40">No posts yet.</p>
        ) : (
          <div className="glass overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-white/40">
                  <th className="px-4 py-3">Post</th>
                  <th className="px-4 py-3">Author</th>
                  <th className="px-4 py-3">Activity</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {posts.map((p) => (
                  <tr key={p.id} className={p.hiddenAt ? 'opacity-60' : ''}>
                    <td className="max-w-md px-4 py-3 align-top">
                      <p className="line-clamp-3 whitespace-pre-line">{p.body}</p>
                      <p className="mt-1 text-xs text-white/40">
                        {formatDate(p.createdAt)}
                        {p.space && ` · # ${p.space.name}`}
                        {p.pinned && ' · pinned'}
                        {p.isAnnouncement && ' · announcement'}
                        {p.hiddenAt && ` · HIDDEN${p.hiddenReason ? ` (${p.hiddenReason})` : ''}`}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top text-white/70">{p.author.email}</td>
                    <td className="px-4 py-3 align-top text-xs text-white/50">
                      {p._count.reactions} likes · {p._count.comments} comments
                      {p._count.reports > 0 && <span className="text-amber-300"> · {p._count.reports} reports</span>}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {p.hiddenAt ? (
                          <AdminActionButton endpoint={M} tone="primary" label="Restore" body={{ action: 'restore_post', postId: p.id }} />
                        ) : (
                          <>
                            <AdminActionButton
                              endpoint={M}
                              tone="danger"
                              label="Hide"
                              body={{ action: 'hide_post', postId: p.id }}
                              prompt={{ field: 'reason', question: 'Internal note for hiding (optional)' }}
                            />
                            <AdminActionButton
                              endpoint={M}
                              label={p.pinned ? 'Unpin' : 'Pin'}
                              body={{ action: p.pinned ? 'unpin_post' : 'pin_post', postId: p.id }}
                            />
                            <AdminActionButton
                              endpoint={M}
                              label={p.isAnnouncement ? 'Unmark announcement' : 'Mark announcement'}
                              body={{ action: p.isAnnouncement ? 'unannounce_post' : 'announce_post', postId: p.id }}
                            />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Hidden comments</h2>
        {hiddenComments.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-sm text-white/40">None.</p>
        ) : (
          <ul className="space-y-2">
            {hiddenComments.map((c) => (
              <li key={c.id} className="glass flex flex-wrap items-start justify-between gap-3 rounded-2xl p-4 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 whitespace-pre-line text-white/70">{c.body}</p>
                  <p className="mt-1 text-xs text-white/40">by {c.author.email}</p>
                </div>
                <AdminActionButton endpoint={M} tone="primary" label="Restore" body={{ action: 'restore_comment', commentId: c.id }} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Moderation log</h2>
        {log.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-sm text-white/40">No decisions yet.</p>
        ) : (
          <div className="glass overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-white/40">
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Decision</th>
                  <th className="px-4 py-3">Told the member</th>
                  <th className="px-4 py-3">By</th>
                  <th className="px-4 py-3">Appeal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {log.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 align-top text-xs text-white/50">{formatDate(a.createdAt)}</td>
                    <td className="px-4 py-3 align-top text-white/70">{emails.get(a.userId) ?? a.userId}</td>
                    <td className="px-4 py-3 align-top">
                      {ACTION_LABEL[a.action] ?? a.action}
                      {a.expiresAt && <span className="block text-xs text-white/40">until {formatDate(a.expiresAt)}</span>}
                    </td>
                    <td className="max-w-xs px-4 py-3 align-top text-white/70">{a.reason ? snippet(a.reason, 140) : '—'}</td>
                    <td className="px-4 py-3 align-top text-xs text-white/50">{a.actorId === a.userId ? 'automatic' : emails.get(a.actorId) ?? a.actorId}</td>
                    <td className="px-4 py-3 align-top text-xs text-white/50">{a.appealStatus ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
