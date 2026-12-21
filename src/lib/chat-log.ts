import { prisma } from '@/lib/prisma'

/**
 * Transcript logging for the storefront AI chat (/api/ai/chat), read by the
 * owner at /admin/chats.
 *
 * The widget sends its own token as `sessionId` (ChatSession.sessionId, unique).
 * ChatMessage.sessionId is a foreign key to ChatSession.id — the route used to
 * write the widget token there, which violates the key, so no transcript was
 * ever saved and the request failed. These helpers resolve the row id first.
 *
 * Logging never breaks the chat: failures are swallowed and logged.
 */
export async function openChatSession(token: unknown, userId: string | null): Promise<string | null> {
  if (typeof token !== 'string' || !token.trim() || token.length > 120) return null
  try {
    const s = await prisma.chatSession.upsert({
      where: { sessionId: token },
      create: { sessionId: token, userId },
      update: { updatedAt: new Date() },
      select: { id: true, userId: true },
    })
    // Linked once to the signed-in shopper; never moved to another account.
    if (userId && !s.userId) await prisma.chatSession.update({ where: { id: s.id }, data: { userId } })
    return s.id
  } catch (err) {
    console.error('[chat-log] session', err)
    return null
  }
}

export async function logChatMessage(chatSessionId: string | null, role: 'user' | 'assistant', content: unknown) {
  if (!chatSessionId) return
  const text = String(content ?? '').slice(0, 20_000)
  if (!text) return
  try {
    await prisma.chatMessage.create({ data: { sessionId: chatSessionId, role, content: text } })
  } catch (err) {
    console.error('[chat-log] message', err)
  }
}
