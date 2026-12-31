import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { forAssistant, getAssistant, loadProvider, providerLabel, type AssistantSettings } from './config'
import { clubhouseAccess, getMemberAllowance, type AccessDenial, type MemberAllowance } from './allowance'
import { AiError, chat, chatStream, estimateTokens, type AiChatMessage, type AiErrorCode } from './providers'
import { claimSlot, planCall, recordUsage, releaseSlot } from './usage'
import { memberContextSummary } from './member-context'

/**
 * The clubhouse member assistant (vitalityproject.vip/assistant): access,
 * conversations, and one chat turn with hard allowance enforcement.
 */

export const MESSAGE_MAX = 4_000
export const HISTORY_TURNS = 20
export const CONVERSATIONS_MAX = 200

export interface ClubViewer {
  userId: string
  accessTier: MembershipTier
  name: string | null
  displayName: string
}

export interface AssistantPublic {
  name: string
  avatarUrl: string | null
  greeting: string
  tiers: string[]
}

export function publicAssistant(a: AssistantSettings): AssistantPublic {
  return { name: a.name, avatarUrl: a.avatarUrl, greeting: a.greeting, tiers: a.tiers }
}

export async function clubhouseState(viewer: ClubViewer) {
  const [assistant, provider] = await Promise.all([getAssistant('clubhouse'), loadProvider()])
  const access = await clubhouseAccess(viewer, assistant, !!provider)
  return { assistant, access, providerReady: !!provider }
}

export async function listConversations(userId: string) {
  const rows = await prisma.aiConversation.findMany({
    where: { userId, assistantKey: 'clubhouse' },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    select: { id: true, title: true, updatedAt: true },
  })
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updatedAt.toISOString() }))
}

export async function getConversation(userId: string, id: string) {
  const c = await prisma.aiConversation.findFirst({
    where: { id, userId },
    select: { id: true, title: true, updatedAt: true, messages: { orderBy: { createdAt: 'asc' }, select: { id: true, role: true, content: true, createdAt: true } } },
  })
  if (!c) return null
  return {
    id: c.id,
    title: c.title,
    updatedAt: c.updatedAt.toISOString(),
    messages: c.messages.map((m) => ({ id: m.id, role: m.role as 'user' | 'assistant', content: m.content, createdAt: m.createdAt.toISOString() })),
  }
}

export async function deleteConversation(userId: string, id: string): Promise<boolean> {
  const r = await prisma.aiConversation.deleteMany({ where: { id, userId } })
  return r.count > 0
}

export async function deleteAllConversations(userId: string): Promise<number> {
  return (await prisma.aiConversation.deleteMany({ where: { userId, assistantKey: 'clubhouse' } })).count
}

/** What a member is told for each failure (never the provider's own text). */
export const MEMBER_ERROR: Record<AccessDenial | AiErrorCode | 'busy' | 'too_long' | 'empty' | 'not_found', string> = {
  disabled: 'The assistant is switched off right now.',
  not_configured: 'The assistant is not available yet.',
  tier: 'The assistant is not part of your membership level.',
  no_allowance: 'Your membership level does not include assistant tokens.',
  exhausted: 'You have used this month’s assistant allowance.',
  bad_key: 'The assistant could not answer just now. Try again later.',
  model_not_found: 'The assistant could not answer just now. Try again later.',
  rate_limited: 'The assistant is busy. Try again in a minute.',
  provider_down: 'The assistant could not answer just now. Try again in a moment.',
  timeout: 'The assistant took too long to answer. Try again.',
  bad_request: 'The assistant could not answer that. Try rephrasing.',
  bad_response: 'The assistant could not answer just now. Try again in a moment.',
  busy: 'Wait for the current answer to finish.',
  too_long: `Keep a message under ${MESSAGE_MAX.toLocaleString()} characters.`,
  empty: 'Type a message first.',
  not_found: 'That conversation was not found.',
}

export type TurnRefusal = { ok: false; status: number; code: keyof typeof MEMBER_ERROR; allowance?: MemberAllowance }

export interface PreparedTurn {
  ok: true
  conversationId: string
  /** Runs the provider call. Always records usage and releases the member's slot. */
  run: (onDelta?: (t: string) => void) => Promise<
    | { ok: true; messageId: string; text: string; allowance: MemberAllowance; usage: { inputTokens: number; outputTokens: number } }
    | { ok: false; code: AiErrorCode; allowance: MemberAllowance }
  >
  release: () => void
}

/**
 * Validate, gate and set up one turn. Saves the member's message. The
 * returned run() makes the call (streaming when onDelta is given).
 */
