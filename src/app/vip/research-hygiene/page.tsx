import type { Metadata } from 'next'
import { PublicPage } from '@/components/vip/public-page'
import { HygieneHubView } from '@/components/research-hygiene/views'
import { HYGIENE_HUB } from '@/lib/research-hygiene'
import { VIP_HYGIENE_CTA, vipHygieneMetadata } from './shared'
import { vipUrl } from '@/lib/vip/links'
import { art } from '@/lib/vip/art'

export const metadata: Metadata = vipHygieneMetadata({ title: HYGIENE_HUB.seoTitle, description: HYGIENE_HUB.description, path: HYGIENE_HUB.path })

/**
 * Public, crawlable research-hygiene hub on the clubhouse host. The rest of
 * .vip stays private: src/proxy.ts sends noindex on everything except these
 * pages (lib/vip/host.ts isVipIndexable) and vip/robots.txt allows only them.
 */
export default function VipResearchHygieneHub() {
  return (
    <PublicPage>
      <HygieneHubView site="vip" base={vipUrl('')} hubPath={HYGIENE_HUB.path} homeName="Clubhouse" cta={VIP_HYGIENE_CTA} banner={art('hdr-library')} />
    </PublicPage>
  )
}
