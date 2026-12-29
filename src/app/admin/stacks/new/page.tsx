import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { StackForm } from '@/components/admin/stack-form'
import { STACK_ACCENTS } from '@/lib/admin/stacks-admin'
import { stackFormProducts } from '@/lib/admin/stack-form-data'

export const dynamic = 'force-dynamic'

export default async function NewStackPage() {
  const products = await stackFormProducts()
  return (
    <div>
      <div className="flex items-center gap-4 mb-8">
        <Link href="/admin/stacks" className="text-white/40 hover:text-white transition-colors" aria-label="Back to stacks">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold">New stack or bundle</h1>
          <p className="text-white/40 text-sm mt-0.5">Pick the products, their sizes and how the set is priced.</p>
        </div>
      </div>
      <StackForm
        accents={STACK_ACCENTS}
        products={products}
        initial={{
          name: '',
          slug: '',
          shortDesc: '',
          description: '',
          imageUrl: null,
          accentClass: null,
          pricing: 'VOLUME',
          discountPct: null,
          setPriceCents: null,
          active: true,
          sortOrder: 100,
          seoTitle: null,
          seoDescription: null,
          components: [],
        }}
      />
    </div>
  )
}
