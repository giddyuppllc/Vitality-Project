import { describe, expect, it } from 'vitest'
import bcrypt from 'bcryptjs'
import type { JWT } from 'next-auth/jwt'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createAccountSession, describeUserAgent, sessionIdFromJti } from '@/lib/account-sessions'
import { GET as sessGET, POST as sessPOST } from '@/app/api/account/security/sessions/route'
import { PATCH as settingsPATCH } from '@/app/api/account/settings/route'
import { POST as resetConfirmPOST } from '@/app/api/account/password-reset/confirm/route'
import { fakeEmail, makeUser, req } from '../helpers'

const jwt = authOptions.callbacks!.jwt! as (args: { token: JWT; user?: unknown; trigger?: string }) => Promise<JWT>
const PW = 'zz-correct-horse-sess'

type SessionState = { session: null | { user: Record<string, unknown> } }
/** Signed in on a specific session (sid), the way the session callback exposes it. */
function signInAs(u: { id: string; email: string }, sid: string | null) {
  ;((globalThis as Record<string, unknown>).__vipTestSession as SessionState).session = {
    user: { id: u.id, email: u.email, role: 'CUSTOMER', name: null, sid },
  }
}

async function userWithPassword(tag: string) {
  return prisma.user.create({ data: { email: fakeEmail(tag), name: `ZZ ${tag}`, passwordHash: await bcrypt.hash(PW, 4) } })
}

/** The token after sign-in, as the jwt callback builds it. */
async function signedInToken(userId: string, sid: string) {
  return jwt({ token: { sub: userId } as JWT, user: { id: userId, role: 'CUSTOMER', sid } })
}

describe('session tracking in the jwt callback', () => {
  it('a live session passes; a revoked one ends (throws → next-auth clears the cookie)', async () => {
    const u = await makeUser({ tag: 'sess-live' })
    const sid = await createAccountSession({ userId: u.id, userAgent: 'ZZ', ip: '10.0.0.1' })
    const token = await signedInToken(u.id, sid)
    expect(token.sid).toBe(sid)
    await expect(jwt({ token })).resolves.toMatchObject({ id: u.id })
    await prisma.accountSession.update({ where: { id: sid }, data: { revokedAt: new Date() } })
    // In-process cache is cleared by revoke helpers; this test edits the row directly, so wait it out.
    const { forgetCachedSession } = await import('@/lib/account-sessions')
    forgetCachedSession(sid)
    await expect(jwt({ token })).rejects.toThrow('SESSION_REVOKED')
  })

  it('a token from elsewhere (no sid) is adopted once, keyed by its jti', async () => {
    const u = await makeUser({ tag: 'sess-adopt' })
    const token = { sub: u.id, id: u.id, role: 'CUSTOMER', jti: `zz-jti-${Date.now()}`, iat: Math.floor(Date.now() / 1000), roleCheckedAt: Date.now() } as JWT
    const a = await jwt({ token: { ...token } })
    const b = await jwt({ token: { ...token } })
    expect(a.sid).toBe(sessionIdFromJti(token.jti as string))
    expect(b.sid).toBe(a.sid)
    expect(await prisma.accountSession.count({ where: { userId: u.id } })).toBe(1)
  })

  it('"sign out everywhere" also kills older tokens that were never adopted', async () => {
    const u = await makeUser({ tag: 'sess-old' })
    const sid = await createAccountSession({ userId: u.id })
    signInAs(u, sid)
    const issued = Math.floor(Date.now() / 1000) - 60
    await new Promise((r) => setTimeout(r, 5))
    expect((await sessPOST(req('/api/account/security/sessions', { body: { action: 'others' } }))).status).toBe(200)
    const old = { sub: u.id, id: u.id, role: 'CUSTOMER', jti: `zz-old-${Date.now()}`, iat: issued, roleCheckedAt: Date.now() } as JWT
    await expect(jwt({ token: old })).rejects.toThrow('SESSION_REVOKED')
  })
})

describe('sessions API', () => {
  it('lists only my sessions with the current one marked; revoke one; sign out others', async () => {
    const u = await makeUser({ tag: 'sess-api' })
    const other = await makeUser({ tag: 'sess-api-other' })
    const mine = await createAccountSession({ userId: u.id, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0 Safari/537.36' })
    const phone = await createAccountSession({ userId: u.id, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1' })
    const laptop = await createAccountSession({ userId: u.id })
    const theirs = await createAccountSession({ userId: other.id })

    signInAs(u, mine)
    const list = await (await sessGET()).json()
    expect(list.sessions.map((s: { id: string }) => s.id).sort()).toEqual([mine, phone, laptop].sort())
    expect(list.sessions.find((s: { id: string }) => s.id === mine)).toMatchObject({ current: true, device: 'Chrome on macOS' })

    // Can't revoke someone else's session or the current one from here.
    expect((await sessPOST(req('/x', { body: { action: 'revoke', id: theirs } }))).status).toBe(404)
    expect((await sessPOST(req('/x', { body: { action: 'revoke', id: mine } }))).status).toBe(400)
    expect((await sessPOST(req('/x', { body: { action: 'revoke', id: phone } }))).status).toBe(200)

    const others = await (await sessPOST(req('/x', { body: { action: 'others' } }))).json()
    expect(others.count).toBe(1)
    const live = await prisma.accountSession.findMany({ where: { userId: u.id, revokedAt: null } })
    expect(live.map((s) => s.id)).toEqual([mine])
    expect((await prisma.accountSession.findUniqueOrThrow({ where: { id: theirs } })).revokedAt).toBeNull()
  })

  it('anonymous → 401', async () => {
    ;((globalThis as Record<string, unknown>).__vipTestSession as SessionState).session = null
    expect((await sessGET()).status).toBe(401)
    expect((await sessPOST(req('/x', { body: { action: 'others' } }))).status).toBe(401)
  })

  it('device summary', () => {
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/121.0')).toBe('Firefox on Windows')
    expect(describeUserAgent(null)).toBe('Unknown device')
  })
})

describe('password changes sign other devices out', () => {
  it('change in settings keeps this session, revokes the rest', async () => {
    const u = await userWithPassword('sess-pwchange')
    const here = await createAccountSession({ userId: u.id })
    const there = await createAccountSession({ userId: u.id })
    signInAs(u, here)
    const r = await settingsPATCH(req('/api/account/settings', { method: 'PATCH', body: { currentPassword: PW, newPassword: 'zz-new-password-1' } }))
    expect(r.status).toBe(200)
    expect((await prisma.accountSession.findUniqueOrThrow({ where: { id: here } })).revokedAt).toBeNull()
    expect((await prisma.accountSession.findUniqueOrThrow({ where: { id: there } })).revokedAt).not.toBeNull()
  })

  it('reset link revokes every session', async () => {
    const u = await userWithPassword('sess-reset')
    const s1 = await createAccountSession({ userId: u.id })
    const token = `zz-reset-${Date.now()}-abcdefghijklmnop`
    await prisma.user.update({ where: { id: u.id }, data: { resetToken: token, resetTokenExpiry: new Date(Date.now() + 3600_000) } })
    const r = await resetConfirmPOST(req('/api/account/password-reset/confirm', { body: { token, password: 'zz-new-password-2' } }))
    expect(r.status).toBe(200)
    expect((await prisma.accountSession.findUniqueOrThrow({ where: { id: s1 } })).revokedAt).not.toBeNull()
  })
})
