import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

/** The signed-in ADMIN (id + email), or null. */
export async function adminSession(): Promise<{ id: string; email: string | null } | null> {
  const s = await getServerSession(authOptions)
  if (!s?.user?.id || s.user.role !== 'ADMIN') return null
  return { id: s.user.id, email: s.user.email ?? null }
}
