import Link from 'next/link'
import { Plus, Edit } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { formatPrice } from '@/lib/utils'
import { getAllStacks } from '@/lib/stacks'
import { componentProblem, sellableIndex, stackHiddenReason } from '@/lib/stack-availability'
import { getVolumeConfig } from '@/lib/volume-tiers'
import { DEFAULT_VOLUME_CONFIG, EXCLUDED_CATEGORY_SLUGS } from '@/lib/bundle-discount'
import { VolumeTiersEditor } from '@/components/admin/volume-tiers-editor'

export const dynamic = 'force-dynamic'

const PROBLEM_TEXT = { 'not-sold': 'not on sale', 'size-not-sold': 'locked size not on sale' } as const

export default async function AdminStacksPage() {
  const [stacks, volume, categories] = await Promise.all([
    getAllStacks(),
    getVolumeConfig(),
    prisma.category.findMany({
      orderBy: { name: 'asc' },
      select: { slug: true, name: true, _count: { select: { products: { where: { status: 'ACTIVE' } } } } },
    }),
  ])
  const sellable = await sellableIndex(stacks)

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Stacks &amp; bundles</h1>
          <p className="text-white/40 mt-1 max-w-3xl text-sm">
            Curated sets of products at /stacks. Give a stack its own % off or a fixed bundle price, or let it ride the volume tiers.
            Prices are worked out in the cart from the live catalogue, so the store never shows one price and charges another.
          </p>
        </div>
        <Link href="/admin/stacks/new">
          <Button>
            <Plus className="w-4 h-4" /> New stack or bundle
          </Button>
        </Link>
      </div>

      <div className="glass rounded-2xl overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr className="border-b border-white/5 text-left">
              {['Stack', 'Products', 'Price', 'Store', ''].map((h) => (
                <th key={h} className="px-5 py-4 text-xs font-medium text-white/40 uppercase tracking-wider">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {stacks.map((s) => {
              const hidden = stackHiddenReason(s, sellable)
              return (
                <tr key={s.id} className="align-top" data-testid={`admin-stack-${s.slug}`}>
                  <td className="px-5 py-4">
                    <p className="font-medium">{s.name}</p>
                    <p className="text-xs text-white/40">/stacks/{s.slug}</p>
                  </td>
                  <td className="px-5 py-4 text-sm">
                    <ul className="space-y-0.5">
                      {s.components.map((c) => {
                        const problem = componentProblem(c, sellable)
                        return (
                          <li key={c.productId} className={problem ? 'text-amber-300' : 'text-white/70'}>
                            {c.productName}
                            {c.quantity > 1 ? ` × ${c.quantity}` : ''}
                            {c.variantName ? ` · ${c.variantName}${c.lockSize ? ' (locked)' : ''}` : ''}
                            {problem ? ` · ${PROBLEM_TEXT[problem]}` : ''}
                          </li>
                        )
                      })}
                      {s.components.length === 0 && <li className="text-amber-300">No products</li>}
                    </ul>
                  </td>
                  <td className="px-5 py-4 text-sm text-white/70">
                    {s.pricing === 'PERCENT' ? `${s.discountPct}% off the set` : s.pricing === 'FIXED' && s.setPriceCents ? `Bundle ${formatPrice(s.setPriceCents)}` : 'Volume tiers'}
                  </td>
                  <td className="px-5 py-4 text-sm">
                    {hidden ? <span className="text-amber-300">{hidden}</span> : <Badge variant="success">Live</Badge>}
                  </td>
                  <td className="px-5 py-4 text-right">
                    <Link href={`/admin/stacks/${s.id}`} className="inline-flex items-center gap-1 text-sm text-brand-300 hover:underline">
                      <Edit className="w-4 h-4" /> Edit
                    </Link>
                  </td>
                </tr>
              )
            })}
            {stacks.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-white/50 text-sm">
                  No stacks yet. Create the first one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <VolumeTiersEditor
        config={volume}
        defaults={DEFAULT_VOLUME_CONFIG}
        excluded={[...EXCLUDED_CATEGORY_SLUGS]}
        categories={categories.map((c) => ({ slug: c.slug, name: c.name, products: c._count.products }))}
      />
    </div>
  )
}
