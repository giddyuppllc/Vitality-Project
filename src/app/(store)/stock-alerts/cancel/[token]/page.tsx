import Link from 'next/link'
import type { Metadata } from 'next'
import { prisma } from '@/lib/prisma'
import { CancelRestockButton } from '@/components/store/cancel-restock-button'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Back-in-stock request', robots: { index: false, follow: false } }

/** Landing page for the "Remove this request" link in a back-in-stock email. */
export default async function CancelRestockPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const row = token && token.length <= 100 ? await prisma.restockSignup.findUnique({ where: { token } }) : null
  const [product, size] = row
    ? await Promise.all([
        prisma.product.findUnique({ where: { id: row.productId }, select: { name: true, slug: true } }),
        row.variantId ? prisma.productVariant.findUnique({ where: { id: row.variantId }, select: { name: true } }) : null,
      ])
    : [null, null]
  const label = product ? `${product.name}${size && size.name !== 'Standard' ? ` (${size.name})` : ''}` : 'this item'
  const done = !!row && (!!row.cancelledAt || !!row.notifiedAt)

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="glass rounded-2xl p-10 max-w-lg w-full text-center">
        {!row ? (
          <>
            <h1 className="text-2xl font-bold mb-3">Link not found</h1>
            <p className="text-white/60 mb-6">This back-in-stock link is no longer valid. There is nothing more to do.</p>
          </>
        ) : done ? (
          <>
            <h1 className="text-2xl font-bold mb-3">Nothing waiting</h1>
            <p className="text-white/60 mb-6">There is no open back-in-stock request for {label}. We won&apos;t email you about it again.</p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-bold mb-3">Remove back-in-stock request?</h1>
            <p className="text-white/60 mb-6">
              We&apos;ll stop waiting to email you when {label} is back in stock.
            </p>
            <CancelRestockButton token={token} />
          </>
        )}
        <div className="mt-6 flex justify-center gap-4 text-sm">
          {product && (
            <Link href={`/products/${product.slug}`} className="text-brand-400 hover:text-brand-300">
              View {product.name}
            </Link>
          )}
          <Link href="/products" className="text-white/50 hover:text-white">Browse products</Link>
        </div>
      </div>
    </div>
  )
}
