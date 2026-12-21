export const dynamic = 'force-dynamic'

import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { AdminSidebar } from '@/components/admin/sidebar'
import { AdminReauth } from '@/components/admin/save-guard'
import { isStaffRole } from '@/lib/admin/permissions'
import { TwoFactorNudge } from '@/components/admin/two-factor-nudge'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions)

  // ADMIN, or FULFILMENT staff (the proxy keeps them to orders + fulfilments).
  if (!session || !isStaffRole(session.user.role)) {
    redirect('/auth/login')
  }

  return (
    <div className="lg:flex min-h-screen" style={{ background: '#0f0f12', color: '#fff' }}>
      <AdminSidebar role={session.user.role} />
      {/* min-w-0 lets the content column shrink below its intrinsic width so
          wide tables scroll within their own container instead of pushing the
          whole page wider than the viewport on phones/tablets. */}
      <main className="flex-1 min-w-0 overflow-auto">
        <div className="admin-scope p-4 sm:p-6 lg:p-8">
          <TwoFactorNudge userId={session.user.id} />
          {children}
        </div>
      </main>
      {/* Sign-in-again dialog for any admin save whose session expired (keeps the page and its edits). */}
      <AdminReauth />
    </div>
  )
}
