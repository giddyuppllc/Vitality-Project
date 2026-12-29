import { requireAdminPage } from '@/lib/vip/page-gate'
import { prisma } from '@/lib/prisma'
import { vipBaseUrl } from '@/lib/vip/email-prefs'
import { getTierLabels } from '@/lib/tier-benefits'
import { SpaceCreateForm, SpaceRowEditor } from '@/components/admin/vip/forms'

export const dynamic = 'force-dynamic'

export default async function AdminVipSpacesPage() {
  await requireAdminPage()
  const vipUrl = vipBaseUrl()
  const labels = await getTierLabels()
  const spaces = await prisma.vipSpace.findMany({
    orderBy: [{ archived: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { posts: true, members: true } } },
  })
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="glass rounded-2xl p-5">
        <h2 className="mb-1 font-semibold">Spaces</h2>
        <p className="mb-4 text-sm text-white/40">Groups members join and post in. Private spaces show their posts only to members and the team; a space set to a higher level opens only to members at that level and above (members below it see the name and the level); moderators (appointed on the space’s page in the Clubhouse) approve requests and hide posts there. Archiving hides a space; its posts stay.</p>
        {spaces.length === 0 ? (
          <p className="text-sm text-white/40">No spaces yet — posts go to “General” until you add some.</p>
        ) : (
          <ul className="space-y-4">
            {spaces.map((s) => (
              <li key={s.id} className={s.archived ? 'opacity-60' : ''}>
                <p className="mb-1.5 text-xs text-white/40">
                  /{s.slug} · {s._count.posts} posts · {s._count.members} members{s.visibility === 'PRIVATE' && ' · private'}{s.minTier && ` · ${labels[s.minTier]}${s.minTier === 'PREMIUM' ? ' only' : ' and up'}`} {s.archived && '· archived'} ·{' '}
                  <a href={`${vipUrl}/spaces/${s.slug}`} className="text-brand-300 hover:underline">members &amp; moderators on the Clubhouse</a>
                </p>
                <SpaceRowEditor space={{ ...s, minTier: s.minTier === 'NONE' ? null : s.minTier }} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <SpaceCreateForm />
    </div>
  )
}
