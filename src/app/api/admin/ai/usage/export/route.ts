import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { csvResponse, toCsv } from '@/lib/csv'
import { rangeFrom, usageRows } from '@/lib/ai/admin-data'
import { aiAdmin } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

const HEADERS = ['createdAt', 'period', 'assistant', 'userId', 'email', 'tier', 'provider', 'model', 'inputTokens', 'outputTokens', 'totalTokens', 'estimated', 'costUsd', 'status', 'errorCode']

/** GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&assistant=&userId= — the usage ledger as CSV (counts only; no prompts or replies). */
export async function GET(req: NextRequest) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  const sp = req.nextUrl.searchParams
  const r = rangeFrom({ from: sp.get('from'), to: sp.get('to') })
  const assistant = sp.get('assistant')
  const userId = sp.get('userId')
  const rows = await usageRows({ from: r.from, to: r.to, assistantKey: assistant === 'store' || assistant === 'clubhouse' ? assistant : null, userId: userId || null })
  const ids = [...new Set(rows.map((x) => x.userId).filter((x): x is string => !!x))]
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }) : []
  const email = new Map(users.map((u) => [u.id, u.email]))
  const csv = toCsv(
    rows.map((x) => ({
      createdAt: x.createdAt.toISOString(),
      period: x.period,
      assistant: x.assistantKey,
      userId: x.userId ?? '',
      email: x.userId ? (email.get(x.userId) ?? '') : '',
      tier: x.tier ?? '',
      provider: x.provider,
      model: x.model,
      inputTokens: x.inputTokens,
      outputTokens: x.outputTokens,
      totalTokens: x.totalTokens,
      estimated: x.estimated ? 'yes' : 'no',
      costUsd: x.costUsd ?? '',
      status: x.status,
      errorCode: x.errorCode ?? '',
    })),
    HEADERS,
  )
  await logAudit({ userId: gate.admin.id, userEmail: gate.admin.email, action: 'ai.usage.export', metadata: { from: r.fromStr, to: r.toStr, rows: rows.length } })
  return csvResponse(csv, `ai-usage-${r.fromStr}-to-${r.toStr}.csv`)
}
