import { redirect } from 'next/navigation'
import Link from 'next/link'
import { PenLine } from 'lucide-react'
import { adminSession } from '@/lib/admin/session'
import { CONTENT_BLOCKS } from '@/lib/site-content-defs'
import { getContentAdmin } from '@/lib/site-content'
import { getTierLabels } from '@/lib/tier-benefits'
import { ContentBlocksList } from '@/components/admin/content-block-editor'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Page copy' }

export default async function AdminContentPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  if (!(await adminSession())) redirect('/auth/login')
  const { page } = await searchParams
  const [data, labels] = await Promise.all([getContentAdmin(), getTierLabels()])
  const pages = [...new Set(CONTENT_BLOCKS.map((b) => b.page))]
  const current = page && pages.includes(page) ? page : pages[0]
  const blocks = CONTENT_BLOCKS.filter((b) => b.page === current)
  const editedCount = (p: string) => data.filter((d) => d.edited.length && CONTENT_BLOCKS.find((b) => b.id === d.id)?.page === p).length

  return (
    <div className="pb-16">
      <h1 className="text-2xl font-bold flex items-center gap-3">
        <PenLine className="w-6 h-6 text-brand-400" /> Page copy
      </h1>
      <p className="text-white/40 mt-1 mb-6 text-sm max-w-3xl">
        The words, photos and buttons on the store&apos;s pages. Everything starts as the copy the store shipped with; a
        save is live at once, and &ldquo;Use the original copy&rdquo; puts a section back. Tier names, prices and perks are on{' '}
        <Link href="/admin/membership" className="underline">Membership &amp; promos</Link>; promotion banners on its Promotions tab;
        legal pages and Research Use Only notices stay fixed.
      </p>
      <div className="flex gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/10 w-full sm:w-fit overflow-x-auto mb-6" role="tablist">
        {pages.map((p) => (
          <Link key={p} href={`/admin/content?page=${encodeURIComponent(p)}`} role="tab" aria-selected={p === current}
            className={`inline-flex items-center gap-2 px-4 min-h-[40px] rounded-lg text-sm whitespace-nowrap ${p === current ? 'bg-brand-500 text-white' : 'text-white/60 hover:text-white'}`}>
            {p}
            {editedCount(p) > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/15">{editedCount(p)} edited</span>}
          </Link>
        ))}
      </div>
      <ContentBlocksList key={current} blocks={blocks} data={data} optionLabels={{ CLUB: labels.CLUB, PLUS: labels.PLUS, PREMIUM: labels.PREMIUM }} />
    </div>
  )
}
