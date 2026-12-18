import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { AlertTriangle, CheckCircle2, HeartPulse } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { HEALTH_LABEL, loadPricingHealth, type HealthKind } from '@/lib/admin/pricing-health'
import { ResyncButton } from './resync-button'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Pricing health' }

const ORDER: HealthKind[] = ['product-price-drift', 'no-size', 'zero-price', 'member-not-below', 'below-cost', 'missing-cost', 'no-coa']

export default async function PricingHealthPage() {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') redirect('/auth/login')
  const issues = await loadPricingHealth()
  const groups = ORDER.map((k) => ({ kind: k, items: issues.filter((i) => i.kind === k) }))
  const severe = groups.filter((g) => HEALTH_LABEL[g.kind].severe).reduce((s, g) => s + g.items.length, 0)

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-3"><HeartPulse className="w-6 h-6 text-brand-400" /> Pricing health</h1>
        <p className="text-white/40 mt-1 text-sm max-w-3xl">
          Every live product checked right now against the rules the store charges by. Each line links to where you fix it.
        </p>
      </div>
      <div className={`rounded-2xl p-4 flex items-center gap-3 text-sm ${severe ? 'bg-red-500/10 border border-red-500/30 text-red-200' : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200'}`} data-testid="health-summary">
        {severe ? <AlertTriangle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
        {severe ? `${severe} problem${severe === 1 ? ' that affects' : 's that affect'} what shoppers pay.` : 'No problems with what shoppers pay.'}
        <span className="text-white/50">{issues.length - severe} to tidy up (missing cost, CoAs).</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {groups.map((g) => (
          <a key={g.kind} href={`#${g.kind}`} className={`glass rounded-xl p-3 text-center ${g.items.length && HEALTH_LABEL[g.kind].severe ? 'ring-1 ring-red-500/40' : ''}`}>
            <div className={`text-2xl font-bold tabular-nums ${g.items.length ? (HEALTH_LABEL[g.kind].severe ? 'text-red-300' : 'text-amber-300') : 'text-emerald-300'}`}>{g.items.length}</div>
            <div className="text-[11px] text-white/50 leading-tight mt-1">{HEALTH_LABEL[g.kind].title}</div>
          </a>
        ))}
      </div>
      {groups.map((g) => (
        <section key={g.kind} id={g.kind} className="glass rounded-2xl p-5 scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold flex items-center gap-2">
                {g.items.length ? <AlertTriangle className={`w-4 h-4 ${HEALTH_LABEL[g.kind].severe ? 'text-red-400' : 'text-amber-400'}`} /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                {HEALTH_LABEL[g.kind].title} <span className="text-white/40 font-normal">({g.items.length})</span>
              </h2>
              <p className="text-xs text-white/45 mt-0.5">{HEALTH_LABEL[g.kind].help}</p>
            </div>
            {g.kind === 'product-price-drift' && g.items.length > 0 && <ResyncButton />}
          </div>
          {g.items.length > 0 && (
            <ul className="mt-3 divide-y divide-white/5 text-sm">
              {g.items.slice(0, 200).map((i, n) => (
                <li key={`${i.productId}-${i.size}-${n}`} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{i.productName}{i.size ? <span className="text-white/45"> · {i.size}</span> : null}</span>
                  <span className="text-white/55 flex-1 min-w-[12rem]">{i.detail}</span>
                  <Link href={i.href} className="text-brand-300 hover:text-brand-200 text-xs font-semibold">Fix →</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
