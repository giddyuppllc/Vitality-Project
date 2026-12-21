import { createHash, randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'

/**
 * Signed-in devices for the "Sessions" list and "sign out everywhere".
 *
 * Sessions are next-auth JWTs, which cannot be listed or revoked by
 * themselves, so each one carries `sid` — the id of an AccountSession row:
 *
 *  - store sign-in (credentials provider) creates the row at login;
 *  - tokens minted elsewhere (clubhouse sign-in, the .global ↔ .vip hand-offs)
 *    and tokens issued before this existed have no sid: the jwt callback
 *    adopts them on first sight, with an id derived from the token's jti so
 *    every request on the same cookie maps to the same row.
 *
 * The jwt callback asks `sessionAlive(sid)` on every request; a revoked row
 * ends the session there. Results are cached in-process for CACHE_MS, and
 * revoking clears this process's cache at once. lastSeenAt is written at most
 * every LAST_SEEN_EVERY_MS.
 */

export const CACHE_MS = 15_000
export const LAST_SEEN_EVERY_MS = 5 * 60_000

export function newSessionId(): string {
  return `s_${randomBytes(18).toString('base64url')}`
}

/** Stable id for a token that has no sid yet (same cookie → same row). */
export function sessionIdFromJti(jti: string): string {
  return `j_${createHash('sha256').update(jti).digest('base64url').slice(0, 24)}`
}

/** "Chrome on macOS" style summary of a user agent. */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return 'Unknown device'
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null
  const os = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X|Macintosh/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : null
  if (browser && os) return `${browser} on ${os}`
  return browser ?? os ?? 'Unknown device'
}

export function clientIpFrom(h: { get(name: string): string | null } | null | undefined): string | null {
  if (!h) return null
  const fwd = h.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim().slice(0, 64) || null
  return h.get('x-real-ip')?.slice(0, 64) ?? null
}

export async function createAccountSession(args: {
  userId: string
  userAgent?: string | null
  ip?: string | null
  id?: string
}): Promise<string> {
  const id = args.id ?? newSessionId()
  await prisma.accountSession.upsert({
    where: { id },
    update: {},
    create: { id, userId: args.userId, userAgent: args.userAgent?.slice(0, 400) ?? null, ip: args.ip ?? null },
  })
  return id
}

type CacheEntry = { alive: boolean; userId: string | null; at: number }
const g = globalThis as unknown as { __vpSessionCache?: Map<string, CacheEntry> }
const cache = (g.__vpSessionCache ??= new Map())

/**
 * Is this session still valid for this user? Unknown ids are dead (a row is
 * always created before a sid is put in a token). Touches lastSeenAt.
 */
export async function sessionAlive(sid: string, userId: string): Promise<boolean> {
  const now = Date.now()
  const hit = cache.get(sid)
  if (hit && now - hit.at < CACHE_MS) return hit.alive && hit.userId === userId
  const row = await prisma.accountSession.findUnique({
    where: { id: sid },
    select: { userId: true, revokedAt: true, lastSeenAt: true },
  })
  const alive = !!row && !row.revokedAt && row.userId === userId
  cache.set(sid, { alive, userId: row?.userId ?? null, at: now })
  if (cache.size > 5000) for (const [k, v] of cache) if (now - v.at > CACHE_MS) cache.delete(k)
  if (alive && row && now - row.lastSeenAt.getTime() > LAST_SEEN_EVERY_MS) {
    await prisma.accountSession
      .updateMany({ where: { id: sid, revokedAt: null }, data: { lastSeenAt: new Date(now) } })
      .catch(() => undefined)
  }
  return alive
}

export function forgetCachedSession(sid: string) {
  cache.delete(sid)
}

export async function listAccountSessions(userId: string) {
  return prisma.accountSession.findMany({
    where: { userId, revokedAt: null },
    orderBy: { lastSeenAt: 'desc' },
    take: 50,
  })
}

/** Revoke one of the user's own sessions. False when it is not theirs / already gone. */
export async function revokeAccountSession(userId: string, sid: string, reason = 'user'): Promise<boolean> {
  const r = await prisma.accountSession.updateMany({
    where: { id: sid, userId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  })
  forgetCachedSession(sid)
  return r.count === 1
}

export const REVOKE_ALL_ACTION = 'account.sessions.revoked_others'

/**
 * A token with no sid (issued before sessions were tracked, or minted by the
 * clubhouse sign-in / hand-offs). Adopt it as a session row — unless the user
 * signed out everywhere after it was issued, in which case it is dead.
 * Returns the sid, or null when the token must not live.
 */
export async function adoptToken(args: {
  userId: string
  jti: string
  iatSec?: number | null
  userAgent?: string | null
  ip?: string | null
}): Promise<string | null> {
  const sid = sessionIdFromJti(args.jti)
  const existing = await prisma.accountSession.findUnique({ where: { id: sid }, select: { id: true } })
  if (existing) return (await sessionAlive(sid, args.userId)) ? sid : null
  const issuedAt = args.iatSec ? new Date(args.iatSec * 1000) : new Date(0)
  const killedAfter = await prisma.auditLog.findFirst({
    where: { userId: args.userId, action: REVOKE_ALL_ACTION, createdAt: { gte: issuedAt } },
    select: { id: true },
  })
  if (killedAfter) return null
  await createAccountSession({ id: sid, userId: args.userId, userAgent: args.userAgent, ip: args.ip })
  return sid
}

/**
 * Revoke every session of the user except `keepSid` (null = all). Also kills
 * not-yet-adopted older tokens (see adoptToken). Returns how many rows.
 */
export async function revokeOtherSessions(userId: string, keepSid: string | null, reason: string): Promise<number> {
  await prisma.auditLog.create({
    data: { userId, action: REVOKE_ALL_ACTION, entityType: 'User', entityId: userId, metadata: JSON.stringify({ reason, kept: keepSid }) },
  })
  const rows = await prisma.accountSession.findMany({
    where: { userId, revokedAt: null, ...(keepSid ? { id: { not: keepSid } } : {}) },
    select: { id: true },
  })
  if (!rows.length) return 0
  const r = await prisma.accountSession.updateMany({
    where: { id: { in: rows.map((x) => x.id) }, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  })
  rows.forEach((x) => forgetCachedSession(x.id))
  return r.count
}