export async function prepareTurn(viewer: ClubViewer, input: { conversationId?: unknown; message?: unknown }): Promise<PreparedTurn | TurnRefusal> {
  const message = typeof input.message === 'string' ? input.message.trim() : ''
  if (!message) return { ok: false, status: 400, code: 'empty' }
  if (message.length > MESSAGE_MAX) return { ok: false, status: 400, code: 'too_long' }

  const [assistant, provider] = await Promise.all([getAssistant('clubhouse'), loadProvider()])
  const access = await clubhouseAccess(viewer, assistant, !!provider)
  if (!access.allowed || !provider) return { ok: false, status: 403, code: access.reason ?? 'not_configured', allowance: access.allowance }

  let conversation: { id: string } | null = null
  if (typeof input.conversationId === 'string' && input.conversationId) {
    conversation = await prisma.aiConversation.findFirst({ where: { id: input.conversationId, userId: viewer.userId }, select: { id: true } })
    if (!conversation) return { ok: false, status: 404, code: 'not_found' }
  }
  const history: AiChatMessage[] = conversation
    ? (
        await prisma.aiMessage.findMany({
          where: { conversationId: conversation.id },
          orderBy: { createdAt: 'desc' },
          take: HISTORY_TURNS,
          select: { role: true, content: true },
        })
      )
        .reverse()
        .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))
    : []

  const live = forAssistant(provider, assistant)
  const firstName = (viewer.name || viewer.displayName || '').trim().split(/\s+/)[0] || null
  const context = assistant.useMemberContext ? await memberContextSummary(viewer.userId, firstName) : ''
  const system = [`Your name is ${assistant.name}.`, assistant.systemPrompt, context].filter(Boolean).join('\n\n')
  const messages: AiChatMessage[] = [...history, { role: 'user', content: message }]

  // Hard check before the call: estimated prompt + the longest reply must fit what is left.
  const estimate = estimateTokens(system + messages.map((m) => m.content).join('\n'))
  const plan = planCall(access.allowance.remaining, estimate, live.maxOutputTokens)
  if (!plan.ok) return { ok: false, status: 403, code: 'exhausted', allowance: access.allowance }

  if (!claimSlot(viewer.userId)) return { ok: false, status: 429, code: 'busy', allowance: access.allowance }
  let released = false
  const release = () => {
    if (!released) releaseSlot(viewer.userId)
    released = true
  }

  try {
    if (!conversation) {
      const count = await prisma.aiConversation.count({ where: { userId: viewer.userId } })
      if (count >= CONVERSATIONS_MAX) {
        // Oldest goes first so the member is never stuck.
        const oldest = await prisma.aiConversation.findFirst({ where: { userId: viewer.userId }, orderBy: { updatedAt: 'asc' }, select: { id: true } })
        if (oldest) await prisma.aiConversation.delete({ where: { id: oldest.id } })
      }
      conversation = await prisma.aiConversation.create({
        data: { userId: viewer.userId, assistantKey: 'clubhouse', title: message.replace(/\s+/g, ' ').slice(0, 80) },
        select: { id: true },
      })
    }
    await prisma.aiMessage.create({ data: { conversationId: conversation.id, role: 'user', content: message } })
  } catch (e) {
    release()
    throw e
  }
  const conversationId = conversation.id
  const usageBase = {
    userId: viewer.userId,
    assistantKey: 'clubhouse',
    provider: providerLabel(live.conn),
    model: live.conn.model,
    period: access.allowance.period,
    tier: viewer.accessTier,
    prices: provider,
  }

  return {
    ok: true,
    conversationId,
    release,
    run: async (onDelta) => {
      try {
        const req = { system, messages, maxTokens: plan.maxTokens, temperature: live.temperature }
        const r = onDelta ? await chatStream(live.conn, req, onDelta) : await chat(live.conn, req)
        await recordUsage({ ...usageBase, usage: r.usage })
        const saved = await prisma.aiMessage.create({
          data: { conversationId, role: 'assistant', content: r.text || '…', tokens: r.usage.outputTokens },
          select: { id: true },
        })
        await prisma.aiConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } })
        return {
          ok: true as const,
          messageId: saved.id,
          text: r.text,
          usage: { inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens },
          allowance: await getMemberAllowance(viewer.userId, viewer.accessTier),
        }
      } catch (e) {
        const code: AiErrorCode = e instanceof AiError ? e.code : 'bad_response'
        await recordUsage({ ...usageBase, errorCode: code })
        console.error('[ai-clubhouse] call failed:', code)
        return { ok: false as const, code, allowance: await getMemberAllowance(viewer.userId, viewer.accessTier) }
      } finally {
        release()
      }
    },
  }
}
