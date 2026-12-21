import { describe, expect, it } from 'vitest'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { authOptions, verifyLogin } from '@/lib/auth'
import { hotp, matchTotp, totpCode, base32Encode, timeStep, otpauthUrl } from '@/lib/totp'
import { decryptSecret, encryptSecret, hashRecoveryCode, MAX_FAILURES } from '@/lib/two-factor'
import { GET as tfGET, POST as tfPOST } from '@/app/api/account/security/two-factor/route'
import { POST as vipLoginPOST } from '@/app/api/vip/auth/login/route'
import { fakeEmail, req, setSession } from '../helpers'

const PW = 'zz-correct-horse-2fa'

async function userWithPassword(tag: string, role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') {
  return prisma.user.create({ data: { email: fakeEmail(tag), name: `ZZ ${tag}`, role, passwordHash: await bcrypt.hash(PW, 4) } })
}

const post = (body: unknown) => tfPOST(req('/api/account/security/two-factor', { body }))

/** Sets up two-step for a user through the real API; returns the secret + recovery codes. */
async function enable(u: { id: string; email: string }) {
  setSession(u)
  const begin = await post({ action: 'begin', password: PW })
  expect(begin.status).toBe(200)
  const { secret, otpauthUrl: url } = await begin.json()
  expect(url).toContain(`secret=${secret}`)
  const confirm = await post({ action: 'confirm', code: totpCode(secret) })
  const data = await confirm.json()
  expect(confirm.status, JSON.stringify(data)).toBe(200)
  return { secret: secret as string, recoveryCodes: data.recoveryCodes as string[] }
}

/** A code from a different (later) step so replay protection doesn't refuse it. */
const nextCode = (secret: string, steps = 1) => hotp(secret, timeStep() + steps)

describe('TOTP (RFC 6238)', () => {
  // RFC 6238 Appendix B, SHA-1 seed "12345678901234567890"; last 6 digits.
  const seed = base32Encode(Buffer.from('12345678901234567890'))
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('T=%i → %s', (t, code) => {
    expect(totpCode(seed, t * 1000)).toBe(code)
  })

  it('accepts ±1 step of drift and nothing wider; rejects junk', () => {
    const now = 1_800_000_000_000
    const step = timeStep(now)
    expect(matchTotp(seed, hotp(seed, step - 1), now)).toBe(step - 1)
    expect(matchTotp(seed, hotp(seed, step + 1), now)).toBe(step + 1)
    expect(matchTotp(seed, hotp(seed, step + 2), now)).toBeNull()
    expect(matchTotp(seed, 'abcdef', now)).toBeNull()
    expect(matchTotp(seed, '12345', now)).toBeNull()
  })

  it('otpauth link carries issuer + account', () => {
    expect(otpauthUrl({ secret: 'ABC', account: 'a@b.c', issuer: 'The Vitality Project' })).toMatch(/^otpauth:\/\/totp\/The%20Vitality%20Project%3Aa%40b\.c\?secret=ABC/)
  })

  it('secrets are encrypted at rest and tamper-evident', () => {
    const enc = encryptSecret('JBSWY3DPEHPK3PXP')
    expect(enc).not.toContain('JBSWY3DPEHPK3PXP')
    expect(decryptSecret(enc)).toBe('JBSWY3DPEHPK3PXP')
    expect(decryptSecret(enc.slice(0, -2) + 'AA')).toBeNull()
  })
})

