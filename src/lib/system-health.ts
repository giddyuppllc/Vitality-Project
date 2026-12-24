import { prisma } from '@/lib/prisma'

/**
 * System health for the owner: component probes (database, Redis, email
 * provider), the scheduled jobs (from cron_runs, written by lib/cron-tracker)
 * and the overdue-job alert. Read by GET /api/health and /admin/system.
 */

export type ComponentStatus = 'ok' | 'down' | 'skipped'

export interface Component {
  status: ComponentStatus
  detail?: string
  latencyMs?: number
}

export async function checkDb(): Promise<Component> {
  const t0 = Date.now()
  try {
    await prisma.$queryRawUnsafe('SELECT 1')
    return { status: 'ok', latencyMs: Date.now() - t0 }
  } catch (err) {
    return { status: 'down', latencyMs: Date.now() - t0, detail: err instanceof Error ? err.message : String(err) }
  }
}

/** Raw RESP PING over TCP (no Redis client in the bundle). */
export async function checkRedis(): Promise<Component> {
  const url = process.env.REDIS_URL
  if (!url) return { status: 'skipped', detail: 'REDIS_URL not set' }
  if (!url.startsWith('redis://') && !url.startsWith('rediss://')) {
    return { status: 'skipped', detail: 'Non-TCP REDIS_URL not probed here' }
  }
  const t0 = Date.now()
  try {
    const parsed = new URL(url.replace(/^rediss?:\/\//, 'http://'))
    const host = parsed.hostname
    const port = parsed.port ? parseInt(parsed.port) : 6379
    const net = await import('node:net')
    return await new Promise<Component>((resolve) => {
      const sock = net.createConnection({ host, port, timeout: 2500 })
      let buf = ''
      const done = (out: Component) => {
        sock.removeAllListeners()
        sock.destroy()
        resolve(out)
      }
      sock.once('connect', () => sock.write('*1\r\n$4\r\nPING\r\n'))
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8')
        if (buf.includes('+PONG')) done({ status: 'ok', latencyMs: Date.now() - t0, detail: 'PONG' })
        else if (buf.startsWith('-')) done({ status: 'down', latencyMs: Date.now() - t0, detail: buf.trim().slice(0, 200) })
      })
      sock.once('timeout', () => done({ status: 'down', latencyMs: Date.now() - t0, detail: 'timeout' }))
      sock.once('error', (err) => done({ status: 'down', latencyMs: Date.now() - t0, detail: err.message }))
    })
  } catch (err) {
    return { status: 'down', latencyMs: Date.now() - t0, detail: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Email provider reachability. A sending-scope key gets 401 on /domains, but
 * a fast HTTP answer from api.resend.com still proves the network path; only
 * a network failure / timeout counts as down. Send failures show in the
 * notification log.
 */
export async function checkEmailProvider(): Promise<Component> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { status: 'skipped', detail: 'RESEND_API_KEY not set' }
  const t0 = Date.now()
  try {
    const res = await fetch('https://api.resend.com/domains', {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(3500),
    })
    return { status: 'ok', latencyMs: Date.now() - t0, detail: res.ok ? 'auth+reachable' : `reachable (HTTP ${res.status})` }
  } catch (err) {
    return { status: 'down', latencyMs: Date.now() - t0, detail: err instanceof Error ? err.message : String(err) }
  }
}

// ─── scheduled jobs ────────────────────────────────────────────────────────

export interface CronJobDef {
  /** The name the route passes to trackCronRun (a dry run adds " (dry run)"). */
  name: string
  endpoint: string
  /** How often the box's crontab runs it (docs/BACKUP_DR.md, docs/VIP_CLUBHOUSE.md). */
  intervalMinutes: number
  schedule: string
}

export const CRON_JOBS: CronJobDef[] = [
  { name: 'Scheduled campaigns', endpoint: '/api/cron/scheduled-campaigns', intervalMinutes: 10, schedule: 'Every 10 min' },
  { name: 'VIP notify', endpoint: '/api/cron/vip-notify', intervalMinutes: 15, schedule: 'Every 15 min' },
  { name: 'VIP lifecycle', endpoint: '/api/cron/vip-lifecycle', intervalMinutes: 15, schedule: 'Every 15 min' },
  { name: 'Abandoned carts', endpoint: '/api/cron/abandoned-carts', intervalMinutes: 30, schedule: 'Every 30 min' },
  { name: 'Stale Zelle nudge', endpoint: '/api/cron/stale-zelle-orders', intervalMinutes: 60, schedule: 'Hourly' },
  { name: 'Store notifications', endpoint: '/api/cron/store-notifications', intervalMinutes: 60, schedule: 'Hourly' },
  { name: 'Payment reminders', endpoint: '/api/cron/payment-reminders', intervalMinutes: 6 * 60, schedule: 'Every 6 hours' },
  { name: 'Membership reminders', endpoint: '/api/cron/membership-reminders', intervalMinutes: 24 * 60, schedule: 'Daily' },
  { name: 'Membership monthly renewals', endpoint: '/api/cron/membership-monthly', intervalMinutes: 24 * 60, schedule: 'Daily' },
  { name: 'Membership overdue', endpoint: '/api/cron/membership-overdue', intervalMinutes: 24 * 60, schedule: 'Daily' },
  { name: 'Membership card renewals', endpoint: '/api/cron/membership-card-renewals', intervalMinutes: 24 * 60, schedule: 'Daily' },
  { name: 'Storefront sanity', endpoint: '/api/cron/storefront-sanity', intervalMinutes: 24 * 60, schedule: 'Daily' },
  { name: 'VIP member rewards', endpoint: '/api/cron/vip-member-rewards', intervalMinutes: 24 * 60, schedule: 'Daily' },
  { name: 'VIP points expiry', endpoint: '/api/cron/vip-points-expiry', intervalMinutes: 24 * 60, schedule: 'Daily' },
  { name: 'VIP partner statements', endpoint: '/api/cron/vip-partner-statements', intervalMinutes: 24 * 60, schedule: 'Daily' },
  // Host scripts (not HTTP routes): they write their own cron_runs rows.
  { name: 'Database backup', endpoint: 'scripts/ops/db-backup.sh', intervalMinutes: 60, schedule: 'Hourly (local + encrypted off-site copy)' },
  { name: 'Database restore test', endpoint: 'scripts/ops/db-restore-test.sh', intervalMinutes: 7 * 24 * 60, schedule: 'Weekly (restores the latest off-site copy)' },
]

export type CronState = 'healthy' | 'failed' | 'overdue' | 'running' | 'never'

export interface CronRunLite {
  id: string
  job: string
  startedAt: Date
  finishedAt: Date | null
  durationMs: number | null
  status: string
  result: string | null
}

export interface CronJobStatus extends CronJobDef {
  state: CronState
  /** Latest run of any kind (a dry run included). */
  lastRun: CronRunLite | null
  /** Latest successful real (not dry) run. */
  lastSuccess: CronRunLite | null
  /** Alert threshold: twice the interval. */
  overdueAfterMinutes: number
  minutesSinceSuccess: number | null
}

/**
 * Pure: each job's state from its recent runs.
 *   never    — no real run has ever succeeded (not scheduled yet, or only dry runs)
 *   overdue  — the last success is older than 2× the interval
 *   failed   — the latest run failed (and it is not overdue yet)
 *   running  — the latest run has not finished
 *   healthy  — otherwise
 */
export function cronStatuses(runs: CronRunLite[], now: Date, jobs: CronJobDef[] = CRON_JOBS): CronJobStatus[] {
  return jobs.map((job) => {
    const mine = runs
      .filter((r) => r.job === job.name || r.job === `${job.name} (dry run)`)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
    const lastRun = mine[0] ?? null
    const lastSuccess = mine.find((r) => r.job === job.name && r.status === 'OK') ?? null
    const overdueAfterMinutes = job.intervalMinutes * 2
    const minutesSinceSuccess = lastSuccess ? (now.getTime() - (lastSuccess.finishedAt ?? lastSuccess.startedAt).getTime()) / 60_000 : null
    let state: CronState
    if (!lastSuccess) state = 'never'
    else if (minutesSinceSuccess! > overdueAfterMinutes) state = 'overdue'
    else if (lastRun?.status === 'FAILED') state = 'failed'
    else if (lastRun?.status === 'RUNNING') state = 'running'
    else state = 'healthy'
    return { ...job, state, lastRun, lastSuccess, overdueAfterMinutes, minutesSinceSuccess }
  })
}

/** Runs from the last 3 days (covers 2× the longest interval with room to spare). */
export async function loadCronStatuses(now = new Date()): Promise<CronJobStatus[]> {
  const since = new Date(now.getTime() - 3 * 24 * 60 * 60_000)
  const runs = await prisma.cronRun.findMany({
    where: { startedAt: { gte: since } },
    orderBy: { startedAt: 'desc' },
    take: 2000,
    select: { id: true, job: true, startedAt: true, finishedAt: true, durationMs: true, status: true, result: true },
  })
  // A daily job's last success can be older than 3 days when it is overdue:
  // fetch the latest success of each job that has none in the window.
  const statuses = cronStatuses(runs, now)
  const missing = statuses.filter((s) => !s.lastSuccess).map((s) => s.name)
  if (missing.length === 0) return statuses
  // One indexed lookup per job (cron_runs_job_startedAt_idx). Prisma's
  // `distinct` would load every matching old row and de-duplicate in memory
  // — thousands of rows for busy jobs (13 s measured on a prod-sized copy).
  const older = (
    await Promise.all(
      missing.map((job) =>
        prisma.cronRun.findFirst({
          where: { job, status: 'OK', startedAt: { lt: since } },
          orderBy: { startedAt: 'desc' },
          select: { id: true, job: true, startedAt: true, finishedAt: true, durationMs: true, status: true, result: true },
        }),
      ),
    )
  ).filter((r): r is NonNullable<typeof r> => r !== null)
  return older.length ? cronStatuses([...runs, ...older], now) : statuses
}

/**
 * Owner alert for every overdue job — once per overdue episode (the dedupe
 * key is the job + its last successful run, so it fires again only after the
 * job has recovered and stalled anew). The notification type
 * `admin.cron_overdue` starts switched OFF (admin → Notifications).
 */
export async function alertOverdueCrons(now = new Date()): Promise<{ overdue: string[]; alerted: string[] }> {
  const statuses = await loadCronStatuses(now)
  const overdue = statuses.filter((s) => s.state === 'overdue')
  const alerted: string[] = []
  if (overdue.length === 0) return { overdue: [], alerted }
  const { notifyAdmin } = await import('@/lib/notify')
  const { adminAlertEmail } = await import('@/lib/email-templates')
  for (const s of overdue) {
    const hours = Math.round((s.minutesSinceSuccess ?? 0) / 6) / 10
    const lastOk = s.lastSuccess!.finishedAt ?? s.lastSuccess!.startedAt
    const intro = `"${s.name}" (${s.schedule.toLowerCase()}) last succeeded ${hours} h ago, at ${lastOk.toISOString()}. The alert threshold is twice its interval.`
    const r = await notifyAdmin({
      key: 'admin.cron_overdue',
      dedupeKey: `${s.name}:${s.lastSuccess!.id}`,
      inapp: {
        type: 'SYSTEM',
        title: `Scheduled job overdue: ${s.name}`,
        body: intro,
        link: '/admin/system',
        entityType: 'CronRun',
        entityId: s.lastSuccess!.id,
      },
      email: () =>
        adminAlertEmail({
          subject: `Scheduled job overdue: ${s.name}`,
          heading: 'A scheduled job has stopped running',
          intro,
          rows: [
            ['Job', s.name],
            ['Endpoint', s.endpoint],
            ['Last run', s.lastRun ? `${s.lastRun.status} at ${s.lastRun.startedAt.toISOString()}` : null],
          ],
          linkPath: '/admin/system',
          linkLabel: 'Open System health',
        }),
    })
    if (r.inapp === 'sent' || r.email === 'sent') alerted.push(s.name)
  }
  return { overdue: overdue.map((s) => s.name), alerted }
}

// ─── in-process watchdog (started by src/instrumentation.ts) ─────────────────

const WATCH_EVERY_MS = 10 * 60_000
const gw = globalThis as unknown as { __vpCronWatch?: ReturnType<typeof setInterval> }

/** Checks for overdue jobs every 10 minutes in this process. Idempotent. */
export function startCronWatchdog(): void {
  if (gw.__vpCronWatch) return
  const tick = () =>
    alertOverdueCrons().catch((err) => console.error('[system-health] overdue-job check failed:', err))
  gw.__vpCronWatch = setInterval(tick, WATCH_EVERY_MS)
  gw.__vpCronWatch.unref?.()
  setTimeout(tick, 2 * 60_000).unref?.()
}
