import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { generateTotpSecret, matchTotp, otpauthUrl } from '@/lib/totp'

/**
 * Two-step sign-in for store accounts (TOTP authenticator app + one-time
 * recovery codes).
 *
 *  - The secret is stored AES-256-GCM encrypted (User.twoFASecret once on,
 *    UserTwoFactor.pendingSecret while being set up). The key is
 *    TWO_FACTOR_KEY, else NEXTAUTH_SECRET. It is shown once, during setup,
 *    and never returned again.
 *  - A code is accepted for the current 30-second step ±1, and never twice:
 *    UserTwoFactor.lastUsedStep moves forward with a conditional update.
 *  - Recovery codes are SHA-256 hashed at rest and single use.
 *  - Brute force: after MAX_FAILURES wrong codes in LOCK_WINDOW_MS the account
 *    refuses codes until the window passes. Counted from the audit log
 *    (auth.2fa.failure), so it holds across restarts and instances.
 */

export const MAX_FAILURES = 5
export const LOCK_WINDOW_MS = 15 * 60_000
export const RECOVERY_CODE_COUNT = 10
const ISSUER = 'The Vitality Project'

function key(): Buffer {
  const raw = process.env.TWO_FACTOR_KEY || process.env.NEXTAUTH_SECRET
  if (!raw) throw new Error('TWO_FACTOR_KEY / NEXTAUTH_SECRET is not set')
  return createHash('sha256').update(`vp-2fa:${raw}`).digest()
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join(':')
}

export function decryptSecret(stored: string): string | null {
  try {
    const [v, iv, tag, ct] = stored.split(':')
    if (v !== 'v1' || !iv || !tag || !ct) return null
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

const RC_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
function recoveryCode(): string {
  const bytes = randomBytes(10)
  const chars = [...bytes].map((b) => RC_ALPHABET[b % RC_ALPHABET.length])
  return `${chars.slice(0, 5).join('')}-${chars.slice(5).join('')}`
}
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '')
export function hashRecoveryCode(userId: string, code: string): string {
  return createHash('sha256').update(`${userId}:${normalizeRecovery(code)}`).digest('hex')
}

export async function twoFactorStatus(userId: string) {
  const [user, state, remaining] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { twoFAEnabled: true } }),
    prisma.userTwoFactor.findUnique({ where: { userId } }),
    prisma.twoFactorRecoveryCode.count({ where: { userId, usedAt: null } }),
  ])
  return {
    enabled: !!user?.twoFAEnabled,
    enabledAt: state?.enabledAt ?? null,
    pending: !user?.twoFAEnabled && !!state?.pendingSecret,
    recoveryCodesRemaining: user?.twoFAEnabled ? remaining : 0,
  }
}

/** Wrong codes in the current window ≥ MAX_FAILURES. */
export async function twoFactorLocked(userId: string): Promise<boolean> {
  const n = await prisma.auditLog.count({
    where: { userId, action: 'auth.2fa.failure', createdAt: { gte: new Date(Date.now() - LOCK_WINDOW_MS) } },
  })
  return n >= MAX_FAILURES
}

async function recordFailure(userId: string, context: string) {
  await logAudit({ userId, action: 'auth.2fa.failure', entityType: 'User', entityId: userId, metadata: { context } })
}

/** Start (or restart) setup. The caller has already checked the password. */
export async function beginSetup(user: { id: string; email: string }) {
  const secret = generateTotpSecret()
  await prisma.userTwoFactor.upsert({
    where: { userId: user.id },
    update: { pendingSecret: encryptSecret(secret), pendingAt: new Date() },
    create: { userId: user.id, pendingSecret: encryptSecret(secret), pendingAt: new Date() },
  })
  return { secret, otpauthUrl: otpauthUrl({ secret, account: user.email, issuer: ISSUER }) }
}

async function issueRecoveryCodes(userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, recoveryCode)
  await prisma.$transaction([
    prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
    prisma.twoFactorRecoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(userId, c) })) }),
  ])
  return codes
}

