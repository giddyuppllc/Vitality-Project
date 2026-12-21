/**
 * Runs once when the server starts (Next.js instrumentation hook), and on
 * every uncaught server error.
 *
 * register():
 *   - warms the shared data cache (catalogue snapshot, settings, tier
 *     benefits, clubhouse landing) so the first visitors after a deploy do
 *     not wait on the database;
 *   - starts the overdue-job watchdog (lib/system-health);
 *   - purges Cloudflare's cached pages once up (they reference the previous
 *     build's script files).
 * onRequestError(): records the error for the owner (lib/server-errors →
 * /admin/system).
 *
 * Node runtime only; nothing runs during `next build` or under tests.
 */

const active = () =>
  process.env.NEXT_RUNTIME === 'nodejs' &&
  process.env.NEXT_PHASE !== 'phase-production-build' &&
  process.env.NODE_ENV !== 'test'

export async function register(): Promise<void> {
  if (!active()) return
  // Load the modules that register their cache warmers, then run them all.
  const [{ warmAll }] = await Promise.all([
    import('@/lib/data-cache'),
    import('@/lib/catalog'),
    import('@/lib/site-settings'),
    import('@/lib/tier-benefits'),
    import('@/lib/vip/landing-data'),
  ])
  void warmAll()
  // A new build has new /_next/static file names. Pages Cloudflare cached
  // from the previous build point at the old ones, so drop them once this
  // server is up (a few seconds, so the refetch lands on the new build).
  const purgeTimer = setTimeout(() => {
    void import('@/lib/cloudflare-purge')
      .then(({ purgeEdgeHtmlNow }) => purgeEdgeHtmlNow(['server start (new build)']))
      .catch(() => {})
  }, 5_000)
  purgeTimer.unref?.()
  if (process.env.CRON_WATCHDOG_DISABLED !== '1') {
    const { startCronWatchdog } = await import('@/lib/system-health')
    startCronWatchdog()
  }
}

export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
): Promise<void> {
  if (!active()) return
  // redirect() / notFound() and friends are control flow, not errors.
  const digest = (error as { digest?: unknown } | null)?.digest
  if (typeof digest === 'string' && /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/.test(digest)) return
  const { recordServerError } = await import('@/lib/server-errors')
  await recordServerError({
    source: 'request',
    error,
    path: request.path,
    method: request.method,
    digest: typeof digest === 'string' ? digest : `${context.routeType}:${context.routePath}`,
  })
}
