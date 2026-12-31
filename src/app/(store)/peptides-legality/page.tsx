import type { Metadata } from 'next'
import { FlaskConical } from 'lucide-react'
import { getContent } from '@/lib/site-content'
import { str } from '@/lib/site-content-defs'
import { LearnPage } from '@/components/store/learn-page'

// Copy: admin → Page copy → Education pages (lib/site-content-learn.ts).
// The notice below is compliance text and stays in code.
export async function generateMetadata(): Promise<Metadata> {
  const c = await getContent('learn.peptides-legality')
  return { title: str(c, 'seoTitle'), description: str(c, 'seoDesc') || undefined }
}

export default async function PeptidesLegalityPage() {
  return (
    <LearnPage
      copy={await getContent('learn.peptides-legality')}
      notice={
        <div className="glass rounded-xl p-5 mb-10 border border-brand-500/20">
          <div className="flex gap-3">
            <FlaskConical className="w-5 h-5 text-brand-400 shrink-0 mt-0.5" />
            <p className="text-sm text-white/50 leading-relaxed">
              This page provides general educational information about the regulatory landscape
              surrounding research peptides. It is not legal advice. Consult a qualified legal
              professional for guidance specific to your jurisdiction and use case. All products sold
              by The Vitality Project are for research use only.
            </p>
          </div>
        </div>
      }
    />
  )
}
