import Link from 'next/link'
import { Activity, AlertTriangle, CheckCircle, Clock, Database, Mail, Server, Zap } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatDate } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { checkDb, checkEmailProvider, checkRedis, loadCronStatuses, type Component, type CronState } from '@/lib/system-health'
import { dataCacheStats } from '@/lib/data-cache'
import { lastEdgePurge } from '@/lib/cloudflare-purge'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'System health' }

/**
 * /admin/system — is everything working? Live probes (database, Redis, email
 * provider), every scheduled job against its schedule, the shared cache and
 * edge purge, and the server error log (lib/server-errors). Admin only (the
 * admin layout + src/proxy.ts guard /admin).
 */

const STATE: Record<CronState, { label: string; variant: 'success' | 'warning' | 'danger' | 'default' | 'info' }> = {
  healthy: { label: 'Healthy', variant: 'success' },
  running: { label: 'Running', variant: 'info' },
  failed: { label: 'Last run failed', variant: 'danger' },
  overdue: { label: 'Overdue', variant: 'danger' },
  never: { label: 'Never run', variant: 'default' },
}

/** The database region from the connection host (no credentials). */
function dbRegion(): string | null {
  try {
    const host = new URL(process.env.DATABASE_URL ?? '').hostname
    return host.match(/\b([a-z]{2}-[a-z]+-\d)\b/)?.[1] ?? null
  } catch {
    return null
  }
}

function since(d: Date | null | undefined, now: number): string {
  if (!d) return '—'
  const m = Math.round((now - d.getTime()) / 60_000)
  if (m < 60) return `${m} min ago`
  if (m < 48 * 60) return `${Math.round(m / 6) / 10} h ago`
  return `${Math.round(m / 144) / 10} days ago`
}

function ComponentCard({ name, icon: Icon, c, extra }: { name: string; icon: typeof Database; c: Component; extra?: string }) {
  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-medium flex items-center gap-2">
          <Icon className="w-4 h-4 text-white/50" /> {name}
        </p>
        <Badge variant={c.status === 'ok' ? 'success' : c.status === 'down' ? 'danger' : 'default'}>
          {c.status === 'ok' ? 'OK' : c.status === 'down' ? 'Down' : 'Not configured'}
        </Badge>
      </div>
      <p className="text-2xl font-semibold">{c.latencyMs != null ? `${c.latencyMs} ms` : '—'}</p>
      {c.detail && <p className="text-xs text-white/40 mt-1 break-words">{c.detail}</p>}
      {extra && <p className="text-xs text-white/40 mt-1">{extra}</p>}
    </div>
  )
}

