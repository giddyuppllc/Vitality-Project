import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { Calculator } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { loadPricingRows } from '@/lib/admin/pricing-grid'
import { TIER_BENEFITS } from '@/lib/membership-tiers'
import { PricingGrid } from './pricing-grid'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Pricing & margins' }

export default async function PricingPage() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') redirect('/auth/login')
  const rows = await loadPricingRows()
  const tiers = (['CLUB', 'PLUS', 'PREMIUM'] as const).map((t) => ({ label: TIER_BENEFITS[t].label, pct: TIER_BENEFITS[t].permanentDiscountPct }))
  return (
    <div>
      <h1 className="text-2xl font-bold flex items-center gap-3">
        <Calculator className="w-6 h-6 text-brand-400" /> Pricing &amp; margins
      </h1>
      <p className="text-white/40 mt-1 mb-6 text-sm max-w-3xl">
        Every product and size in one sheet: your cost, the market median, and the regular, member and wholesale prices —
        with markup, margin and profit worked out as you type. Cost, market and wholesale figures are private to admin.
        Members pay the member price when one is set; otherwise their tier discount ({tiers.map((t) => `${t.label} ${t.pct}%`).join(', ')}).
      </p>
      <PricingGrid initialRows={rows} />
    </div>
  )
}
