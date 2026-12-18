import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Calculator } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { loadPricingRows } from '@/lib/admin/pricing-grid'
import { PAID_TIERS } from '@/lib/membership-tiers'
import { getTierBenefits } from '@/lib/tier-benefits'
import { PricingGrid } from './pricing-grid'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Pricing & margins' }

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') redirect('/auth/login')
  const [rows, tiers] = await Promise.all([loadPricingRows(), getTierBenefits()])
  return (
    <div>
      <h1 className="text-2xl font-bold flex items-center gap-3">
        <Calculator className="w-6 h-6 text-brand-400" /> Pricing &amp; margins
      </h1>
      <p className="text-white/40 mt-1 mb-6 text-sm max-w-3xl">
        Your cost per kit and per vial, and the live store, member and wholesale prices for every product and size — with
        markup, margin and profit worked out as you type. Cost, market and wholesale figures are private to admin.
        Members pay the member price when one is set; otherwise their tier discount (
        {PAID_TIERS.map((t) => `${tiers[t].label} ${tiers[t].permanentDiscountPct}%`).join(', ')} —{' '}
        <Link href="/admin/membership" className="underline hover:text-white/70">edit tiers</Link>).
      </p>
      <PricingGrid initialRows={rows} initialQuery={q ?? ''} />
    </div>
  )
}
