import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { Gift, UserPlus, Wallet } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { getSiteConfig } from '@/lib/site-settings'
import { getOrCreateReferralCode, myReferrals, referralUrl } from '@/lib/customer-referral'
import { formatDate, formatPrice } from '@/lib/utils'
import { CopyField } from './copy-field'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Refer a friend', robots: { index: false } }

const STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Joined — waiting for first order', cls: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
  REWARDED: { label: 'Rewarded', cls: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  BLOCKED: { label: 'Not eligible', cls: 'text-white/50 border-white/10' },
  NO_REWARD: { label: 'Not eligible', cls: 'text-white/50 border-white/10' },
}

export default async function ReferPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/auth/login?callbackUrl=/account/refer')
  const { referral } = await getSiteConfig()

  if (!referral.enabled) {
    return (
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2 mb-2">
          <Gift className="w-6 h-6 text-brand-400" /> Refer a friend
        </h1>
        <div className="glass rounded-2xl p-8 text-center mt-6">
          <p className="text-white/60">Refer-a-friend rewards aren’t running right now.</p>
          <Link href="/account" className="inline-block mt-4 text-sm text-brand-400 hover:text-brand-300">Back to your account</Link>
        </div>
      </div>
    )
  }

  const [code, rows] = await Promise.all([getOrCreateReferralCode(session.user.id), myReferrals(session.user.id)])
  const url = referralUrl(code)
  const earned = rows.reduce((s, r) => s + r.rewardCents, 0)
  const rewarded = rows.filter((r) => r.status === 'REWARDED').length

  return (
    <div>
      <h1 className="text-2xl font-bold flex items-center gap-2">
        <Gift className="w-6 h-6 text-brand-400" /> Refer a friend
      </h1>
      <p className="text-white/40 mt-1 mb-8">
        {referral.referrerCents > 0 && referral.friendCents > 0
          ? `Your friend gets ${formatPrice(referral.friendCents)} in store credit and you get ${formatPrice(referral.referrerCents)} when their first order is paid.`
          : referral.referrerCents > 0
            ? `You get ${formatPrice(referral.referrerCents)} in store credit when a friend’s first order is paid.`
            : `Your friend gets ${formatPrice(referral.friendCents)} in store credit when their first order is paid.`}
      </p>

      <div className="glass rounded-2xl p-6 mb-6">
        <h2 className="font-semibold mb-1">Your link</h2>
        <p className="text-sm text-white/40 mb-4">Your friend creates an account from this link within 30 days.</p>
        <CopyField value={url} label="Your referral link" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="glass rounded-2xl p-5">
          <UserPlus className="w-5 h-5 text-brand-400 mb-2" />
          <p className="text-2xl font-bold tabular-nums">{rows.length}</p>
          <p className="text-xs text-white/40">friends joined</p>
        </div>
        <div className="glass rounded-2xl p-5">
          <Gift className="w-5 h-5 text-emerald-400 mb-2" />
          <p className="text-2xl font-bold tabular-nums">{rewarded}</p>
          <p className="text-xs text-white/40">first orders paid</p>
        </div>
        <div className="glass rounded-2xl p-5">
          <Wallet className="w-5 h-5 text-amber-400 mb-2" />
          <p className="text-2xl font-bold tabular-nums">{formatPrice(earned)}</p>
          <p className="text-xs text-white/40">credit earned</p>
        </div>
      </div>

      <div className="glass rounded-2xl p-6">
        <h2 className="font-semibold mb-4">Your referrals</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-white/40">No one has joined from your link yet. Share it with a friend to get started.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {rows.map((r) => {
              const st = STATUS[r.status] ?? STATUS.NO_REWARD
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-medium">{r.friend}</p>
                    <p className="text-xs text-white/40">Joined {formatDate(r.createdAt)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {r.rewardCents > 0 && <span className="text-emerald-400 tabular-nums">+{formatPrice(r.rewardCents)}</span>}
                    <span className={`text-xs px-2.5 py-1 rounded-full border ${st.cls}`}>{st.label}</span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        <p className="text-xs text-white/30 mt-4">
          One reward per new customer. Credit can’t be exchanged for cash. Referring yourself or another of your own email addresses doesn’t count.
        </p>
      </div>
    </div>
  )
}
