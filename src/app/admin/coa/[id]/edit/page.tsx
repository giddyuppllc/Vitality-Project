import { getServerSession } from 'next-auth'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { CoaUploadForm } from '@/components/admin/coa-upload-form'

export const dynamic = 'force-dynamic'

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

export default async function CoaEditPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') redirect('/auth/login')

  const { id } = await params
  const r = await prisma.certificateOfAnalysis.findUnique({ where: { id } })
  if (!r) notFound()

  // Active products, plus the one it's linked to now even if that isn't active.
  const products = await prisma.product.findMany({
    where: { OR: [{ status: 'ACTIVE' }, ...(r.productSlug ? [{ slug: r.productSlug }] : [])] },
    select: { name: true, slug: true },
    orderBy: { name: 'asc' },
  })

  return (
    <div>
      <Link href="/admin/coa" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white mb-4 min-h-[44px]">
        <ArrowLeft className="w-4 h-4" /> Back to CoA library
      </Link>
      <h1 className="text-2xl font-bold mb-1">Edit certificate</h1>
      <p className="text-white/40 mb-6 text-sm">
        {r.productName} · lot <span className="font-mono">{r.lotNumber}</span>
      </p>
      <CoaUploadForm
        products={products}
        record={{
          id: r.id,
          productName: r.productName,
          productSlug: r.productSlug,
          variant: r.variant,
          lotNumber: r.lotNumber,
          purity: r.purity,
          testingLab: r.testingLab,
          testDate: ymd(r.testDate),
          expiryDate: ymd(r.expiryDate),
          notes: r.notes,
          documentUrl: r.documentUrl,
          fileName: r.fileName,
        }}
      />
    </div>
  )
}
