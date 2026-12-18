import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { NewTicketForm } from './new-ticket-form'

export const dynamic = 'force-dynamic'

// Signed-in customers only — a guest is sent to sign in first (server-side,
// so the form never loads and fires a 401 order lookup).
export default async function NewTicketPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/auth/login?callbackUrl=/account/support/new')
  return <NewTicketForm />
}
