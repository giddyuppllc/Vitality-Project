import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { verifySecondFactor, type SecondFactorResult } from '@/lib/two-factor'

/**
 * Re-authentication for sensitive account actions (two-step on/off, account
 * deletion): the current password, plus the two-step code when it is on.
 */
export type ReauthResult =
  | { ok: true; user: { id: string; email: string; name: string | null; role: string; twoFAEnabled: boolean } }
  | { ok: false; error: string; status: number; twoFactorRequired?: boolean }

export async function reauthenticate(userId: string, password: string | undefined, code?: string | undefined, opts: { requireCode?: boolean; context?: string } = {}): Promise<ReauthResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, passwordHash: true, twoFAEnabled: true },
  })
  if (!user) return { ok: false, error: 'Account not found', status: 404 }
  if (!user.passwordHash) return { ok: false, error: 'Set a password first (use "Forgot password" on the sign-in page).', status: 400 }
  if (!password || !(await bcrypt.compare(password, user.passwordHash))) {
    return { ok: false, error: 'Current password is incorrect', status: 403 }
  }
  if (user.twoFAEnabled && opts.requireCode !== false) {
    if (!code?.trim()) return { ok: false, error: 'Enter your two-step code', status: 400, twoFactorRequired: true }
    const r: SecondFactorResult = await verifySecondFactor(user.id, code, opts.context ?? 'reauth')
    if (r === 'locked') return { ok: false, error: 'Too many wrong codes. Wait 15 minutes and try again.', status: 429, twoFactorRequired: true }
    if (r !== 'ok') return { ok: false, error: 'That code did not match.', status: 403, twoFactorRequired: true }
  }
  const { passwordHash: _ph, ...safe } = user
  void _ph
  return { ok: true, user: safe }
}
