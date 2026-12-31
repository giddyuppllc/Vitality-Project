import type { Metadata } from 'next'
import { FlaskConical } from 'lucide-react'
import { getContent } from '@/lib/site-content'
import { str } from '@/lib/site-content-defs'
import { LearnPage } from '@/components/store/learn-page'

// Copy: admin → Page copy → Education pages (lib/site-content-learn.ts).
// The notice below is compliance text and stays in code.
export async function generateMetadata(): Promise<Metadata> {
  const c = await getContent('learn.synthetic-vs-natural-peptides')
  return { title: str(c, 'seoTitle'), description: str(c, 'seoDesc') || undefined }
}

export default async function SyntheticVsNaturalPeptidesPage() {
  return (
    <LearnPage
      copy={await getContent('learn.synthetic-vs-natural-peptides')}
      notice={
        <div className="glass rounded-xl p-5 mb-10 border border-brand-500/20">
          <div className="flex gap-3">
            <FlaskConical className="w-5 h-5 text-brand-400 shrink-0 mt-0.5" />
            <p className="text-sm text-white/50 leading-relaxed">
              The information on this page is provided for educational and research purposes only. It
              does not constitute medical advice and is not intended to diagnose, treat, cure, or
              prevent any disease. All products referenced are sold for research use only.
            </p>
          </div>
        </div>
      }
    />
  )
}