describe('two-step setup (account settings)', () => {
  it('needs sign-in and the current password; the secret is never returned again', async () => {
    setSession(null)
    expect((await post({ action: 'begin', password: PW })).status).toBe(401)
    const u = await userWithPassword('tf-setup')
    setSession(u)
    expect((await post({ action: 'begin', password: 'wrong' })).status).toBe(403)
    const { secret, recoveryCodes } = await enable(u)
    expect(recoveryCodes).toHaveLength(10)

    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(row.twoFAEnabled).toBe(true)
    expect(row.twoFASecret).not.toContain(secret)
    const stored = await prisma.twoFactorRecoveryCode.findMany({ where: { userId: u.id } })
    expect(stored).toHaveLength(10)
    expect(stored.map((s) => s.codeHash)).toContain(hashRecoveryCode(u.id, recoveryCodes[0]))
    expect(JSON.stringify(stored)).not.toContain(recoveryCodes[0])

    const status = await (await tfGET()).json()
    expect(status).toMatchObject({ enabled: true, recoveryCodesRemaining: 10 })
    expect(JSON.stringify(status)).not.toContain(secret)
    // Can't start again while on.
    expect((await post({ action: 'begin', password: PW })).status).toBe(409)
  })

  it('a wrong confirm code does not turn it on', async () => {
    const u = await userWithPassword('tf-badconfirm')
    setSession(u)
    await post({ action: 'begin', password: PW })
    const r = await post({ action: 'confirm', code: '000000' })
    expect(r.status).toBe(400)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).twoFAEnabled).toBe(false)
  })

  it('turning off needs password AND a code', async () => {
    const u = await userWithPassword('tf-off')
    const { secret } = await enable(u)
    expect((await post({ action: 'disable', password: PW, code: '000000' })).status).toBe(403)
    expect((await post({ action: 'disable', password: 'nope', code: nextCode(secret) })).status).toBe(403)
    expect((await post({ action: 'disable', password: PW, code: nextCode(secret) })).status).toBe(200)
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(row.twoFAEnabled).toBe(false)
    expect(row.twoFASecret).toBeNull()
    expect(await prisma.twoFactorRecoveryCode.count({ where: { userId: u.id } })).toBe(0)
  })
})

describe('sign-in with two-step on', () => {
  it('password alone is not enough; a right code signs in; the same code cannot be replayed', async () => {
    const u = await userWithPassword('tf-login')
    const { secret } = await enable(u)
    expect(await verifyLogin({ email: u.email, password: PW })).toEqual({ ok: false, reason: 'TWO_FACTOR_REQUIRED' })
    // The code is never looked at without the right password.
    expect(await verifyLogin({ email: u.email, password: 'wrong', code: nextCode(secret) })).toEqual({ ok: false, reason: 'invalid' })
    const code = nextCode(secret)
    const ok = await verifyLogin({ email: u.email, password: PW, code })
    expect(ok.ok).toBe(true)
    expect(await verifyLogin({ email: u.email, password: PW, code })).toEqual({ ok: false, reason: 'TWO_FACTOR_INVALID' })
  })

  it('a recovery code works exactly once', async () => {
    const u = await userWithPassword('tf-recovery')
    const { recoveryCodes } = await enable(u)
    expect((await verifyLogin({ email: u.email, password: PW, code: recoveryCodes[3].toUpperCase() })).ok).toBe(true)
    expect(await verifyLogin({ email: u.email, password: PW, code: recoveryCodes[3] })).toEqual({ ok: false, reason: 'TWO_FACTOR_INVALID' })
  })

  it(`locks after ${MAX_FAILURES} wrong codes — even a right code is refused`, async () => {
    const u = await userWithPassword('tf-lock')
    const { secret } = await enable(u)
    for (let i = 0; i < MAX_FAILURES; i++) await verifyLogin({ email: u.email, password: PW, code: '000000' })
    expect(await verifyLogin({ email: u.email, password: PW, code: nextCode(secret) })).toEqual({ ok: false, reason: 'TWO_FACTOR_LOCKED' })
  })

  it('next-auth credentials provider throws the reason so the login form can ask for the code', async () => {
    const u = await userWithPassword('tf-nextauth')
    const { secret } = await enable(u)
    const provider = authOptions.providers[0] as unknown as { options: { authorize: (c: unknown, r: unknown) => Promise<unknown> } }
    await expect(provider.options.authorize({ email: u.email, password: PW }, { headers: {} })).rejects.toThrow('TWO_FACTOR_REQUIRED')
    const user = (await provider.options.authorize({ email: u.email, password: PW, code: nextCode(secret) }, { headers: { 'user-agent': 'ZZ Test Chrome/1 Mac OS X' } })) as { id: string; sid: string }
    expect(user.id).toBe(u.id)
    expect(await prisma.accountSession.findUnique({ where: { id: user.sid } })).toMatchObject({ userId: u.id })
  })

  it('clubhouse sign-in asks for the code too', async () => {
    const u = await userWithPassword('tf-vip')
    const { secret } = await enable(u)
    const first = await vipLoginPOST(req('/api/vip/auth/login', { body: { identifier: u.email, password: PW } }))
    expect(first.status).toBe(401)
    expect((await first.json()).twoFactorRequired).toBe(true)
    expect(first.headers.get('set-cookie')).toBeNull()
    const ok = await vipLoginPOST(req('/api/vip/auth/login', { body: { identifier: u.email, password: PW, code: nextCode(secret) } }))
    expect(ok.status).toBe(200)
  })
})
