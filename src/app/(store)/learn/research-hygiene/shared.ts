import type { Metadata } from 'next'
import type { HygieneCta } from '@/components/research-hygiene/views'
import { vipUrl } from '@/lib/vip/links'

export const STORE_BASE = (process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global').replace(/\/+$/, '')

/**
 * .global sends readers to the clubhouse for supplies: the clubhouse keeps
 * the sterile supplies list (affiliate links live there only, never on
 * .global, and the store no longer sells swabs, syringes or bacteriostatic
 * water as products).
 */
export const GLOBAL_HYGIENE_CTA: HygieneCta = {
  title: 'Get the full sterile research supplies list in the VIP clubhouse',
  body: 'Members of the Vitality Project clubhouse get a hand-picked list of sterile, single-use supplies, surface prep and sharps disposal, plus the Academy, live sessions and the community.',
  primary: { href: vipUrl('/supplies'), label: 'Open the VIP supplies list' },
  secondary: { href: '/membership?from=research-hygiene', label: 'Join the clubhouse' },
}

export function storeHygieneMetadata({ title, description, path, type = 'website' }: { title: string; description: string; path: string; type?: 'website' | 'article' }): Metadata {
  const url = `${STORE_BASE}${path}`
  // Setting openGraph here drops the root's file-based image, so name it (app/opengraph-image.tsx).
  const image = { url: `${STORE_BASE}/opengraph-image`, width: 1200, height: 630, alt: 'The Vitality Project' }
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type, url, title, description, siteName: 'The Vitality Project', images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}
