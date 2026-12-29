import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { StackForm } from '@/components/admin/stack-form'
import { STACK_ACCENTS } from '@/lib/admin/stacks-admin'
import { stackFormProducts } from '@/lib/admin/stack-form-data'
import { getAllStacks } from '@/lib/stacks'
import { sellableIndex, stackHiddenReason } from '@/lib/stack-availability'

export const dynamic = 'force-dynamic'

export default async function EditStackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const { id } = await params
  const { created } = await searchParams
  const [stack, products, all] = await Promise.all([
    prisma.stack.findUnique({ where: { id }, include: { components: { orderBy: { position: 'asc' } } } }),
    stackFormProducts(),
    getAllStacks(),
  ])
  if (!stack) notFound()
  const live = all.find((s) => s.id === id)
  const hidden = live ? stackHiddenReason(live, await sellableIndex([live])) : null

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <Link href="/admin/stacks" className="text-white/40 hover:text-white transition-colors" aria-label="Back to stacks">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold">{stack.name}</h1>
          <p className="text-sm mt-0.5" data-testid="stack-status">
            {hidden ? <span className="text-amber-300">{hidden}</span> : <span className="text-emerald-300">Live on the store</span>}
          </p>
        </div>
        {!hidden && (
          <Link href={`/stacks/${stack.slug}`} target="_blank" className="text-sm text-brand-300 hover:underline inline-flex items-center gap-1">
            View on store <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
      {created && <p className="mb-4 text-sm text-emerald-300">Stack created.</p>}
      <StackForm
        accents={STACK_ACCENTS}
        products={products}
        initial={{
          id: stack.id,
          updatedAt: stack.updatedAt.toISOString(),
          name: stack.name,
          slug: stack.slug,
          shortDesc: stack.shortDesc,
          description: stack.description,
          imageUrl: stack.imageUrl,
          accentClass: stack.accentClass,
          pricing: stack.pricing,
          discountPct: stack.discountPct,
          setPriceCents: stack.setPriceCents,
          active: stack.active,
          sortOrder: stack.sortOrder,
          seoTitle: stack.seoTitle,
          seoDescription: stack.seoDescription,
          components: stack.components.map((c) => ({ productId: c.productId, variantId: c.variantId, lockSize: c.lockSize, quantity: c.quantity, blurb: c.blurb })),
        }}
      />
    </div>
  )
}
