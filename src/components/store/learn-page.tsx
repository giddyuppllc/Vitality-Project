import Link from 'next/link'
import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cards, qaList, str, type ContentValues } from '@/lib/site-content-defs'
import { InfoArticle } from '@/components/store/info-article'
import { RichText } from '@/components/store/rich-text'

/** Rich-text markup → plain text (for the FAQ structured data). */
const plain = (t: string) =>
  t
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
    .replace(/^\s*-\s+/gm, '')
    .replace(/\s*\n\s*/g, ' ')
    .trim()

/**
 * An education page (Page copy → Education pages, lib/site-content-learn.ts):
 * header, the page's fixed compliance `notice`, an optional highlight box,
 * the sections, an optional Core Principle box, optional questions (also as
 * FAQPage structured data) and the Continue Exploring links.
 */
export function LearnPage({ copy, notice }: { copy: ContentValues; notice: ReactNode }) {
  const faqs = qaList(copy, 'faqs')
  const explore = cards(copy, 'explore').filter((l) => l.href)
  const faqSchema = faqs.length
    ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: plain(f.a) } })),
      }
    : null
  return (
    <InfoArticle
      copy={copy}
      notice={
        <>
          {faqSchema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema).replace(/</g, '\\u003c') }} />}
          {notice}
          {str(copy, 'highlight') && (
            <div className="glass rounded-2xl p-8 mb-10 border border-brand-500/20">
              {str(copy, 'highlightLabel') && (
                <p className="text-brand-400 text-xs font-semibold uppercase tracking-widest mb-3">{str(copy, 'highlightLabel')}</p>
              )}
              <RichText text={str(copy, 'highlight')} className="text-white/80 text-lg leading-relaxed" />
            </div>
          )}
        </>
      }
    >
      {str(copy, 'principle') && (
        <div className="mt-8 rounded-2xl p-8 bg-brand-500/10 border border-brand-500/30">
          <p className="text-brand-400 text-xs font-semibold uppercase tracking-widest mb-3">Core Principle</p>
          <RichText text={str(copy, 'principle')} className="text-gray-900/90 text-lg leading-relaxed font-medium" />
        </div>
      )}

      {faqs.length > 0 && (
        <div className="mt-16">
          {str(copy, 'faqHeading') && <h2 className="text-2xl font-bold mb-2">{str(copy, 'faqHeading')}</h2>}
          {str(copy, 'faqIntro') && <p className="text-white/50 text-sm mb-8">{str(copy, 'faqIntro')}</p>}
          <div className="space-y-3">
            {faqs.map((item, i) => (
              <details key={`${item.q}-${i}`} className="glass rounded-2xl group">
                <summary className="p-6 cursor-pointer flex items-center justify-between gap-4 list-none [&::-webkit-details-marker]:hidden">
                  <h3 className="font-semibold">{item.q}</h3>
                  <ChevronDown className="w-5 h-5 text-white/40 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-6 pb-6 -mt-2">
                  <RichText text={item.a} className="text-white/60 text-sm leading-relaxed" />
                </div>
              </details>
            ))}
          </div>
        </div>
      )}

      {explore.length > 0 && (
        <div className="mt-16 glass rounded-2xl p-8">
          {str(copy, 'exploreHeading') && <h2 className="text-lg font-bold mb-4">{str(copy, 'exploreHeading')}</h2>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {explore.map((l, i) =>
              l.href!.startsWith('/') ? (
                <Link key={i} href={l.href!} className="text-brand-400 hover:text-brand-300 text-sm font-medium transition-colors">
                  {l.title} &rarr;
                </Link>
              ) : (
                <a key={i} href={l.href} rel="noopener noreferrer" className="text-brand-400 hover:text-brand-300 text-sm font-medium transition-colors">
                  {l.title} &rarr;
                </a>
              ),
            )}
          </div>
        </div>
      )}
    </InfoArticle>
  )
}
