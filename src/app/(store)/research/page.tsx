import type { Metadata } from 'next'
import { FlaskConical } from 'lucide-react'
import { getContent } from '@/lib/site-content'
import { str } from '@/lib/site-content-defs'
import { InfoArticle } from '@/components/store/info-article'
import { RichText } from '@/components/store/rich-text'

// Copy: admin → Page copy → Info pages → Research landscape. The notice
// below is compliance text and stays in code.
export async function generateMetadata(): Promise<Metadata> {
  const c = await getContent('page.research')
  return { title: str(c, 'seoTitle'), description: str(c, 'seoDesc') || undefined }
}

export default async function ResearchPage() {
  const c = await getContent('page.research')
  return (
    <InfoArticle
      copy={c}
      notice={
        <div className="glass rounded-xl p-5 mb-10 border border-brand-500/20">
          <div className="flex gap-3">
            <FlaskConical className="w-5 h-5 text-brand-400 shrink-0 mt-0.5" />
            <p className="text-sm text-white/50 leading-relaxed">
              The information on this page describes the general research landscape and is not a claim that any product prevents, treats, or cures any condition. All products are sold for research use only and are not approved for human use by the FDA or any other regulatory body.
            </p>
          </div>
        </div>
      }
    >
      {str(c, 'closingHeading') || str(c, 'closingBody') ? (
        <div className="mt-10 glass rounded-2xl p-8 text-center">
          {str(c, 'closingHeading') && <h2 className="text-xl font-bold mb-2">{str(c, 'closingHeading')}</h2>}
          {str(c, 'closingBody') && <RichText text={str(c, 'closingBody')} className="text-white/50 text-sm leading-relaxed max-w-md mx-auto" />}
        </div>
      ) : null}
    </InfoArticle>
  )
}