export default async function AdminSystemPage() {
  const now = Date.now()
  const [db, redis, email, jobs, errors, errorCount24h] = await Promise.all([
    checkDb(),
    checkRedis(),
    checkEmailProvider(),
    loadCronStatuses(new Date(now)).catch(() => null),
    prisma.serverError
      .findMany({ orderBy: { lastSeenAt: 'desc' }, take: 50 })
      .catch(() => null),
    prisma.serverError
      .aggregate({ _sum: { count: true }, where: { lastSeenAt: { gte: new Date(now - 24 * 60 * 60_000) } } })
      .then((r) => r._sum.count ?? 0)
      .catch(() => null),
  ])
  const cache = dataCacheStats()
  const purge = lastEdgePurge()
  const edgeConfigured = !!(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ZONE_ID)
  const region = dbRegion()
  const uptimeH = Math.round(process.uptime() / 360) / 10
  const memMb = Math.round(process.memoryUsage().rss / 1_048_576)
  const problems = (jobs ?? []).filter((j) => j.state === 'overdue' || j.state === 'failed').length

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Server className="w-5 h-5" /> System health
          </h1>
          <p className="text-white/40 mt-1">
            Live checks, scheduled jobs and server errors. Checked when this page loads.
          </p>
        </div>
        <Link href="/admin/system" className="text-sm text-brand-400 hover:text-brand-300">
          Check again
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
        <ComponentCard name="Database" icon={Database} c={db} extra={region ? `Region ${region}` : undefined} />
        <ComponentCard name="Redis" icon={Zap} c={redis} />
        <ComponentCard name="Email provider" icon={Mail} c={email} />
        <div className="glass rounded-2xl p-5">
          <p className="text-sm font-medium flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-white/50" /> App server
          </p>
          <p className="text-2xl font-semibold">{uptimeH} h up</p>
          <p className="text-xs text-white/40 mt-1">
            {memMb} MB memory · Node {process.versions.node}
          </p>
          <p className="text-xs text-white/40 mt-1">
            Cache: {cache.size} entries · {cache.hits} hits · {cache.stale} served while refreshing · {cache.misses} loads
            {cache.refreshErrors ? ` · ${cache.refreshErrors} refresh errors` : ''}
          </p>
          <p className="text-xs text-white/40 mt-1">
            Edge purge: {edgeConfigured ? (purge ? `${purge.ok ? 'OK' : 'FAILED'} ${since(new Date(purge.at), now)}` : 'configured, none yet') : 'not configured'}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold">Scheduled jobs</h2>
        {jobs && (
          <p className="text-sm text-white/40">
            {problems ? `${problems} need attention` : 'No problems'} · overdue = no success for twice the interval ·{' '}
            <Link href="/admin/cron-status" className="text-brand-400 hover:text-brand-300">
              run history
            </Link>
          </p>
        )}
      </div>
      <div className="glass rounded-2xl overflow-hidden mb-8">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/5 text-left">
              {['Job', 'Schedule', 'Last success', 'Last run', 'Status'].map((h) => (
                <th key={h} className="px-5 py-3 text-xs font-medium text-white/40 uppercase tracking-wider">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {!jobs ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-sm text-red-400">
                  Could not read the job history (database unreachable).
                </td>
              </tr>
            ) : (
              jobs.map((j) => (
                <tr key={j.name}>
                  <td className="px-5 py-3">
                    <p className="text-sm font-medium">{j.name}</p>
                    <p className="text-xs text-white/40 mt-0.5">
                      <code>{j.endpoint}</code>
                    </p>
                  </td>
                  <td className="px-5 py-3 text-sm text-white/60">{j.schedule}</td>
                  <td className="px-5 py-3 text-sm text-white/60">{since(j.lastSuccess?.finishedAt ?? j.lastSuccess?.startedAt, now)}</td>
                  <td className="px-5 py-3 text-xs text-white/50 max-w-xs">
                    {j.lastRun ? (
                      <span title={j.lastRun.result ?? ''}>
                        {j.lastRun.status} · {since(j.lastRun.startedAt, now)}
                        {j.lastRun.job !== j.name ? ' · dry run' : ''}
                        {j.lastRun.durationMs != null ? ` · ${j.lastRun.durationMs} ms` : ''}
                        {j.lastRun.status === 'FAILED' && j.lastRun.result ? <span className="block truncate text-red-400/80">{j.lastRun.result}</span> : null}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <Badge variant={STATE[j.state].variant}>
                      {j.state === 'healthy' ? <CheckCircle className="w-3 h-3 mr-1" /> : j.state === 'never' ? <Clock className="w-3 h-3 mr-1" /> : <AlertTriangle className="w-3 h-3 mr-1" />}
                      {STATE[j.state].label}
                    </Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold">Server errors</h2>
        {errorCount24h != null && <p className="text-sm text-white/40">{errorCount24h} in the last 24 h · same error grouped, kept 90 days</p>}
      </div>
      <div className="glass rounded-2xl overflow-hidden">
        {!errors ? (
          <p className="px-5 py-8 text-center text-sm text-red-400">Could not read the error log (database unreachable, or migration 017 not applied).</p>
        ) : errors.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-white/40">No server errors recorded.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {errors.map((e) => (
              <li key={e.id} className="px-5 py-3">
                <details>
                  <summary className="cursor-pointer list-none">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={e.source === 'request' ? 'danger' : 'warning'}>{e.source}</Badge>
                      <span className="text-xs text-white/50">
                        ×{e.count} · last {formatDate(e.lastSeenAt)} ({since(e.lastSeenAt, now)}) · first {formatDate(e.firstSeenAt)}
                      </span>
                      {e.path && (
                        <code className="text-xs text-white/60">
                          {e.method ? `${e.method} ` : ''}
                          {e.path}
                        </code>
                      )}
                    </div>
                    <p className="text-sm mt-1 break-words">{e.message}</p>
                  </summary>
                  {e.stack && <pre className="mt-2 text-xs text-white/50 whitespace-pre-wrap break-words max-h-80 overflow-auto">{e.stack}</pre>}
                  {e.digest && <p className="mt-1 text-xs text-white/30">digest {e.digest}</p>}
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
