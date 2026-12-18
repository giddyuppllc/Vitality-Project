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
 * that raced a write is never kept. Entries also expire after `ttlMs` (a hard
 * expiry, never served stale) as a backstop for writes made outside the app
 * (SQL by hand, scripts on the box).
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

type Entry = { value: unknown; expiresAt: number; tags: string[]; gens: number[] }
type Inflight = { promise: Promise<unknown>; tags: string[]; gens: number[] }

interface CacheState {
  entries: Map<string, Entry>
  inflight: Map<string, Inflight>
  gens: Map<string, number>
  enabled: boolean | null
  stats: { hits: number; misses: number; discarded: number }
}

const MAX_ENTRIES = 1000

const g = globalThis as unknown as { __vpDataCache?: CacheState }
const state: CacheState = (g.__vpDataCache ??= {
  entries: new Map(),
  inflight: new Map(),
  gens: new Map(),
  enabled: null,
  stats: { hits: 0, misses: 0, discarded: 0 },
})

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

/**
 * Read `key` from the cache, or run `load` and keep its result for `ttlMs`
 * under `tags`. Concurrent misses for the same key share one load.
 */
export async function cached<T>(
  key: string,
  tags: string[],
  ttlMs: number,
  load: () => Promise<T>,
  opts: { shared?: boolean } = {},
): Promise<T> {
  // `shared`: internal read-only data (e.g. the catalogue snapshot other
  // entries are derived from) is deep-frozen and handed out as is, instead of
  // cloned on every read. A mutation attempt throws.
  const out = opts.shared ? (v: T) => v : clone
  if (!enabled()) return load()

  const hit = state.entries.get(key)
  if (hit) {
    if (hit.expiresAt > Date.now() && sameGens(hit.tags, hit.gens)) {
      state.stats.hits++
      return out(hit.value as T)
    }
    state.entries.delete(key)
  }
  state.stats.misses++

  const running = state.inflight.get(key)
  if (running && sameGens(running.tags, running.gens)) return out((await running.promise) as T)

  const gens = tags.map(genOf)
  const promise = opts.shared ? load().then(deepFreeze) : load()
  const mine: Inflight = { promise, tags, gens }
  state.inflight.set(key, mine)
  try {
    const value = await promise
    if (sameGens(tags, gens)) {
      if (state.entries.size >= MAX_ENTRIES) {
        const oldest = state.entries.keys().next().value
        if (oldest !== undefined) state.entries.delete(oldest)
      }
      state.entries.set(key, { value, expiresAt: Date.now() + ttlMs, tags, gens })
    } else {
      // A write landed while this read ran: hand the result to this caller
      // (its request began before the write) but never keep it.
      state.stats.discarded++
    }
    return out(value)
  } finally {
    if (state.inflight.get(key) === mine) state.inflight.delete(key)
  }
}

/** Invalidate every entry carrying any of `tags`, and any read still in flight. */
export function invalidateTags(...tags: string[]): void {
  for (const t of tags) state.gens.set(t, genOf(t) + 1)
  for (const [key, e] of state.entries) {
    if (e.tags.some((t) => tags.includes(t))) state.entries.delete(key)
  }
}

/** Tests only. */
export function setDataCacheEnabled(on: boolean | null): void {
  state.enabled = on
}

/** Tests / diagnostics only. */
export function dataCacheStats() {
  return { ...state.stats, size: state.entries.size }
}

/** Tests only: drop every entry. */
export function clearDataCache(): void {
  state.entries.clear()
  state.inflight.clear()
}
