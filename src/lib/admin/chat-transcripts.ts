import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseDateOnly } from '@/lib/admin/date-range'

/**
 * Read-only viewer over the storefront AI chat (ChatSession / ChatMessage,
 * written by /api/ai/chat). Nothing here edits or deletes a transcript.
 */
export const CHAT_PAGE_SIZE = 50

export function chatWhere(f: { q?: string | null; from?: string | null; to?: string | null }): Prisma.ChatSessionWhereInput {
  const where: Prisma.ChatSessionWhereInput = {}
  const from = parseDateOnly(f.from)
  const to = parseDateOnly(f.to, { endOfDay: true })
  if (from || to) where.updatedAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }
  const q = f.q?.trim()
  if (q) where.messages = { some: { content: { contains: q, mode: 'insensitive' } } }
  return where
}

export async function listChatSessions(f: { q?: string | null; from?: string | null; to?: string | null; page?: number }) {
  const where = chatWhere(f)
  const page = Math.max(1, f.page ?? 1)
  const [sessions, matching] = await Promise.all([
    prisma.chatSession.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: CHAT_PAGE_SIZE,
      skip: (page - 1) * CHAT_PAGE_SIZE,
      include: {
        _count: { select: { messages: true } },
        messages: { where: { role: 'user' }, orderBy: { createdAt: 'asc' }, take: 1, select: { content: true } },
      },
    }),
    prisma.chatSession.count({ where }),
  ])
  const userIds = [...new Set(sessions.map((s) => s.userId).filter((x): x is string => !!x))]
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
    : []
  const userMap = new Map(users.map((u) => [u.id, u]))
  return {
    page,
    matching,
    pages: Math.max(1, Math.ceil(matching / CHAT_PAGE_SIZE)),
    sessions: sessions.map((s) => ({
      id: s.id,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      messageCount: s._count.messages,
      firstQuestion: s.messages[0]?.content ?? null,
      user: s.userId ? userMap.get(s.userId) ?? null : null,
    })),
  }
}

export async function getChatTranscript(id: string) {
  const s = await prisma.chatSession.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'asc' }, select: { id: true, role: true, content: true, createdAt: true } } },
  })
  if (!s) return null
  const user = s.userId
    ? await prisma.user.findUnique({ where: { id: s.userId }, select: { id: true, name: true, email: true } })
    : null
  return { id: s.id, createdAt: s.createdAt, updatedAt: s.updatedAt, user, messages: s.messages }
}
