import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import { headers } from 'next/headers'
import { Inter } from 'next/font/google'
import './globals.css'
import { Providers } from './providers'
import { VitalityVeinsLazy } from '@/components/vitality-veins-lazy'
import { ServiceWorkerRegistration } from '@/components/service-worker-registration'
import { ExitIntentModal } from '@/components/store/exit-intent-modal'
import { getContent } from '@/lib/site-content'
import { SITE_HEADER } from '@/lib/vip/host'
import { TierLabelsProvider } from '@/components/tier-labels'
import { getTierLabels } from '@/lib/tier-benefits'
import { DEFAULT_TIER_LABELS } from '@/lib/membership-tiers'
import { getSiteConfig } from '@/lib/site-settings'

// Marketing pixels — env-gated. Set the IDs in production to enable; dev
// stays clean. Public-prefixed because they need to land in the bundle.
const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID
const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID
const TIKTOK_PIXEL_ID = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'

// Site name: admin → Settings → General (lib/site-settings, cached).
export async function generateMetadata(): Promise<Metadata> {
  const { siteName } = await getSiteConfig()
  return {
    metadataBase: new URL(APP_URL),
    title: {
      default: `${siteName} — Premium Peptides`,
      template: `%s | ${siteName}`,
    },
    description:
      'Premium quality peptides and performance compounds. Private label, direct to you.',
    keywords: ['peptides', 'BPC-157', 'TB-500', 'performance', 'vitality', 'health'],
    // './' resolves against each route's own path, so every page gets its own
    // canonical and og:url. Before, there was no canonical anywhere and og:url
    // was the homepage on every page — a shared product link was attributed to
    // the homepage by Facebook/LinkedIn, and ?query variants of a page competed
    // with it in search.
    alternates: { canonical: './' },
    openGraph: {
      type: 'website',
      siteName,
      url: './',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${siteName} — Premium Peptides`,
      description:
        'Premium quality peptides and performance compounds. Private label, direct to you.',
    },
    manifest: '/manifest.json',
    appleWebApp: {
      capable: true,
      statusBarStyle: 'black-translucent',
      title: 'Vitality',
    },
  }
}

// Explicit, correct mobile viewport. width=device-width + initial-scale=1 is
// what makes the responsive breakpoints actually apply on real devices;
// viewportFit:'cover' lets the dark UI extend under notches/safe areas.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#141828',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // vitalityproject.vip (src/proxy.ts sets this request header on the
  // clubhouse host only, and strips it everywhere else): a bare document —
  // none of the store's pixels, JSON-LD, newsletter modal, background canvas
  // or service worker are rendered, serialised or loaded. Every other host
  // renders exactly the markup below, unchanged.
  const site = (await headers()).get(SITE_HEADER)
  // Live tier names (admin-editable) for client components; the defaults if
  // the database can't be read, so a rename never takes a page down. The few
  // force-static pages (auth, affiliate, offline) are prerendered at build
  // time, where there is no database: they get the defaults (they name no
  // tier).
  const tierLabels =
    process.env.NEXT_PHASE === 'phase-production-build'
      ? DEFAULT_TIER_LABELS
      : await getTierLabels().catch(() => DEFAULT_TIER_LABELS)
  // Newsletter pop-up copy (Page copy → Every page); the shipped copy on error.
  const exitIntentCopy = await getContent('site.exitIntent').catch(() => undefined)
  if (site === 'vip') {
    return (
      <html lang="en" className="dark">
        <body className={`${inter.variable} vip-theme font-sans antialiased`}>
          <TierLabelsProvider labels={tierLabels}>{children}</TierLabelsProvider>
        </body>
      </html>
    )
  }

  const { siteName, contactEmail } = await getSiteConfig()
  const orgJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: siteName,
    url: APP_URL,
    logo: `${APP_URL}/logo-white.png`,
    description:
      'Premium quality peptides and performance compounds for qualified research use.',
    sameAs: [] as string[],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: contactEmail,
      availableLanguage: ['English'],
    },
  }

  return (
    <html lang="en" className="dark">
      <head>
        {/* Google Analytics 4 — fires on every page; conversion events fire
            from /checkout/confirmation client-side once the store goes live. */}
        {GA_MEASUREMENT_ID && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
              strategy="afterInteractive"
            />
            <Script id="ga-init" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_MEASUREMENT_ID}',{send_page_view:true});`}
            </Script>
          </>
        )}

        {/* Meta (Facebook) Pixel — base PageView. Conversion events
            (AddToCart, InitiateCheckout, Purchase) fire from the matching
            pages once the store opens. */}
        {META_PIXEL_ID && (
          <>
            <Script id="meta-pixel" strategy="afterInteractive">
              {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${META_PIXEL_ID}');fbq('track','PageView');`}
            </Script>
            <noscript>
              <img
                height="1"
                width="1"
                style={{ display: 'none' }}
                src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
                alt=""
              />
            </noscript>
          </>
        )}

        {/* TikTok Pixel */}
        {TIKTOK_PIXEL_ID && (
          <Script id="tiktok-pixel" strategy="afterInteractive">
            {`!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${TIKTOK_PIXEL_ID}');ttq.page();}(window,document,'ttq');`}
          </Script>
        )}
      </head>
      <body className={`${inter.variable} font-sans antialiased`}>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
        />
        <TierLabelsProvider labels={tierLabels}>
          <Providers>
            <VitalityVeinsLazy />
            {children}
            <ExitIntentModal copy={exitIntentCopy} />
          </Providers>
        </TierLabelsProvider>
        <ServiceWorkerRegistration />
      </body>
    </html>
  )
}
