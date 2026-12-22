import type { Metadata } from 'next'
import Link from 'next/link'
import { Clock, FileCheck2, XCircle } from 'lucide-react'
import { findInfoRequestByToken } from '@/lib/wholesale-docs'
import { WHOLESALE_RUO_NOTICE, infoRequestItemLabel } from '@/lib/wholesale-shared'
import { WholesaleDocumentsForm } from '@/components/store/wholesale-documents-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Send your wholesale documents',
  robots: { index: false, follow: false },
  // The link carries a one-time token: never leak it in a Referer header.
  referrer: 'no-referrer',
}

function Notice({ icon: Icon, title, children }: { icon: typeof Clock; title: string; children: React.ReactNode }) {
  return (
    <div className="glass rounded-2xl p-8 max-w-xl mx-auto text-center">
      <Icon className="w-10 h-10 text-brand-400 mx-auto mb-4" />
      <h1 className="text-2xl font-bold mb-3">{title}</h1>
      <div className="text-white/60 space-y-3">{children}</div>
    </div>
  )
}

/**
 * Where a wholesale applicant answers a request for more information. Opened
 * from the one-time link in their email; nothing here needs a login.
 */
export default async function WholesaleDocumentsPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const found = await findInfoRequestByToken(token)

  let body: React.ReactNode
  if (found.state === 'open') {
    const { request, account } = found
    body = (
      <div className="glass rounded-2xl p-6 md:p-8 max-w-2xl mx-auto">
        <p className="text-xs uppercase tracking-[0.2em] text-brand-300/80 mb-2">Wholesale inquiry</p>
        <h1 className="text-2xl font-bold mb-1">{account.businessName}</h1>
        <p className="text-sm text-white/50 mb-6">
          Hi {account.contactName}, to finish reviewing your wholesale inquiry we need the following.
        </p>
        {request.items.length > 0 && (
          <ul className="list-disc pl-5 space-y-1 text-sm text-white/80 mb-4">
            {request.items.map((i) => (
              <li key={i}>{infoRequestItemLabel(i)}</li>
            ))}
          </ul>
        )}
        {request.message && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 mb-6">
            <p className="text-xs uppercase tracking-wider text-white/40 mb-2">From our team</p>
            <p className="text-sm text-white/70 whitespace-pre-wrap">{request.message}</p>
          </div>
        )}
        <WholesaleDocumentsForm token={token} expiresAt={request.expiresAt.toISOString()} />
      </div>
    )
  } else if (found.state === 'used') {
    body = (
      <Notice icon={FileCheck2} title="We already have your answer">
        <p>This link has been used. We&apos;ll email you once your inquiry has been reviewed.</p>
        <p>Need to send something else? Reply to our email.</p>
      </Notice>
    )
  } else if (found.state === 'expired') {
    body = (
      <Notice icon={Clock} title="This link has expired">
        <p>Reply to our email and we&apos;ll send you a new link.</p>
        <Link href="/contact" className="text-brand-400 hover:text-brand-300 text-sm">Contact us</Link>
      </Notice>
    )
  } else {
    body = (
      <Notice icon={XCircle} title="This link isn't valid">
        <p>Please open the link from our most recent email. If it still doesn&apos;t work, reply to that email.</p>
        <Link href="/contact" className="text-brand-400 hover:text-brand-300 text-sm">Contact us</Link>
      </Notice>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {body}
      <p className="mt-10 text-xs text-white/40 max-w-3xl mx-auto text-center">{WHOLESALE_RUO_NOTICE}</p>
    </div>
  )
}
