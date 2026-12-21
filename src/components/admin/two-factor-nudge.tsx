import Link from 'next/link'
import { ShieldAlert } from 'lucide-react'
import { prisma } from '@/lib/prisma'

/**
 * Admin console banner while the signed-in admin has no two-step sign-in.
 * Encouraged, not forced: the console works the same either way.
 */
export async function TwoFactorNudge({ userId }: { userId: string }) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { twoFAEnabled: true } }).catch(() => null)
  if (!u || u.twoFAEnabled) return null
  return (
    <div role="note" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-4 py-3 text-sm">
      <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
      <p className="flex-1 min-w-[200px] text-amber-100/90">
        Protect the admin console: turn on two-step sign-in so a stolen password alone can’t open it.
      </p>
      <Link href="/account/security" className="font-medium text-amber-300 hover:text-amber-200 whitespace-nowrap">
        Set it up →
      </Link>
    </div>
  )
}
