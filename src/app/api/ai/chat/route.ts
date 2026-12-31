import { NextRequest, NextResponse } from 'next/server'
import { displayPrice, highestPrice } from '@/lib/display-price'
import { prisma } from '@/lib/prisma'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logChatMessage, openChatSession } from '@/lib/chat-log'
import { getAssistant, loadProvider, forAssistant, providerLabel } from '@/lib/ai/config'
import { AiError, chat, type AiConnection } from '@/lib/ai/providers'
import { clubTimeZone, periodKey } from '@/lib/ai/allowance'
import { recordUsage } from '@/lib/ai/usage'

/**
 * Storefront assistant "Vita" (components/store/ai-chat.tsx).
 *
 * Which model answers: the provider the owner saved in admin → AI tools
 * (lib/ai/config). With nothing saved there, it falls back to what this route
 * always did — Anthropic with ANTHROPIC_API_KEY from the environment — so
 * production keeps working until the owner sets a provider up. The prompt,
 * name, greeting and on/off switch are admin-editable (assistant "store").
 */

/** Model used by the environment-key fallback (the route's original model). */
const ENV_FALLBACK_MODEL = 'claude-sonnet-4-6'

/** The widget's name, greeting and whether it shows at all. */
export async function GET() {
  const a = await getAssistant('store')
  const ready = a.enabled && (!!(await loadProvider()) || !!process.env.ANTHROPIC_API_KEY)
  return NextResponse.json(
    { enabled: ready, name: a.name, greeting: a.greeting, avatarUrl: a.avatarUrl },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } },
  )
}

export async function POST(req: NextRequest) {
  // Strict per-IP rate limit — this route is intentionally unauthenticated
  // (anonymous storefront chat) and hits a paid LLM, so cap it tightly to
  // contain cost/DoS abuse. ~20 messages/minute is plenty for a real user.
  const limited = checkRateLimit(req, 'ai-chat', { limit: 20, windowMs: 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  try {
    const { messages, sessionId } = await req.json()

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    }

    // RAG: extract keywords from recent user messages and retrieve relevant products
    const recentUserText = messages
      .filter((m: any) => m.role === 'user')
      .slice(-3)
      .map((m: any) => String(m.content))
      .join(' ')
      .toLowerCase()

    // Tokenize to meaningful words (filter stopwords)
    const stopwords = new Set(['i', 'me', 'my', 'the', 'a', 'an', 'is', 'are', 'was', 'do', 'does', 'what', 'how', 'can', 'you', 'for', 'to', 'of', 'and', 'or', 'in', 'on', 'at', 'it', 'this', 'that', 'with', 'have', 'has', 'be', 'get', 'tell', 'me', 'about'])
    const keywords = [...new Set(recentUserText.split(/\W+/).filter((w) => w.length > 2 && !stopwords.has(w)))]

    // Retrieve products matching keywords in name, description, or tags
    const relevantProducts = keywords.length > 0
      ? await prisma.product.findMany({
          where: {
            status: 'ACTIVE',
            OR: [
              { name: { contains: keywords[0], mode: 'insensitive' } },
              { description: { contains: keywords[0], mode: 'insensitive' } },
              { tags: { hasSome: keywords.slice(0, 5) } },
              ...keywords.slice(1, 4).map((kw) => ({ name: { contains: kw, mode: 'insensitive' } as any })),
            ],
          },
          select: { name: true, shortDesc: true, description: true, price: true, slug: true, tags: true, variants: { select: { price: true } } },
          take: 5,
        })
      : []

    // Fall back to featured products if no matches
    const contextProducts = relevantProducts.length > 0
      ? relevantProducts
      : await prisma.product.findMany({
          where: { status: 'ACTIVE', featured: true },
          select: { name: true, shortDesc: true, price: true, slug: true, variants: { select: { price: true } } },
          take: 4,
        })

    const productContext = contextProducts.length > 0
      ? `\n\nRelevant products for this conversation:\n${contextProducts.map((p) => {
          // Quote what checkout charges (lib/display-price), not the stale
          // Product.price — Vita was quoting e.g. Selank at $45 ($74 in the cart).
          const lo = displayPrice(p)
          const hi = highestPrice(p)
          const price = lo === null ? 'currently unavailable' : hi && hi > lo ? `from $${(lo / 100).toFixed(2)}` : `$${(lo / 100).toFixed(2)}`
          return `- **${p.name}** — ${p.shortDesc ?? 'Premium compound'} | ${price} | /products/${p.slug}`
        }).join('\n')}`
      : ''

    const [assistant, provider] = await Promise.all([getAssistant('store'), loadProvider()])
    if (!assistant.enabled) return NextResponse.json({ error: 'Chat unavailable' }, { status: 503 })

    let live: { conn: AiConnection; temperature: number | null; maxOutputTokens: number }
    if (provider) {
      live = forAssistant(provider, assistant)
    } else if (process.env.ANTHROPIC_API_KEY) {
      live = {
        conn: { provider: 'ANTHROPIC', apiKey: process.env.ANTHROPIC_API_KEY, baseUrl: null, model: assistant.modelOverride?.trim() || ENV_FALLBACK_MODEL },
        temperature: assistant.temperature,
        maxOutputTokens: assistant.maxOutputTokens ?? 512,
      }
    } else {
      return NextResponse.json({ error: 'Chat unavailable' }, { status: 503 })
    }

    const fullSystem = `${assistant.systemPrompt}${productContext}`

    // Transcript (lib/chat-log): signed-in shoppers are linked so the
    // owner's viewer (/admin/chats) can open the customer.
    const userId = (await getServerSession(authOptions).catch(() => null))?.user?.id ?? null
    const chatSessionId = await openChatSession(sessionId, userId)
    const lastMsg = messages[messages.length - 1]
    if (lastMsg?.role === 'user') await logChatMessage(chatSessionId, 'user', lastMsg.content)

    const period = periodKey(new Date(), await clubTimeZone())
    const usageBase = { userId, assistantKey: 'store', provider: providerLabel(live.conn), model: live.conn.model, period, prices: provider ?? undefined }
    let assistantContent = ''
    try {
      const result = await chat(live.conn, {
        system: fullSystem,
        maxTokens: live.maxOutputTokens,
        // The env fallback sent no temperature (Anthropic's default, 1).
        temperature: live.temperature ?? 1,
        messages: messages.slice(-10).map((m: any) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content ?? '').slice(0, 4000),
        })),
      })
      assistantContent = result.text
      await recordUsage({ ...usageBase, usage: result.usage })
    } catch (e) {
      await recordUsage({ ...usageBase, errorCode: e instanceof AiError ? e.code : 'bad_response' })
      throw e
    }

    // Save assistant reply
    if (assistantContent) await logChatMessage(chatSessionId, 'assistant', assistantContent)

    return NextResponse.json({ message: assistantContent })
  } catch (error) {
    // Code only — never the request, the key or the provider's raw reply.
    console.error('AI chat error:', error instanceof AiError ? error.code : error instanceof Error ? error.message : 'unknown')
    return NextResponse.json({ error: 'Chat unavailable' }, { status: 500 })
  }
}
