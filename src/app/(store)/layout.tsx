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
import { MemberPricingProvider } from '@/components/store/member-pricing'
import { getShopNavCategories } from '@/lib/catalog'

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const { isTenantRequest, organization } = await getTenantContextForRequest()
  if (isTenantRequest && !organization) {
    notFound()
  }
  // The Shop menu and footer list the categories with something on sale,
  // from the cached catalogue snapshot (no per-request query).
  const shopCategories = await getShopNavCategories()

  // Members see their price next to the struck-through regular price on
  // every card and product page; checkout charges the same (lib/pricing).
  // Who is a member is fetched in the browser (GET /api/membership/pricing),
  // so these pages hold nothing per-user and render from cached catalogue
  // data. Tenant (gym) storefronts show regular prices.
  return (
    <MemberPricingProvider enabled={!isTenantRequest}>
    <div className="flex flex-col min-h-screen relative z-2">
      <RuoBanner />
      <Navbar categories={shopCategories} />
      <main className="flex-1 pt-24 md:pt-44">{children}</main>
      <Footer categories={shopCategories} />
      <AiChat />
      <SessionSync />
      <Suspense fallback={null}>
        <AnalyticsTracker />
      </Suspense>
    </div>
    </MemberPricingProvider>
  )
}
