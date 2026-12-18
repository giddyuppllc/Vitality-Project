import type { Metadata } from 'next'
import { HygieneHubView } from '@/components/research-hygiene/views'
import { HYGIENE_HUB } from '@/lib/research-hygiene'
import { GLOBAL_HYGIENE_CTA, STORE_BASE, storeHygieneMetadata } from './shared'

export const metadata: Metadata = storeHygieneMetadata({ title: HYGIENE_HUB.seoTitle, description: HYGIENE_HUB.description, path: HYGIENE_HUB.globalPath })

export default function StoreResearchHygieneHub() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
      <HygieneHubView site="global" base={STORE_BASE} hubPath={HYGIENE_HUB.globalPath} homeName="Home" cta={GLOBAL_HYGIENE_CTA} />
    </div>
  )
}
