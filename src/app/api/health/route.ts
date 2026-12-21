import { NextResponse } from 'next/server'
import { checkDb, checkEmailProvider, checkRedis } from '@/lib/system-health'

export const dynamic = 'force-dynamic'

// Deep healthcheck. Probes DB, Redis (if configured), and Resend (if
// configured). The smoke check in the GH Actions deploy workflow only
// needs a 200; admin operators get the per-component breakdown.
//
// Cache-Control: no-store so Cloudflare can't serve a stale OK while a
// component is actually down.

export async function GET() {
  const [db, redis, resend] = await Promise.all([
    checkDb(),
    checkRedis(),
    checkEmailProvider(),
  ])

  // Only DB-down trips the hard 503 (the workflow smoke check fails the
  // deploy on non-2xx). Resend or Redis individually down -> 200 with
  // "degraded" so admin sees it without blocking the deploy.
  const allOk = db.status === 'ok' && redis.status !== 'down' && resend.status !== 'down'
  const dbDown = db.status === 'down'

  return NextResponse.json(
    {
      status: dbDown ? 'down' : allOk ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      components: { db, redis, resend },
    },
    {
      status: dbDown ? 503 : 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
