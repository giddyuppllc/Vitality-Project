/**
 * Shared, in-process cache for PUBLIC data (the store catalogue), invalidated
 * by tag.
 *
 * WHY NOT unstable_cache / 'use cache'
 * Every page in this app renders per request (the root layout reads headers()
 * to tell .global from .vip), so what costs time is the database round trips,
 * not rendering — a product page made ~40 of them, one after another, to a
 * remote Postgres. This cache removes those. It is written for the guarantee
 * the store needs — a price, stock level or CoA that an admin just changed is
 * never served from cache afterwards — which unstable_cache does not give:
 *   - its revalidateTag(tag, 'max') is stale-while-revalidate (the next
 *     visitor still sees the old price), and even with { expire: 0 } a render
 *     that read the database just BEFORE a write can store its result just
 *     AFTER the invalidation, and that stale entry then lives until its TTL;
 *   - entries round-trip through JSON (Dates come back as strings);
 *   - it throws outside a Next request (scripts, tests).
 * Here every tag has a generation number. A fill remembers the generations it
 * started under and is stored only if none changed while it ran, so a read
 * that raced a write is never kept. Entries also age out after `ttlMs` as a
 * backstop for writes made outside the app (SQL by hand, scripts on the box):
 * by default a hard expiry; with `staleMs` the aged value is served while one
 * background load refreshes it (stale-while-revalidate), so on a quiet store
 * the visitor who arrives after the TTL no longer waits on the database.
 * Invalidation by tag is never stale-served, whatever `staleMs` says, and
 * registered warmers (registerWarmer) reload invalidated data in the
 * background right after an admin save and at server start.
 *
 * RULES
 *   - Only data that is the same for every visitor goes in here. Nothing
 *     keyed by or derived from a user, a session or a cookie — ever.
 *   - Callers get a structured clone, so nothing can mutate a shared entry.
 *   - State lives on globalThis: Next bundles each route separately, and the
 *     admin route that invalidates must reach the same cache the pages read.
 *     Production runs one Node process (docker-compose `app`), so this is the
 *     whole cache. With several instances, invalidation would be per instance
 *     and other instances would catch up only at `ttlMs`.
 *   - Disabled under NODE_ENV=test (vitest writes to the DB directly), unless a
 *     test turns it on with setDataCacheEnabled(true).
 */

type Entry = {
  value: unknown
  /** Fresh until here. */
  expiresAt: number
  /** May still be served (while one background refresh runs) until here. */
  staleUntil: number
  tags: string[]
  gens: number[]
  /** A background refresh failed at this time: wait before trying again. */
  refreshFailedAt?: number
}
type Inflight = { promise: Promise<unknown>; tags: string[]; gens: number[] }

interface CacheState {
  entries: Map<string, Entry>
  inflight: Map<string, Inflight>
  gens: Map<string, number>
  enabled: boolean | null
  stats: { hits: number; stale: number; misses: number; discarded: number; refreshErrors: number }
  warmers: Map<string, Map<string, () => Promise<unknown>>>
  warmTimer: ReturnType<typeof setTimeout> | null
  pendingWarm: Set<string>
}

const MAX_ENTRIES = 1000
/** After a failed background refresh, keep serving the stale value this long before retrying. */
const REFRESH_RETRY_MS = 15_000

const g = globalThis as unknown as { __vpDataCache?: CacheState }
const state: CacheState = (g.__vpDataCache ??= {
  entries: new Map(),
  inflight: new Map(),
  gens: new Map(),
  enabled: null,
  stats: { hits: 0, stale: 0, misses: 0, discarded: 0, refreshErrors: 0 },
  warmers: new Map(),
  warmTimer: null,
  pendingWarm: new Set(),
})
// Older shapes of this object (hot reload in dev) lack the newer fields.
state.warmers ??= new Map()
state.pendingWarm ??= new Set()
state.stats.stale ??= 0
state.stats.refreshErrors ??= 0

function enabled(): boolean {
  if (state.enabled !== null) return state.enabled
  return process.env.NODE_ENV !== 'test' && process.env.DATA_CACHE_DISABLED !== '1'
}

const genOf = (tag: string) => state.gens.get(tag) ?? 0
const sameGens = (tags: string[], gens: number[]) => tags.every((t, i) => genOf(t) === gens[i])

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const x of Object.values(v as object)) deepFreeze(x)
  }
  return v
}

function clone<T>(v: T): T {
  return v === undefined || v === null ? v : structuredClone(v)
}

export interface CachedOptions {
  /**
   * Internal read-only data (e.g. the catalogue snapshot other entries are
   * derived from) is deep-frozen and handed out as is, instead of cloned on
   * every read. A mutation attempt throws.
   */
  shared?: boolean
  /**
   * Stale-while-revalidate window, in ms after `ttlMs` runs out. Within it the
   * last value is still served at once and ONE background load refreshes the
   * entry, so a visitor never waits on the database for data that only aged.
   * Invalidated entries (invalidateTags) are never served stale — a write
   * made through the app is visible on the very next read. 0 (the default) =
   * hard expiry, as before.
   */
  staleMs?: number
}

