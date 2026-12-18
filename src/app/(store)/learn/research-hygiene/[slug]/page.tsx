import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { HygieneArticleView } from '@/components/research-hygiene/views'
import { HYGIENE_ARTICLES, HYGIENE_HUB, hygieneArticle } from '@/lib/research-hygiene'
import { GLOBAL_HYGIENE_CTA, STORE_BASE, storeHygieneMetadata } from '../shared'

export const dynamicParams = false

export function generateStaticParams() {
  return HYGIENE_ARTICLES.map((a) => ({ slug: a.slug }))
}

// Related store education pages (never product pages for supplies).
const EXTRA: Record<string, { href: string; label: string }[]> = {
  'reading-a-certificate-of-analysis': [{ href: '/coa', label: 'Certificates of analysis for our products' }],
  'storage-and-cleanliness': [{ href: '/peptides-safety', label: 'Peptide safety & quality standards' }],
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = hygieneArticle((await params).slug)
  if (!a) return {}
  const meta = storeHygieneMetadata({ title: a.title, description: a.description, path: `${HYGIENE_HUB.globalPath}/${a.slug}`, type: 'article' })
  return { ...meta, openGraph: { ...meta.openGraph, type: 'article', publishedTime: a.published, modifiedTime: a.updated } }
}

export default async function StoreResearchHygieneArticle({ params }: { params: Promise<{ slug: string }> }) {
  const a = hygieneArticle((await params).slug)
  if (!a) notFound()
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <HygieneArticleView
        site="global"
        article={a}
        base={STORE_BASE}
        hubPath={HYGIENE_HUB.globalPath}
        homeName="Home"
        cta={GLOBAL_HYGIENE_CTA}
        extraLinks={[...(EXTRA[a.slug] ?? []), { href: '/peptides-safety', label: 'Safety & quality' }].filter((l, i, arr) => arr.findIndex((x) => x.href === l.href) === i)}
      />
    </div>
  )
}
