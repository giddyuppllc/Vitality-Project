import type { Metadata } from 'next'
import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { Building2, FileCheck2, Receipt, ShieldCheck } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { formatCents, getWholesaleAccess, getWholesaleMinOrderCents, WHOLESALE_RUO_NOTICE } from '@/lib/wholesale'
import { WholesaleInquiryForm } from '@/components/store/wholesale-inquiry-form'
import { buttonClasses } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Wholesale',
  description: 'Wholesale research compounds for laboratories and research-focused businesses. Inquire about a wholesale account.',
}

export default async function WholesalePage() {
  const session = await getServerSession(authOptions)
  const [access, minimum] = await Promise.all([
    getWholesaleAccess(session?.user ? { id: session.user.id, email: session.user.email } : null),
    getWholesaleMinOrderCents(),
  ])
  // A rejected business may send an updated inquiry; any other account goes to the portal.
  const hasAccount = access.kind === 'account' && access.status !== 'REJECTED'

  const points = [
    { icon: Building2, title: 'For research businesses', body: 'Laboratories, research programmes and qualified resellers ordering at volume.' },
    { icon: Receipt, title: 'Invoiced, simply', body: 'Pay by Zelle, or ask us for a pay link. Shipping and any tax are added to your invoice.' },
    { icon: FileCheck2, title: 'Documented quality', body: 'Certificates of analysis are published for our catalogue.' },
    { icon: ShieldCheck, title: `${formatCents(minimum)} minimum`, body: 'One order minimum across the catalogue — mix products and sizes freely.' },
  ]

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="max-w-3xl">
        <p className="text-xs uppercase tracking-[0.2em] text-brand-300/80 mb-3">Wholesale</p>
        <h1 className="text-3xl md:text-4xl font-bold mb-4">Wholesale for research businesses</h1>
        <p className="text-white/60 text-lg">
          Order The Vitality Project catalogue at wholesale prices through a private portal. Tell us about your
          business below — once your account is approved you can order online and we invoice you.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 my-10">
        {points.map((pt) => (
          <div key={pt.title} className="glass rounded-2xl p-5">
            <pt.icon className="w-5 h-5 text-brand-400 mb-3" />
            <h2 className="font-semibold mb-1">{pt.title}</h2>
            <p className="text-sm text-white/55">{pt.body}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-8 items-start">
        <div className="glass rounded-2xl p-6 md:p-8">
          {hasAccount ? (
            <div className="text-center py-6">
              <h2 className="text-xl font-semibold mb-2">You already have a wholesale account on file</h2>
              <p className="text-white/60 mb-6">Check its status or place an order in the wholesale portal.</p>
              <Link href="/wholesale/portal" className={buttonClasses({ size: 'lg' })}>
                Open the wholesale portal
              </Link>
            </div>
          ) : (
            <>
              <h2 className="text-xl font-semibold mb-1">Inquire about wholesale</h2>
              <p className="text-sm text-white/50 mb-6">We review every inquiry and reply by email.</p>
              <WholesaleInquiryForm
                defaultEmail={access.kind === 'none' ? access.email : access.kind === 'account' ? access.account.email : undefined}
              />
            </>
          )}
        </div>
        <aside className="space-y-4">
          <div className="glass rounded-2xl p-5">
            <h2 className="font-semibold mb-2">Already approved?</h2>
            <p className="text-sm text-white/55 mb-4">Sign in with the email on your wholesale account.</p>
            <Link href="/wholesale/portal" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
              Wholesale portal
            </Link>
          </div>
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-300/90 mb-2">Research use only</p>
            <p className="text-sm text-white/60">{WHOLESALE_RUO_NOTICE}</p>
          </div>
        </aside>
      </div>
    </div>
  )
}
