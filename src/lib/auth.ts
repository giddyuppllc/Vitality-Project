import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import { prisma } from './prisma'
import { logAudit } from './audit'
import bcrypt from 'bcryptjs'
import { verifySecondFactor } from './two-factor'
import { adoptToken, clientIpFrom, createAccountSession, sessionAlive } from './account-sessions'

const cookieDomain = process.env.NEXTAUTH_COOKIE_DOMAIN
const isSecure = (process.env.NEXTAUTH_URL || '').startsWith('https://')
const sessionCookieName = `${isSecure ? '__Secure-' : ''}next-auth.session-token`

/** Errors the credentials provider throws; the login forms read them. */
export const TWO_FACTOR_REQUIRED = 'TWO_FACTOR_REQUIRED'
export const TWO_FACTOR_INVALID = 'TWO_FACTOR_INVALID'
export const TWO_FACTOR_LOCKED = 'TWO_FACTOR_LOCKED'
const SESSION_REVOKED = 'SESSION_REVOKED'

export interface LoginUser {
  id: string
  email: string
  name: string | null
  role: string
}

export type LoginResult =
  | { ok: true; user: LoginUser }
  | { ok: false; reason: 'invalid' | typeof TWO_FACTOR_REQUIRED | typeof TWO_FACTOR_INVALID | typeof TWO_FACTOR_LOCKED }

/**
 * Email-or-username + password (+ two-step code when the account has it on),
 * shared by next-auth's credentials provider (vitalityproject.global) and the
 * clubhouse sign-in (/api/vip/auth/login on vitalityproject.vip) — one User
 * table, one rule.
 *
 * The second factor is only looked at after the password matched, in the same
 * request, so it cannot be reached (or skipped) without the password. Wrong
 * codes lock the account's code check for 15 minutes (lib/two-factor.ts).
 */
export async function verifyLogin(
  credentials: { email?: string; password?: string; code?: string } | undefined,
): Promise<LoginResult> {
  if (!credentials?.email || !credentials?.password) return { ok: false, reason: 'invalid' }

  const identifier = credentials.email.trim().toLowerCase()

  // Heuristic: anything containing '@' = email, otherwise username.
  // Avoids two round-trips on the common (email) path.
  const user = identifier.includes('@')
    ? await prisma.user.findUnique({ where: { email: identifier } })
    : await prisma.user.findUnique({ where: { username: identifier } })

  if (!user || !user.passwordHash) {
    await logAudit({
      userEmail: identifier,
      action: 'auth.login.failure',
      metadata: { reason: 'not_found_or_oauth_only' },
    })
    return { ok: false, reason: 'invalid' }
  }

  const valid = await bcrypt.compare(credentials.password, user.passwordHash)
  if (!valid) {
    await logAudit({
      userId: user.id,
      userEmail: user.email,
      action: 'auth.login.failure',
      metadata: { reason: 'bad_password' },
    })
    return { ok: false, reason: 'invalid' }
  }

  if (user.twoFAEnabled) {
    const code = credentials.code?.trim()
    if (!code) return { ok: false, reason: TWO_FACTOR_REQUIRED }
    const r = await verifySecondFactor(user.id, code, 'login')
    if (r === 'locked') return { ok: false, reason: TWO_FACTOR_LOCKED }
    if (r !== 'ok') return { ok: false, reason: TWO_FACTOR_INVALID }
  }

  await logAudit({
    userId: user.id,
    userEmail: user.email,
    action: 'auth.login.success',
    metadata: user.twoFAEnabled ? { twoFactor: true } : undefined,
  })

  return { ok: true, user: { id: user.id, email: user.email, name: user.name, role: user.role } }
}

/** Password-only check (null for any failure, including "two-step code needed"). */
export async function authorizeCredentials(
  credentials: Record<'email' | 'password', string> | undefined,
): Promise<LoginUser | null> {
  const r = await verifyLogin(credentials)
  return r.ok ? r.user : null
}

/** Request headers when running inside a request (null in scripts/tests). */
async function requestHeaders(): Promise<Headers | null> {
  try {
    const { headers } = await import('next/headers')
    return (await headers()) as unknown as Headers
  } catch {
    return null
  }
}

/** Exposed so the clubhouse can issue the SAME next-auth session cookie. */
export const SESSION_COOKIE_NAME = sessionCookieName
export const SESSION_COOKIE_SECURE = isSecure

/** How often a signed-in session re-reads the user's role from the DB. */
const ROLE_RECHECK_MS = 5 * 60 * 1000

