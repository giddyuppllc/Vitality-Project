import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Gift, Users, Wallet, Sparkles } from 'lucide-react'
import type { Metadata } from 'next'
import { getSiteConfig } from '@/lib/site-settings'
import { formatPrice } from '@/lib/utils'

export const dynamic = 'force-dynamic'

/**
 * Public explainer for the customer refer-a-friend programme
 * (lib/customer-referral). Amounts come from Admin → Settings → Refer a
 * Friend; while both are 0 the programme is off and this page sends visitors
 * to the affiliate programme instead.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { referral } = await getSiteConfig()
  return {
    title: 'Refer a Friend',
    description: referral.enabled
      ? 'Refer friends to The Vitality Project and earn store credit when their first order is paid.'
      : 'Partner with The Vitality Project.',
  }
}

export default async function ReferPage() {
  const { referral } = await getSiteConfig()
  if (!referral.enabled) redirect('/affiliate')
  const give = referral.friendCents > 0 ? formatPrice(referral.friendCents) : null
  const get = referral.referrerCents > 0 ? formatPrice(referral.referrerCents) : null

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="text-center mb-16">
        <span className="inline-block text-xs font-medium uppercase tracking-[0.28em] text-brand-400 mb-4">Refer a Friend</span>
        <h1 className="text-4xl md:text-5xl font-bold mb-4">
          {give && get ? (
            <>
              Give <span className="text-brand-400">{give}</span>, Get <span className="text-brand-400">{get}</span>
            </>
          ) : get ? (
            <>
              Get <span className="text-brand-400">{get}</span> for every friend
            </>
          ) : (
            <>
              Give your friends <span className="text-brand-400">{give}</span>
            </>
          )}
        </h1>
        <p className="text-white/60 text-lg max-w-2xl mx-auto leading-relaxed">
          Share your personal link from your account. When a friend creates an account with it and their first order is paid,
          store credit lands automatically.
        </p>
      </div>

      <div className="grid md:grid-cols-3 gap-6 mb-16">
        {[
          { icon: Users, title: '1. Share your link', body: 'Sign in and copy your personal link from Account → Refer a friend.' },
          { icon: Gift, title: '2. They join and order', body: 'Your friend creates an account from your link within 30 days and places an order.' },
          {
            icon: Wallet,
            title: '3. Credit lands',
            body: `When their first order is paid${give && get ? `, they get ${give} and you get ${get}` : get ? `, you get ${get}` : `, they get ${give}`} in store credit.`,
          },
        ].map((step) => (
          <div key={step.title} className="glass rounded-2xl p-6">
            <div className="w-10 h-10 rounded-xl bg-brand-500/15 border border-brand-400/30 flex items-center justify-center mb-4">
              <step.icon className="w-5 h-5 text-brand-400" />
            </div>
            <h2 className="font-semibold text-white mb-2">{step.title}</h2>
            <p className="text-white/50 text-sm leading-relaxed">{step.body}</p>
          </div>
        ))}
      </div>

      <div className="glass rounded-2xl p-8 md:p-10 text-center">
        <Sparkles className="w-8 h-8 text-brand-400 mx-auto mb-4" />
        <h2 className="text-2xl md:text-3xl font-bold mb-3">Ready to share?</h2>
        <div className="flex flex-col sm:flex-row gap-3 justify-center mt-6">
          <Link
            href="/account/refer"
            className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-medium transition-colors"
          >
            Get my referral link
          </Link>
          <Link
            href="/affiliate"
            className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/80 font-medium transition-colors"
          >
            Promote us professionally? See affiliates
          </Link>
        </div>
      </div>

      <p className="mt-10 text-center text-xs text-white/30 max-w-2xl mx-auto leading-relaxed">
        One reward per new customer account. Referring yourself or another of your own email addresses doesn’t count.
        Store credit cannot be redeemed for cash.
      </p>
    </div>
  )
}
