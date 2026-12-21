import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { ShieldCheck } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { TwoFactorPanel } from './two-factor-panel'
import { SessionsPanel } from './sessions-panel'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Security', robots: { index: false } }

export default async function SecurityPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/auth/login?callbackUrl=/account/security')

  return (
    <div>
      <div className="flex items-center gap-3 mb-2">
        <ShieldCheck className="w-5 h-5 text-brand-400" />
        <h1 className="text-2xl font-bold">Security</h1>
      </div>
      <p className="text-white/40 mb-8">Two-step sign-in and the devices signed in to your account.</p>
      <div className="space-y-6">
        <TwoFactorPanel isAdmin={session.user.role === 'ADMIN'} />
        <SessionsPanel />
      </div>
    </div>
  )
}
