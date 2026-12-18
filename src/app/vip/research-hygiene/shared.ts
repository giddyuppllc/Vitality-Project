import type { Metadata } from 'next'
import type { HygieneCta } from '@/components/research-hygiene/views'
import { vipUrl } from '@/lib/vip/links'

/** Members get the full supplies list; non-members landing on /supplies are sent to the join page. */
export const VIP_HYGIENE_CTA: HygieneCta = {
  title: 'Members get the full sterile supplies list',
  body: 'The clubhouse keeps a hand-picked list of sterile, single-use research supplies, surface prep and sharps disposal, ready to order, alongside the community and the Academy.',
  primary: { href: '/supplies', label: 'Open Supplies' },
  secondary: { href: '/', label: 'About the clubhouse' },
}

/**
 * Metadata for the public hygiene pages: overrides the clubhouse layout's
 * private defaults (noindex, no canonical, no OpenGraph) for these pages only.
 */
export function vipHygieneMetadata({ title, description, path, type = 'website' }: { title: string; description: string; path: string; type?: 'website' | 'article' }): Metadata {
  const url = vipUrl(path)
  // Setting openGraph here drops the segment's file-based image, so name it
  // (vip/opengraph-image.tsx, served at /vip/opengraph-image on .vip).
  const image = { url: vipUrl('/vip/opengraph-image'), width: 1200, height: 630, alt: 'The Vitality Project Clubhouse' }
  return {
    title: { absolute: `${title} · Vitality Project Clubhouse` },
    description,
    alternates: { canonical: url },
    robots: { index: true, follow: true, googleBot: { index: true, follow: true } },
    openGraph: { type, url, title, description, siteName: 'The Vitality Project Clubhouse', images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}
