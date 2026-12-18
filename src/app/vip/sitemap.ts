import type { MetadataRoute } from 'next'
import { HYGIENE_ARTICLES, HYGIENE_HUB } from '@/lib/research-hygiene'
import { vipUrl } from '@/lib/vip/links'

/**
 * vitalityproject.vip/sitemap.xml (src/proxy.ts rewrites it here on the
 * clubhouse host). Lists only the public research-hygiene guides — the rest
 * of the clubhouse is members-only and noindex.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const updated = (d: string) => new Date(`${d}T12:00:00Z`)
  const latest = HYGIENE_ARTICLES.map((a) => a.updated).sort().at(-1)!
  return [
    { url: vipUrl(HYGIENE_HUB.path), lastModified: updated(latest), changeFrequency: 'monthly', priority: 0.7 },
    ...HYGIENE_ARTICLES.map((a) => ({
      url: vipUrl(`${HYGIENE_HUB.path}/${a.slug}`),
      lastModified: updated(a.updated),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
  ]
}
