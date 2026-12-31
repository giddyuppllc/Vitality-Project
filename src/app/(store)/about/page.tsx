import type { Metadata } from 'next'
import { getContent } from '@/lib/site-content'
import { str } from '@/lib/site-content-defs'
import { InfoArticle } from '@/components/store/info-article'

// Copy: admin → Page copy → Info pages → About.
export async function generateMetadata(): Promise<Metadata> {
  const c = await getContent('page.about')
  return { title: str(c, 'seoTitle'), description: str(c, 'seoDesc') || undefined }
}

export default async function AboutPage() {
  return <InfoArticle copy={await getContent('page.about')} />
}
