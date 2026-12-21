import Link from 'next/link'
import { HelpCircle } from 'lucide-react'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { Badge } from '@/components/ui/badge'
import { Pager, TabLinks, buttonCls, fmtDateTime, hrefWith, inputCls } from '@/components/admin/list-kit'
import { QuestionModeration } from '@/components/admin/question-moderation'
import { QA_ADMIN_REMINDER } from '@/lib/product-questions'

export const dynamic = 'force-dynamic'

const PAGE = 25
const VIEWS: Record<string, { label: string; where: Prisma.ProductQuestionWhereInput }> = {
  todo: { label: 'Needs an answer', where: { status: 'PENDING', answer: null } },
  drafted: { label: 'Answered, not published', where: { status: 'PENDING', NOT: { answer: null } } },
  published: { label: 'Published', where: { status: 'PUBLISHED' } },
  rejected: { label: 'Rejected', where: { status: 'REJECTED' } },
}

export default async function AdminQuestionsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; page?: string }> }) {
  const sp = await searchParams
  const view = sp.view && VIEWS[sp.view] ? sp.view : 'todo'
  const q = (sp.q ?? '').trim().slice(0, 120)
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1)
  const search: Prisma.ProductQuestionWhereInput = q ? { OR: [{ question: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] } : {}
  const where = { AND: [VIEWS[view].where, search] }

  const [counts, total, rows] = await Promise.all([
    Promise.all(Object.entries(VIEWS).map(async ([k, v]) => [k, await prisma.productQuestion.count({ where: v.where })] as const)),
    prisma.productQuestion.count({ where }),
    prisma.productQuestion.findMany({ where, orderBy: { createdAt: view === 'todo' ? 'asc' : 'desc' }, take: PAGE, skip: (page - 1) * PAGE }),
  ])
  const products = await prisma.product.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.productId))] } }, select: { id: true, name: true, slug: true } })
  const productOf = new Map(products.map((p) => [p.id, p]))
  const count = new Map(counts)

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <HelpCircle className="w-6 h-6 text-brand-400" /> Product Q&amp;A
        </h1>
        <p className="text-white/40 mt-1">Questions stay private until you answer and publish them. The shopper is emailed when the answer goes live.</p>
      </div>

      <TabLinks
        active={view}
        tabs={Object.entries(VIEWS).map(([k, v]) => ({ key: k, label: v.label, count: count.get(k) ?? 0, href: hrefWith('/admin/questions', { view: k === 'todo' ? null : k, q }) }))}
      />

      <form method="get" action="/admin/questions" className="glass rounded-xl flex flex-wrap items-center gap-2 px-4 py-3 mb-4">
        {view !== 'todo' ? <input type="hidden" name="view" value={view} /> : null}
        <label htmlFor="qa-search" className="sr-only">Search questions</label>
        <input id="qa-search" type="search" name="q" defaultValue={q} placeholder="Search question text or email" className={`${inputCls} flex-1 min-w-[12rem]`} />
        <button type="submit" className={buttonCls}>Search</button>
      </form>

      <div className="space-y-4">
        {rows.map((r) => {
          const p = productOf.get(r.productId)
          return (
            <article key={r.id} className="glass rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2 text-xs text-white/40">
                  {p ? (
                    <Link href={`/products/${p.slug}`} target="_blank" className="text-brand-400 hover:text-brand-300 font-medium">{p.name}</Link>
                  ) : (
                    <span>Product removed</span>
                  )}
                  <span>· {fmtDateTime(r.createdAt)}</span>
                  <Badge variant={r.status === 'PUBLISHED' ? 'success' : r.status === 'REJECTED' ? 'danger' : 'warning'}>
                    {r.status === 'PUBLISHED' ? 'Published' : r.status === 'REJECTED' ? 'Rejected' : 'Private'}
                  </Badge>
                </div>
                <p className="text-sm whitespace-pre-wrap wrap-break-word">{r.question}</p>
                <p className="text-xs text-white/35 mt-2">
                  {r.name ? `${r.name} · ` : ''}{r.email}{r.userId ? ' · signed in' : ' · guest'}
                </p>
              </div>
              <QuestionModeration id={r.id} status={r.status} answer={r.answer} reminder={QA_ADMIN_REMINDER} />
            </article>
          )
        })}
        {rows.length === 0 ? (
          <div className="glass rounded-2xl p-10 text-center text-sm text-white/35">{q ? 'No questions match that search.' : 'Nothing here.'}</div>
        ) : null}
      </div>
      <Pager page={page} pages={Math.max(1, Math.ceil(total / PAGE))} href={(n) => hrefWith('/admin/questions', { view: view === 'todo' ? null : view, q, page: n > 1 ? n : null })} />
    </div>
  )
}
