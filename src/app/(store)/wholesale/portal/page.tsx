import type { Metadata } from 'next'
import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { Clock, FileQuestion, Lock, ShieldAlert, XCircle } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import {
  WHOLESALE_RUO_NOTICE,
  getWholesaleAccess,
  getWholesaleCatalogue,
  getWholesaleMinOrderCents,
} from '@/lib/wholesale'
import { WholesaleInquiryForm } from '@/components/store/wholesale-inquiry-form'
import { WholesaleOrderForm } from '@/components/store/wholesale-order-form'
import { buttonClasses } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Wholesale portal',
  robots: { index: false, follow: false },
}

function StatusCard({ icon: Icon, title, children }: { icon: typeof Clock; title: string; children: React.ReactNode }) {
  return (
    <div className="glass rounded-2xl p-8 max-w-xl mx-auto text-center">
      <Icon className="w-10 h-10 text-brand-400 mx-auto mb-4" />
      <h1 className="text-2xl font-bold mb-3">{title}</h1>
      <div className="text-white/60 space-y-3">{children}</div>
    </div>
  )
}

/**
 * The wholesale portal. Prices and the catalogue are fetched — and sent to
 * the browser — only for an APPROVED account linked to the signed-in login.
 */
export default async function WholesalePortalPage() {
  const session = await getServerSession(authOptions)
  const access = await getWholesaleAccess(session?.user ? { id: session.user.id, email: session.user.email } : null)

  let body: React.ReactNode
  if (access.kind === 'anonymous') {
    body = (
      <StatusCard icon={Lock} title="Wholesale portal">
        <p>Sign in with the email on your approved wholesale account.</p>
        <div className="flex flex-wrap gap-3 justify-center pt-2">
          <Link href="/auth/login?callbackUrl=/wholesale/portal" className={buttonClasses({})}>
            Sign in
          </Link>
          <Link href="/wholesale" className={buttonClasses({ variant: 'outline' })}>
            Inquire about wholesale
          </Link>
        </div>
      </StatusCard>
    )
  } else if (access.kind === 'none') {
    body = (
      <div className="glass rounded-2xl p-6 md:p-8 max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold mb-1">Inquire about wholesale</h1>
        <p className="text-sm text-white/50 mb-6">
          This login doesn&apos;t have a wholesale account yet. Tell us about your business and we&apos;ll reply by
          email.
        </p>
        <WholesaleInquiryForm defaultEmail={access.email} />
      </div>
    )
  } else if (!access.approved) {
    const s = access.status
    body =
      s === 'PENDING' ? (
        <StatusCard icon={Clock} title="Your inquiry is being reviewed">
          <p>
            We have {access.account.businessName}&apos;s wholesale inquiry. We&apos;ll email {access.account.email} as
            soon as it has been reviewed.
          </p>
        </StatusCard>
      ) : s === 'INFO_REQUESTED' ? (
        <StatusCard icon={FileQuestion} title="We need a little more information">
          <p>
            We emailed {access.account.email} a secure link to send us a few documents about{' '}
            {access.account.businessName}. Once we have them, we&apos;ll finish reviewing your inquiry.
          </p>
          <p className="text-sm">Can&apos;t find the email? Check your spam folder, or reply to any of our emails.</p>
        </StatusCard>
      ) : s === 'REJECTED' ? (
        <StatusCard icon={XCircle} title="We can't offer a wholesale account right now">
          <p>Your inquiry wasn&apos;t approved. If your circumstances have changed, you can send an updated inquiry.</p>
          <Link href="/wholesale" className="text-brand-400 hover:text-brand-300 text-sm">Send an updated inquiry</Link>
        </StatusCard>
      ) : s === 'SUSPENDED' ? (
        <StatusCard icon={ShieldAlert} title="Wholesale ordering is paused">
          <p>Ordering on this wholesale account is paused. Please contact us if you have questions.</p>
          <Link href="/contact" className="text-brand-400 hover:text-brand-300 text-sm">Contact us</Link>
        </StatusCard>
      ) : (
        // APPROVED, but on a different login than this one.
        <StatusCard icon={Lock} title="Sign in with your wholesale login">
          <p>The wholesale account for {access.account.email} is linked to a different login. Sign in with that one.</p>
        </StatusCard>
      )
  } else {
    const [catalogue, minimum, addresses] = await Promise.all([
      getWholesaleCatalogue(access.account.id),
      getWholesaleMinOrderCents(),
      prisma.address.findMany({
        where: { userId: session!.user.id },
        orderBy: [{ isDefault: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { name: true, line1: true, line2: true, city: true, state: true, zip: true },
      }),
    ])
    body = (
      <>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-brand-300/80 mb-2">Wholesale portal</p>
            <h1 className="text-3xl font-bold">{access.account.businessName}</h1>
            <p className="text-sm text-white/50 mt-1">Prices shown are your account&apos;s wholesale prices.</p>
          </div>
          <Link href="/wholesale/portal/orders" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
            Your wholesale orders
          </Link>
        </div>
        {access.account.quoteNote && (
          <div className="glass rounded-2xl p-5 mb-8">
            <p className="text-xs uppercase tracking-wider text-white/40 mb-2">A note about your pricing</p>
            <p className="text-sm text-white/70 whitespace-pre-wrap">{access.account.quoteNote}</p>
          </div>
        )}
        <WholesaleOrderForm
          catalogue={catalogue}
          minimumCents={minimum}
          defaultAddress={addresses[0] ?? { name: access.account.contactName }}
        />
      </>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {body}
      <p className="mt-10 text-xs text-white/40 max-w-3xl mx-auto text-center">{WHOLESALE_RUO_NOTICE}</p>
    </div>
  )
}
