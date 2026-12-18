import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PublicPage } from '@/components/vip/public-page'
import { HygieneArticleView } from '@/components/research-hygiene/views'
import { HYGIENE_ARTICLES, HYGIENE_HUB, hygieneArticle } from '@/lib/research-hygiene'
import { vipUrl } from '@/lib/vip/links'
import { VIP_HYGIENE_CTA, vipHygieneMetadata } from '../shared'

export const dynamicParams = false

export function generateStaticParams() {
  return HYGIENE_ARTICLES.map((a) => ({ slug: a.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = hygieneArticle((await params).slug)
  if (!a) return {}
  const meta = vipHygieneMetadata({ title: a.title, description: a.description, path: `${HYGIENE_HUB.path}/${a.slug}`, type: 'article' })
  return { ...meta, openGraph: { ...meta.openGraph, type: 'article', publishedTime: a.published, modifiedTime: a.updated } }
}

export default async function VipResearchHygieneArticle({ params }: { params: Promise<{ slug: string }> }) {
  const a = hygieneArticle((await params).slug)
  if (!a) notFound()
  return (
    <PublicPage>
      <HygieneArticleView site="vip" article={a} base={vipUrl('')} hubPath={HYGIENE_HUB.path} homeName="Clubhouse" cta={VIP_HYGIENE_CTA} />
    </PublicPage>
  )
}
