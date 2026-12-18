export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { Navbar } from '@/components/store/navbar'
import { Footer } from '@/components/store/footer'
import { AiChat } from '@/components/store/ai-chat'
import { RuoBanner } from '@/components/store/ruo-banner'
import { AnalyticsTracker } from '@/components/analytics-tracker'
import { SessionSync } from '@/components/store/session-sync'
import { getTenantContextForRequest } from '@/lib/tenant-db'
import { notFound } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getUserMembership } from '@/lib/membership'
import { NON_MEMBER, type MemberPricing } from '@/lib/member-price'
import { MemberPricingProvider } from '@/components/store/member-pricing'

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const { isTenantRequest, organization } = await getTenantContextForRequest()
  if (isTenantRequest && !organization) {
    notFound()
  }

  // Members see their price next to the struck-through regular price on
  // every card and product page; checkout charges the same (lib/pricing).
  let pricing: MemberPricing = NON_MEMBER
  const session = await getServerSession(authOptions)
  if (session?.user?.id && !isTenantRequest) {
    const m = await getUserMembership(session.user.id)
    if (m.tier !== 'NONE') pricing = { isMember: true, discountPct: m.benefits.permanentDiscountPct, tierLabel: m.benefits.label }
  }

  return (
    <MemberPricingProvider value={pricing}>
    <div className="flex flex-col min-h-screen relative z-2">
      <RuoBanner />
      <Navbar />
      <main className="flex-1 pt-24 md:pt-44">{children}</main>
      <Footer />
      <AiChat />
      <SessionSync />
      <Suspense fallback={null}>
        <AnalyticsTracker />
      </Suspense>
    </div>
    </MemberPricingProvider>
  )
}
