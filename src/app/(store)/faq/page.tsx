import type { Metadata } from 'next'
import { getContent } from '@/lib/site-content'
import { qaList, str } from '@/lib/site-content-defs'
import { RichText } from '@/components/store/rich-text'

// Copy: admin → Page copy → Info pages → FAQ.
export async function generateMetadata(): Promise<Metadata> {
  const c = await getContent('page.faq')
  return { title: str(c, 'seoTitle'), description: str(c, 'seoDesc') || undefined }
}

export default async function FaqPage() {
  const c = await getContent('page.faq')
  const faqs = qaList(c, 'faqs')
  const groups = [...new Set(faqs.map((f) => f.group))]
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="mb-12">
        {str(c, 'kicker') && <p className="text-brand-400 text-sm font-medium uppercase tracking-widest mb-3">{str(c, 'kicker')}</p>}
        <h1 className="text-4xl font-bold">{str(c, 'title')}</h1>
        {str(c, 'intro') && <div className="mt-4"><RichText text={str(c, 'intro')} className="text-white/50 text-lg leading-relaxed" /></div>}
      </div>

      <div className="space-y-10">
        {groups.map((group) => (
          <div key={group || '-'}>
            {group && <h2 className="text-sm font-semibold text-white/40 uppercase tracking-widest mb-4">{group}</h2>}
            <div className="space-y-3">
              {faqs.filter((f) => f.group === group).map((item, i) => (
                <div key={`${item.q}-${i}`} className="glass rounded-2xl p-6">
                  <h3 className="font-semibold mb-2">{item.q}</h3>
                  <RichText text={item.a} className="text-white/55 text-sm leading-relaxed" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
