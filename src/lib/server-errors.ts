import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'

/**
 * Server error log the owner can read at /admin/system — no external service.
 *
 * recordServerError() is called by:
 *   - src/instrumentation.ts onRequestError (every uncaught error while
 *     rendering a page or running a route handler / server action)
 *   - lib/cron-tracker.ts (a scheduled job that throws)
 *   - background work that would otherwise only reach the container log
 *
 * One row per distinct error (server_errors.fingerprint = source + message
 * with numbers/ids masked + top stack frame). A repeat bumps `count` and
 * `lastSeenAt`. Writes for the same error are throttled to one per
 * WRITE_EVERY_MS per process; repeats in between are added to the next write.
 * Only the path is kept, never the query string. Never throws, and never
 * records its own failures (no loops).
 */

export type ServerErrorSource = 'request' | 'cron' | 'background'

export interface ServerErrorInput {
  source: ServerErrorSource
  error: unknown
  path?: string | null
  method?: string | null
  digest?: string | null
}

const WRITE_EVERY_MS = 10_000
const PRUNE_AFTER_DAYS = 90
const MAX_MESSAGE = 1000
const MAX_STACK = 4000

interface Pending {
  lastWrite: number
  unwritten: number
}

const g = globalThis as unknown as { __vpServerErrors?: Map<string, Pending>; __vpServerErrorsPrunedAt?: number }
const throttle: Map<string, Pending> = (g.__vpServerErrors ??= new Map())

function messageOf(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  return typeof error === 'string' ? error : JSON.stringify(error) ?? String(error)
}

/** Masks the parts of a message that vary per occurrence (ids, numbers, emails). */
export function normaliseMessage(message: string): string {
  return message
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\bc[a-z0-9]{20,30}\b/g, '<id>')
    .replace(/\d+/g, '#')
    .slice(0, 300)
}

/** The first stack frame, without line/column numbers (they change between builds). */
function topFrame(stack: string | undefined): string {
  const line = stack?.split('\n').find((l) => l.trim().startsWith('at ')) ?? ''
  return line.trim().replace(/:\d+:\d+\)?$/, '')
}

export function errorFingerprint(source: string, error: unknown): string {
  const stack = error instanceof Error ? error.stack : undefined
  return createHash('sha1').update(`${source}\n${normaliseMessage(messageOf(error))}\n${topFrame(stack)}`).digest('hex')
}

/** Path only: never the query string or fragment. */
export function cleanPath(path: string | null | undefined): string | null {
  if (!path) return null
  return path.split(/[?#]/)[0].slice(0, 500) || null
}

export async function recordServerError(input: ServerErrorInput): Promise<void> {
  try {
    if (process.env.NEXT_PHASE === 'phase-production-build') return
    const fingerprint = errorFingerprint(input.source, input.error)
    const now = Date.now()
    const t = throttle.get(fingerprint)
    if (t && now - t.lastWrite < WRITE_EVERY_MS) {
      t.unwritten++
      return
    }
    const times = 1 + (t?.unwritten ?? 0)
    throttle.set(fingerprint, { lastWrite: now, unwritten: 0 })
    if (throttle.size > 5000) throttle.clear()

    const message = messageOf(input.error).slice(0, MAX_MESSAGE)
    const stack = input.error instanceof Error && input.error.stack ? input.error.stack.slice(0, MAX_STACK) : null
    const fields = {
      source: input.source,
      message,
      stack,
      path: cleanPath(input.path),
      method: input.method?.slice(0, 10) ?? null,
      digest: input.digest?.slice(0, 100) ?? null,
    }
    const at = new Date(now)
    await prisma.serverError.upsert({
      where: { fingerprint },
      create: { fingerprint, ...fields, count: times, firstSeenAt: at, lastSeenAt: at },
      update: { ...fields, count: { increment: times }, lastSeenAt: at },
    })
    await pruneOccasionally(now)
  } catch (err) {
    // Database down or table missing: the container log still has it.
    console.error('[server-errors] could not record an error:', err instanceof Error ? err.message : err)
  }
}

async function pruneOccasionally(now: number): Promise<void> {
  if (g.__vpServerErrorsPrunedAt && now - g.__vpServerErrorsPrunedAt < 24 * 60 * 60_000) return
  g.__vpServerErrorsPrunedAt = now
  await prisma.serverError.deleteMany({ where: { lastSeenAt: { lt: new Date(now - PRUNE_AFTER_DAYS * 24 * 60 * 60_000) } } })
}

/** Tests only. */
export function resetServerErrorThrottle(): void {
  throttle.clear()
  g.__vpServerErrorsPrunedAt = undefined
}