/** Run `load` for `key` (once, shared by concurrent callers) and store it if no write raced it. */
function fill<T>(key: string, tags: string[], ttlMs: number, staleMs: number, load: () => Promise<T>, shared: boolean): Inflight {
  const gens = tags.map(genOf)
  const promise = shared ? load().then(deepFreeze) : load()
  const mine: Inflight = { promise, tags, gens }
  state.inflight.set(key, mine)
  promise.then(
    (value) => {
      if (sameGens(tags, gens)) {
        if (!state.entries.has(key) && state.entries.size >= MAX_ENTRIES) {
          const oldest = state.entries.keys().next().value
          if (oldest !== undefined) state.entries.delete(oldest)
        }
        const now = Date.now()
        state.entries.set(key, { value, expiresAt: now + ttlMs, staleUntil: now + ttlMs + staleMs, tags, gens })
      } else {
        // A write landed while this read ran: hand the result to this caller
        // (its request began before the write) but never keep it.
        state.stats.discarded++
      }
    },
    () => undefined,
  ).finally(() => {
    if (state.inflight.get(key) === mine) state.inflight.delete(key)
  })
  return mine
}

/**
 * Read `key` from the cache, or run `load` and keep its result for `ttlMs`
 * under `tags`. Concurrent misses for the same key share one load.
 */
export async function cached<T>(
  key: string,
  tags: string[],
  ttlMs: number,
  load: () => Promise<T>,
  opts: CachedOptions = {},
): Promise<T> {
  const shared = !!opts.shared
  const staleMs = Math.max(0, opts.staleMs ?? 0)
  const out = shared ? (v: T) => v : clone
  if (!enabled()) return load()

  const now = Date.now()
  const hit = state.entries.get(key)
  if (hit) {
    if (sameGens(hit.tags, hit.gens)) {
      if (hit.expiresAt > now) {
        state.stats.hits++
        return out(hit.value as T)
      }
      if (hit.staleUntil > now) {
        // Aged, not invalidated: serve it now, refresh behind the response.
        state.stats.stale++
        const running = state.inflight.get(key)
        const mayRetry = !hit.refreshFailedAt || now - hit.refreshFailedAt > REFRESH_RETRY_MS
        if (!(running && sameGens(running.tags, running.gens)) && mayRetry) {
          fill(key, tags, ttlMs, staleMs, load, shared).promise.catch((err) => {
            state.stats.refreshErrors++
            hit.refreshFailedAt = Date.now()
            console.error(`[data-cache] background refresh of ${key} failed (serving the last value):`, err)
            void import('@/lib/server-errors')
              .then((m) => m.recordServerError({ source: 'background', error: err, path: `cache:${key}` }))
              .catch(() => undefined)
          })
        }
        return out(hit.value as T)
      }
    }
    state.entries.delete(key)
  }
  state.stats.misses++

  const running = state.inflight.get(key)
  if (running && sameGens(running.tags, running.gens)) return out((await running.promise) as T)
  return out((await fill(key, tags, ttlMs, staleMs, load, shared).promise) as T)
}

/**
 * Register a loader that re-fills public data for `tag` in the background
 * right after the tag is invalidated (and at server start — warmAll), so the
 * first visitor after an admin save does not pay for the reload either.
 * Warmers must be idempotent reads (they normally just call the cached getter).
 */
export function registerWarmer(tag: string, name: string, warm: () => Promise<unknown>): void {
  // By name: Next bundles a module once per route, so the same warmer is
  // registered several times — the last registration wins.
  let byName = state.warmers.get(tag)
  if (!byName) state.warmers.set(tag, (byName = new Map()))
  byName.set(name, warm)
}

function scheduleWarm(tags: string[]): void {
  if (!enabled() || typeof setTimeout !== 'function') return
  for (const t of tags) if (state.warmers.has(t)) state.pendingWarm.add(t)
  if (!state.pendingWarm.size || state.warmTimer) return
  // Debounced: a bulk edit invalidates many times in a row; reload once.
  state.warmTimer = setTimeout(() => {
    state.warmTimer = null
    const due = [...state.pendingWarm]
    state.pendingWarm.clear()
    void runWarmers(due)
  }, 250)
  ;(state.warmTimer as { unref?: () => void }).unref?.()
}

async function runWarmers(tags: string[]): Promise<void> {
  const fns = new Map<string, () => Promise<unknown>>()
  for (const t of tags) for (const [name, f] of state.warmers.get(t) ?? []) fns.set(name, f)
  await Promise.all(
    [...fns.values()].map((f) =>
      f().catch((err) => {
        console.error('[data-cache] warm-up failed:', err)
      }),
    ),
  )
}

/** Run every registered warmer now (server start). Never rejects. */
export async function warmAll(): Promise<void> {
  if (!enabled()) return
  await runWarmers([...state.warmers.keys()])
}

/** Invalidate every entry carrying any of `tags`, and any read still in flight. */
export function invalidateTags(...tags: string[]): void {
  for (const t of tags) state.gens.set(t, genOf(t) + 1)
  for (const [key, e] of state.entries) {
    if (e.tags.some((t) => tags.includes(t))) state.entries.delete(key)
  }
  scheduleWarm(tags)
}

/** Tests only. */
export function setDataCacheEnabled(on: boolean | null): void {
  state.enabled = on
}

/** Tests / diagnostics only. */
export function dataCacheStats() {
  return { ...state.stats, size: state.entries.size, inflight: state.inflight.size }
}

/** Tests only: drop every entry. */
export function clearDataCache(): void {
  state.entries.clear()
  state.inflight.clear()
  state.pendingWarm.clear()
  if (state.warmTimer) clearTimeout(state.warmTimer)
  state.warmTimer = null
}