export const authOptions: NextAuthOptions = {
  useSecureCookies: isSecure,
  session: { strategy: 'jwt' },
  pages: {
    signIn: '/auth/login',
    error: '/auth/error',
  },
  cookies: cookieDomain
    ? {
        sessionToken: {
          name: sessionCookieName,
          options: {
            httpOnly: true,
            sameSite: 'lax',
            path: '/',
            secure: isSecure,
            domain: cookieDomain,
          },
        },
      }
    : undefined,
  providers: [
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        // The form field is still named `email` for backward compat with
        // existing client code, but it accepts either an email OR a
        // username. The login page label was updated accordingly.
        email: { label: 'Email or username', type: 'text' },
        password: { label: 'Password', type: 'password' },
        // Two-step code (6 digits) or a recovery code; only when the account has it on.
        code: { label: 'Code', type: 'text' },
      },
      async authorize(credentials, req) {
        const r = await verifyLogin(credentials)
        if (!r.ok) {
          // next-auth hands the message back to signIn() as `error`.
          if (r.reason !== 'invalid') throw new Error(r.reason)
          return null
        }
        const h = req?.headers as Record<string, string | undefined> | undefined
        const get = (n: string) => (h ? (h[n] ?? null) : null)
        const sid = await createAccountSession({
          userId: r.user.id,
          userAgent: get('user-agent'),
          ip: clientIpFrom({ get }),
        })
        return { ...r.user, sid }
      },
    }),
  ],
  logger: {
    error(code, metadata) {
      // A revoked session ends with this on purpose — not an error worth logging.
      const msg = (metadata as { message?: string } | undefined)?.message
      if (code === 'JWT_SESSION_ERROR' && msg === SESSION_REVOKED) return
      console.error(`[next-auth][error][${code}]`, metadata)
    },
    warn(code) {
      console.warn(`[next-auth][warn][${code}]`)
    },
    debug() {},
  },
  callbacks: {
    async jwt({ token, user, trigger }) {
      // Initial sign-in — pull base claims off the user object
      if (user) {
        token.id = user.id
        token.role = (user as any).role
        token.roleCheckedAt = Date.now()
        token.sid = (user as any).sid ?? null
      }

      // Session tracking (lib/account-sessions.ts): a revoked session dies
      // here — throwing makes next-auth clear the cookie and return no session.
      if (!user && token.id) {
        const uid = token.id as string
        if (token.sid) {
          if (!(await sessionAlive(token.sid as string, uid))) throw new Error(SESSION_REVOKED)
        } else if (typeof token.jti === 'string') {
          const h = await requestHeaders()
          const sid = await adoptToken({
            userId: uid,
            jti: token.jti,
            iatSec: typeof token.iat === 'number' ? token.iat : null,
            userAgent: h?.get('user-agent') ?? null,
            ip: clientIpFrom(h),
          })
          if (!sid) throw new Error(SESSION_REVOKED)
          token.sid = sid
        }
      }

      if (user) {
        // claims set above
      } else if (
        token.id &&
        Date.now() - Number(token.roleCheckedAt ?? 0) > ROLE_RECHECK_MS
      ) {
        // The role used to be frozen into the JWT at sign-in for the life of
        // the session (30 days): an admin demoted to CUSTOMER — or a deleted
        // account — kept full /admin + /api/admin access until the cookie
        // expired. Re-read it from the DB every few minutes.
        try {
          const fresh = await prisma.user.findUnique({
            where: { id: token.id as string },
            select: { role: true },
          })
          token.role = fresh?.role ?? null
          token.roleCheckedAt = Date.now()
        } catch (err) {
          // DB blip: keep the previous role and retry on the next request.
          console.error('JWT role re-check failed:', err)
        }
      }

      // Enrich with org context. Done on initial sign-in AND whenever the
      // session is updated (so flipping owner roles in another tab refreshes
      // here on next request). Cached on the token between requests.
      if (user || trigger === 'update' || !('organizationId' in token)) {
        try {
          const userId = (token.id as string) || (user as any)?.id
          if (userId) {
            const orgMember = await prisma.orgMember.findFirst({
              where: { userId },
              // OrgMember enum order is OWNER, ADMIN, STAFF, COACH, DOCTOR —
              // ascending sort puts the highest privilege first
              orderBy: { role: 'asc' },
              select: {
                organizationId: true,
                role: true,
                organization: { select: { name: true, slug: true, status: true } },
              },
            })
            if (orgMember) {
              token.organizationId = orgMember.organizationId
              token.organizationName = orgMember.organization.name
              token.organizationSlug = orgMember.organization.slug
              token.organizationStatus = orgMember.organization.status
              token.orgMemberRole = orgMember.role
            } else {
              token.organizationId = null
              token.organizationName = null
              token.organizationSlug = null
              token.organizationStatus = null
              token.orgMemberRole = null
            }
          }
        } catch (err) {
          console.error('JWT org-context lookup failed:', err)
        }
      }

      return token
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string
        session.user.role = token.role as string
        session.user.sid = (token.sid as string | null | undefined) ?? null
        // Mirror org context to the session so client + server components
        // can read it without extra queries
        ;(session.user as any).organizationId = (token as any).organizationId ?? null
        ;(session.user as any).organizationName = (token as any).organizationName ?? null
        ;(session.user as any).organizationSlug = (token as any).organizationSlug ?? null
        ;(session.user as any).organizationStatus = (token as any).organizationStatus ?? null
        ;(session.user as any).orgMemberRole = (token as any).orgMemberRole ?? null
      }
      return session
    },
  },
}
