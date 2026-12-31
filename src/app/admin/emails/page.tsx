import { redirect } from 'next/navigation'
import Link from 'next/link'
import { MailOpen } from 'lucide-react'
import { adminSession } from '@/lib/admin/session'
import { EMAIL_COPY } from '@/lib/email-copy-defs'
import { getEmailCopyAdmin } from '@/lib/email-copy'
import { EmailCopyEditor } from '@/components/admin/email-copy-editor'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Email wording' }

export default async function AdminEmailsPage() {
  const admin = await adminSession()
  if (!admin) redirect('/auth/login')
  const rows = await getEmailCopyAdmin()
  return (
    <div className="pb-16">
      <h1 className="text-2xl font-bold flex items-center gap-3">
        <MailOpen className="w-6 h-6 text-brand-400" /> Email wording
      </h1>
      <p className="text-white/40 mt-1 mb-6 text-sm max-w-3xl">
        The subject and wording of the emails customers and members get. Each starts as the original wording; a save
        applies to the next email sent. Which emails go out at all is set under{' '}
        <Link href="/admin/notifications/settings" className="underline">Notifications → Settings</Link>. Payment details
        come from <Link href="/admin/settings" className="underline">Settings</Link>.
      </p>
      <EmailCopyEditor defs={EMAIL_COPY} initial={rows} adminEmail={admin.email} />
    </div>
  )
}
