import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { Download, FileLock } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { DeleteAccountPanel } from './delete-panel'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Privacy & data', robots: { index: false } }

export default async function PrivacyPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/auth/login?callbackUrl=/account/privacy')
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { twoFAEnabled: true, passwordHash: true } })

  return (
    <div>
      <div className="flex items-center gap-3 mb-2">
        <FileLock className="w-5 h-5 text-brand-400" />
        <h1 className="text-2xl font-bold">Privacy &amp; data</h1>
      </div>
      <p className="text-white/40 mb-8">Get a copy of what we hold about you, or close your account.</p>

      <section className="glass rounded-2xl p-6 mb-6" aria-labelledby="export-h">
        <h2 id="export-h" className="font-semibold">Download my data</h2>
        <p className="text-sm text-white/40 mt-1 mb-4 max-w-xl">
          A JSON file with your profile, addresses, orders and items, reviews, wishlist, email preferences, loyalty and store-credit history,
          referrals, support tickets and any clubhouse posts. You can download it up to 3 times an hour.
        </p>
        <a
          href="/api/account/export"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-dark-700 hover:bg-dark-600 border border-white/10 text-sm font-medium"
        >
          <Download className="w-4 h-4" /> Download my data
        </a>
      </section>

      <DeleteAccountPanel needsCode={!!user?.twoFAEnabled} hasPassword={!!user?.passwordHash} />
    </div>
  )
}
