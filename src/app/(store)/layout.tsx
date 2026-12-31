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
import { StoreMotion } from '@/components/store/store-motion'
import { PromoBanner } from '@/components/store/promo-banner'
import { AnnouncementBar } from '@/components/store/announcement-bar'
import { getContents } from '@/lib/site-content'
import { menuList } from '@/lib/site-content-defs'
import './store.css'

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const { isTenantRequest, organization } = await getTenantContextForRequest()
  if (isTenantRequest && !organization) {
    notFound()
  }
  // The Shop menu and footer list the categories with something on sale,
  // from the cached catalogue snapshot (no per-request query).
  const [shopCategories, chrome] = await Promise.all([
    getShopNavCategories(),
    getContents(['site.footer', 'site.navMenu', 'site.footerMenu'] as const).catch(() => null),
  ])
  // Page copy → Every page: footer words and the two menus (shipped copy when unreadable).
  const footerCopy = chrome?.['site.footer']
  const navMenu = chrome ? menuList(chrome['site.navMenu'], 'items') : undefined
  const footerMenu = chrome ? menuList(chrome['site.footerMenu'], 'items') : undefined

  // Members see their price next to the struck-through regular price on
  // every card and product page; checkout charges the same (lib/pricing).
  // Who is a member is fetched in the browser (GET /api/membership/pricing),
  // so these pages hold nothing per-user and render from cached catalogue
  // data. Tenant (gym) storefronts show regular prices.
  return (
    <MemberPricingProvider enabled={!isTenantRequest}>
    <div className="store-scope flex flex-col min-h-screen relative z-2">
      {/* One sticky header: the RUO notice sits ABOVE the bar, never over it.
          (Both used to be position:fixed, so on a phone the three-line notice
          covered the logo, menu and cart entirely.) Being in flow, the page
          below needs no guessed top padding. */}
      <header id="store-header" className="sticky top-0 z-50">
        <RuoBanner />
        {/* A visitor who dismissed the notice never sees it flash in: hidden
            before first paint, then the component unmounts it on hydration. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('ruo-banner-dismissed')){var b=document.getElementById('ruo-banner');if(b)b.hidden=true}}catch(e){}",
          }}
        />
        <Navbar categories={shopCategories} menu={navMenu} />
        {!isTenantRequest && <PromoBanner />}
        {!isTenantRequest && <AnnouncementBar />}
      </header>
      <main id="main" className="store-main flex-1">{children}</main>
      <Footer categories={shopCategories} copy={footerCopy} menu={footerMenu} />
      <AiChat />
      <SessionSync />
      <StoreMotion />
      <Suspense fallback={null}>
        <AnalyticsTracker />
      </Suspense>
    </div>
    </MemberPricingProvider>
  )
}
