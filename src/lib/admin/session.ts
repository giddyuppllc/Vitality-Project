import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { can, type Permission, type StaffRole } from '@/lib/admin/permissions'

/** The signed-in ADMIN (id + email), or null. */
export async function adminSession(): Promise<{ id: string; email: string | null } | null> {
  const s = await getServerSession(authOptions)
  if (!s?.user?.id || s.user.role !== 'ADMIN') return null
  return { id: s.user.id, email: s.user.email ?? null }
}

/**
 * The signed-in staff member (ADMIN, or FULFILMENT when the permission allows
 * it — lib/admin/permissions.ts), or null. Use only on the routes fulfilment
 * staff are meant to reach; everything else keeps adminSession().
 */
export async function staffSession(
  perm: Permission,
): Promise<{ id: string; email: string | null; role: StaffRole } | null> {
  const s = await getServerSession(authOptions)
  if (!s?.user?.id || !can(s.user.role, perm)) return null
  return { id: s.user.id, email: s.user.email ?? null, role: s.user.role as StaffRole }
}