/** Accept `step` only if it is newer than the last accepted one (replay guard). */
async function claimStep(userId: string, step: number): Promise<boolean> {
  const r = await prisma.userTwoFactor.updateMany({ where: { userId, lastUsedStep: { lt: step } }, data: { lastUsedStep: step } })
  if (r.count === 1) return true
  // No row yet (account that predates this table): create it with this step.
  const exists = await prisma.userTwoFactor.findUnique({ where: { userId }, select: { userId: true } })
  if (exists) return false
  try {
    await prisma.userTwoFactor.create({ data: { userId, lastUsedStep: step } })
    return true
  } catch {
    return false
  }
}

export type SetupResult = { ok: true; recoveryCodes: string[] } | { ok: false; error: string; status: number }

/** Finish setup with the first code from the app. Returns the recovery codes (shown once). */
export async function confirmSetup(userId: string, code: string): Promise<SetupResult> {
  if (await twoFactorLocked(userId)) return { ok: false, error: 'Too many wrong codes. Wait 15 minutes and try again.', status: 429 }
  const state = await prisma.userTwoFactor.findUnique({ where: { userId } })
  const secret = state?.pendingSecret ? decryptSecret(state.pendingSecret) : null
  if (!secret) return { ok: false, error: 'Start setup again — no setup is in progress.', status: 400 }
  const step = matchTotp(secret, code)
  if (step === null) {
    await recordFailure(userId, 'setup')
    return { ok: false, error: 'That code did not match. Check the time on your phone and try the newest code.', status: 400 }
  }
  const now = new Date()
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { twoFASecret: encryptSecret(secret), twoFAEnabled: true } }),
    prisma.userTwoFactor.update({ where: { userId }, data: { pendingSecret: null, pendingAt: null, lastUsedStep: step, enabledAt: now } }),
  ])
  const recoveryCodes = await issueRecoveryCodes(userId)
  await logAudit({ userId, action: 'auth.2fa.enabled', entityType: 'User', entityId: userId })
  return { ok: true, recoveryCodes }
}

export type SecondFactorResult = 'ok' | 'invalid' | 'locked'

/**
 * Check a 6-digit app code or a recovery code for a user with two-step on.
 * Wrong answers are counted; a locked account refuses everything (even a
 * right code) until the window passes.
 */
export async function verifySecondFactor(userId: string, rawCode: string, context = 'login'): Promise<SecondFactorResult> {
  if (await twoFactorLocked(userId)) return 'locked'
  const code = (rawCode ?? '').trim()
  if (!code) return 'invalid'
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { twoFASecret: true, twoFAEnabled: true } })
  if (!user?.twoFAEnabled || !user.twoFASecret) return 'invalid'

  const digits = code.replace(/\s/g, '')
  if (/^\d{6}$/.test(digits)) {
    const secret = decryptSecret(user.twoFASecret)
    const step = secret ? matchTotp(secret, digits) : null
    if (step !== null && (await claimStep(userId, step))) return 'ok'
  } else {
    const used = await prisma.twoFactorRecoveryCode.updateMany({
      where: { userId, codeHash: hashRecoveryCode(userId, code), usedAt: null },
      data: { usedAt: new Date() },
    })
    if (used.count === 1) {
      await logAudit({ userId, action: 'auth.2fa.recovery_used', entityType: 'User', entityId: userId, metadata: { context } })
      return 'ok'
    }
  }
  await recordFailure(userId, context)
  return (await twoFactorLocked(userId)) ? 'locked' : 'invalid'
}

export async function disableTwoFactor(userId: string): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { twoFASecret: null, twoFAEnabled: false } }),
    prisma.userTwoFactor.deleteMany({ where: { userId } }),
    prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
  ])
  await logAudit({ userId, action: 'auth.2fa.disabled', entityType: 'User', entityId: userId })
}

export async function regenerateRecoveryCodes(userId: string): Promise<string[]> {
  const codes = await issueRecoveryCodes(userId)
  await logAudit({ userId, action: 'auth.2fa.recovery_regenerated', entityType: 'User', entityId: userId })
  return codes
}
