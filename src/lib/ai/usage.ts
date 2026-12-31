import { prisma } from '@/lib/prisma'
import type { AiErrorCode, AiUsageCount } from './providers'

/**
 * The AI usage ledger (AiUsage): one row per provider call, successful or
 * failed. Clubhouse rows count against the member's monthly allowance.
 * Never stores prompts, replies or keys — only counts, model and outcome.
 */

export function costUsd(usage: Pick<AiUsageCount, 'inputTokens' | 'outputTokens'>, prices: { inputPricePerM: number | null; outputPricePerM: number | null }): number | null {
  if (prices.inputPricePerM === null && prices.outputPricePerM === null) return null
  const c = (usage.inputTokens * (prices.inputPricePerM ?? 0) + usage.outputTokens * (prices.outputPricePerM ?? 0)) / 1_000_000
  return Math.round(c * 1_000_000) / 1_000_000
}

export interface UsageEntry {
  userId: string | null
  assistantKey: string
  provider: string
  model: string
  period: string
  tier?: string | null
  usage?: AiUsageCount
  errorCode?: AiErrorCode | string | null
  prices?: { inputPricePerM: number | null; outputPricePerM: number | null }
}

/** Never throws: accounting must not break the reply already sent. */
export async function recordUsage(e: UsageEntry): Promise<void> {
  const input = e.usage?.inputTokens ?? 0
  const output = e.usage?.outputTokens ?? 0
  try {
    await prisma.aiUsage.create({
      data: {
        userId: e.userId,
        assistantKey: e.assistantKey,
        provider: e.provider,
        model: e.model.slice(0, 200),
        period: e.period,
        tier: e.tier ?? null,
        inputTokens: input,
        outputTokens: output,
        totalTokens: input + output,
        estimated: e.usage?.estimated ?? false,
        costUsd: e.prices && e.usage ? costUsd(e.usage, e.prices) : null,
        status: e.errorCode ? 'ERROR' : 'OK',
        errorCode: e.errorCode ?? null,
      },
    })
  } catch (err) {
    console.error('[ai-usage] record failed', err instanceof Error ? err.message : 'unknown')
  }
}

/** Smallest reply worth asking for; below this the member is out of allowance. */
export const MIN_REPLY_TOKENS = 64

/**
 * Hard pre-call check. `remaining` null = unlimited. The reply is capped so
 * the estimated prompt plus the longest possible reply fits what is left;
 * exact usage from the provider is recorded afterwards.
 */
export function planCall(remaining: number | null, promptEstimate: number, maxOutput: number): { ok: true; maxTokens: number } | { ok: false } {
  if (remaining === null) return { ok: true, maxTokens: maxOutput }
  const room = remaining - promptEstimate
  if (room < MIN_REPLY_TOKENS) return { ok: false }
  return { ok: true, maxTokens: Math.min(maxOutput, room) }
}

// One call at a time per member, so parallel requests cannot overspend.
const inFlight = new Set<string>()

export function claimSlot(userId: string): boolean {
  if (inFlight.has(userId)) return false
  inFlight.add(userId)
  return true
}

export function releaseSlot(userId: string): void {
  inFlight.delete(userId)
}
