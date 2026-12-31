import type { ReactNode } from 'react'
import { sectionList, str, type ContentValues } from '@/lib/site-content-defs'
import { RichText } from '@/components/store/rich-text'

/**
 * The layout of the store's info and education pages, filled from a
 * Page copy block (fields: kicker, title, intro, sections). `notice` is
 * fixed compliance text rendered by the page itself, never from the block.
 */
export function InfoArticle({ copy, notice, children }: { copy: ContentValues; notice?: ReactNode; children?: ReactNode }) {
  const sections = sectionList(copy, 'sections')
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="mb-12">
        {str(copy, 'kicker') && <p className="text-brand-400 text-sm font-medium uppercase tracking-widest mb-3">{str(copy, 'kicker')}</p>}
        <h1 className="text-4xl font-bold mb-4">{str(copy, 'title')}</h1>
        {str(copy, 'intro') && <RichText text={str(copy, 'intro')} className="text-white/50 text-lg leading-relaxed" />}
      </div>
      {notice}
      {sections.length > 0 && (
        <div className="space-y-8">
          {sections.map((sec, i) => (
            <div key={i} className="glass rounded-2xl p-8">
              {sec.heading && <h2 className="text-xl font-bold mb-3">{sec.heading}</h2>}
              <RichText text={sec.body} />
            </div>
          ))}
        </div>
      )}
      {children}
    </div>
  )
}
