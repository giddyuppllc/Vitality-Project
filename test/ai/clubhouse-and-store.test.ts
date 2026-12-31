import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { makeUser, params, req, setSession } from '../helpers'
import { encryptSecret } from '@/lib/ai/secret'
import { getMemberAllowance, nextResetAt, periodKey } from '@/lib/ai/allowance'
import { planCall } from '@/lib/ai/usage'
import * as stateRoute from '@/app/api/vip/ai/route'
import * as chatRoute from '@/app/api/vip/ai/chat/route'
import * as convRoute from '@/app/api/vip/ai/conversations/[id]/route'
import * as storeChat from '@/app/api/ai/chat/route'
import { VIP_NAV } from '@/lib/vip/nav'

const KEY = 'sk-zz-clubhouse-key-9876'

async function reset() {
  await prisma.aiProviderConfig.deleteMany()
  await prisma.aiAssistant.deleteMany()
  await prisma.aiTierAllowance.deleteMany()
  await prisma.aiMemberAllowance.deleteMany()
  await prisma.aiUsage.deleteMany()
  await prisma.aiConversation.deleteMany()
}

async function configureOpenAi() {
  await prisma.aiProviderConfig.create({ data: { id: 'default', provider: 'OPENAI', model: 'gpt-x', apiKeyEnc: encryptSecret(KEY), apiKeyLast4: '9876', maxOutputTokens: 500, inputPricePerM: 1, outputPricePerM: 2 } })
}

type Call = { url: string; headers: Record<string, string>; body: any }
let calls: Call[] = []
function stubOpenAi(reply = 'Here is a general tip.', usage = { prompt_tokens: 120, completion_tokens: 30 }, stream = true) {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      const body = JSON.parse(init.body)
      calls.push({ url: String(url), headers: init.headers, body })
      if (body.stream && stream) {
        const words = reply.split(' ')
        const events = [...words.map((w, i) => ({ choices: [{ delta: { content: i ? ` ${w}` : w } }] })), { choices: [], usage }]
        return new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: reply } }], usage }), { headers: { 'content-type': 'application/json' } })
    }),
  )
}

function events(text: string): any[] {
  return text
    .split('\n\n')
    .map((c) => c.replace(/^data: /, '').trim())
    .filter(Boolean)
    .map((c) => JSON.parse(c))
}

const send = (body: unknown) => chatRoute.POST(req('/api/vip/ai/chat', { body }))

beforeEach(reset)
afterEach(() => vi.unstubAllGlobals())

describe('the allowance month', () => {
  it('is counted in the clubhouse time zone and resets at midnight on the 1st there', () => {
    // 03:00 UTC on Jan 1 is still Dec 31 in New York.
    expect(periodKey(new Date('2027-01-01T03:00:00Z'), 'America/New_York')).toBe('2026-12')
    expect(periodKey(new Date('2027-01-01T06:00:00Z'), 'America/New_York')).toBe('2027-01')
    expect(nextResetAt(new Date('2026-12-15T12:00:00Z'), 'America/New_York').toISOString()).toBe('2027-01-01T05:00:00.000Z')
  })
  it('only this month’s usage counts', async () => {
    const m = await makeUser({ tag: 'ai-month', tier: 'PLUS' })
    await prisma.aiUsage.create({ data: { userId: m.id, assistantKey: 'clubhouse', provider: 'p', model: 'm', period: '2000-01', totalTokens: 199_999 } })
    const now = new Date()
    const a = await getMemberAllowance(m.id, 'PLUS', now)
    expect(a).toMatchObject({ limit: 200_000, used: 0, remaining: 200_000 })
    await prisma.aiUsage.create({ data: { userId: m.id, assistantKey: 'clubhouse', provider: 'p', model: 'm', period: a.period, totalTokens: 1_000 } })
    // Store-chat usage never counts against the member's clubhouse allowance.
    await prisma.aiUsage.create({ data: { userId: m.id, assistantKey: 'store', provider: 'p', model: 'm', period: a.period, totalTokens: 50_000 } })
    expect((await getMemberAllowance(m.id, 'PLUS', now)).used).toBe(1_000)
  })
  it('planCall caps the reply to what is left and refuses when too little is left', () => {
    expect(planCall(null, 100, 500)).toEqual({ ok: true, maxTokens: 500 })
    expect(planCall(1000, 100, 500)).toEqual({ ok: true, maxTokens: 500 })
    expect(planCall(300, 100, 500)).toEqual({ ok: true, maxTokens: 200 })
    expect(planCall(150, 100, 500)).toEqual({ ok: false })
  })
})

describe('clubhouse assistant', () => {
  it('streams a reply, saves the conversation, and records exact provider usage', async () => {
    await configureOpenAi()
    stubOpenAi()
    const m = await makeUser({ tag: 'ai-plus', tier: 'PLUS' })
    setSession({ id: m.id, email: m.email })
    const res = await send({ message: 'How should I structure a training week?' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const ev = events(await res.text())
    expect(ev[0].type).toBe('start')
    expect(ev.filter((e) => e.type === 'delta').map((e) => e.text).join('')).toBe('Here is a general tip.')
    const done = ev.find((e) => e.type === 'done')
    expect(done.allowance).toMatchObject({ limit: 200_000, used: 150, remaining: 199_850 })

    // The system prompt carries the guardrails; the key went only to the provider.
    expect(calls[0].headers.authorization).toBe(`Bearer ${KEY}`)
    expect(calls[0].body.messages[0].role).toBe('system')
    expect(calls[0].body.messages[0].content).toMatch(/research use only/i)

    const usage = await prisma.aiUsage.findMany({ where: { userId: m.id } })
    expect(usage).toHaveLength(1)
    expect(usage[0]).toMatchObject({ assistantKey: 'clubhouse', inputTokens: 120, outputTokens: 30, totalTokens: 150, estimated: false, tier: 'PLUS', status: 'OK' })
    expect(usage[0].costUsd).toBeCloseTo((120 * 1 + 30 * 2) / 1_000_000)

    const conv = await prisma.aiConversation.findFirstOrThrow({ where: { userId: m.id }, include: { messages: { orderBy: { createdAt: 'asc' } } } })
    expect(conv.messages.map((x) => x.role)).toEqual(['user', 'assistant'])

    // A follow-up in the same conversation sends the history.
    const r2 = await send({ conversationId: conv.id, message: 'And rest days?', stream: false })
    expect((await r2.json()).text).toBe('Here is a general tip.')
    expect(calls[1].body.messages.map((x: any) => x.role)).toEqual(['system', 'user', 'assistant', 'user'])

    const state = await (await stateRoute.GET()).json()
    expect(state).toMatchObject({ allowed: true, conversations: [{ id: conv.id }] })
    expect(JSON.stringify(state)).not.toContain(KEY)
  })

  it('tier gating: Vital is not included by default; an override lets a member in', async () => {
    await configureOpenAi()
    stubOpenAi()
    const m = await makeUser({ tag: 'ai-vital', tier: 'CLUB' })
    setSession({ id: m.id, email: m.email })
    const r = await send({ message: 'hi' })
    expect(r.status).toBe(403)
    expect((await r.json()).error).toBe('tier')
    expect(calls).toHaveLength(0)
    await prisma.aiMemberAllowance.create({ data: { userId: m.id, customMonthly: 10_000 } })
    expect((await send({ message: 'hi', stream: false })).status).toBe(200)
  })

  it('a tier with 0 tokens has no access, and non-members are refused', async () => {
    await configureOpenAi()
    stubOpenAi()
    await prisma.aiTierAllowance.create({ data: { tier: 'PLUS', monthlyTokens: 0 } })
    const m = await makeUser({ tag: 'ai-zero', tier: 'PLUS' })
    setSession({ id: m.id, email: m.email })
    expect((await (await send({ message: 'hi' })).json()).error).toBe('no_allowance')
    const nobody = await makeUser({ tag: 'ai-none' })
    setSession({ id: nobody.id, email: nobody.email })
    expect((await send({ message: 'hi' })).status).toBe(403)
  })

  it('hard enforcement: out of allowance is refused before any provider call, and the reply is capped to what is left', async () => {
    await configureOpenAi()
    stubOpenAi()
    await prisma.aiTierAllowance.create({ data: { tier: 'PLUS', monthlyTokens: 1_000 } })
    const m = await makeUser({ tag: 'ai-cap', tier: 'PLUS' })
    setSession({ id: m.id, email: m.email })
    const { period } = await getMemberAllowance(m.id, 'PLUS')
    await prisma.aiUsage.create({ data: { userId: m.id, assistantKey: 'clubhouse', provider: 'p', model: 'm', period, totalTokens: 400 } })
    expect((await send({ message: 'short', stream: false })).status).toBe(200)
    const cap = calls[0].body.max_completion_tokens
    expect(cap).toBeLessThan(500)
    expect(cap).toBeGreaterThan(0)

    await prisma.aiUsage.create({ data: { userId: m.id, assistantKey: 'clubhouse', provider: 'p', model: 'm', period, totalTokens: 1_000 } })
    const before = calls.length
    const r = await send({ message: 'again' })
    expect(r.status).toBe(403)
    expect((await r.json()).error).toBe('exhausted')
    expect(calls.length).toBe(before)
    // Last month's usage does not count: the same member is fine next month.
    const nextMonth = new Date(Date.now() + 40 * 86_400_000)
    expect((await getMemberAllowance(m.id, 'PLUS', nextMonth)).remaining).toBe(1_000)
  })

  it('switched off or unconfigured: refused', async () => {
    const m = await makeUser({ tag: 'ai-off', tier: 'PREMIUM' })
    setSession({ id: m.id, email: m.email })
    expect((await (await send({ message: 'hi' })).json()).error).toBe('not_configured')
    await configureOpenAi()
    await prisma.aiAssistant.create({ data: { key: 'clubhouse', name: 'X', systemPrompt: 'p', enabled: false, tiers: ['PREMIUM'] } })
    expect((await (await send({ message: 'hi' })).json()).error).toBe('disabled')
  })

  it('a provider error is recorded in the ledger with no tokens charged', async () => {
    await configureOpenAi()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 429 })))
    const m = await makeUser({ tag: 'ai-err', tier: 'PREMIUM' })
    setSession({ id: m.id, email: m.email })
    const ev = events(await (await send({ message: 'hi' })).text())
    expect(ev.at(-1)).toMatchObject({ type: 'error', code: 'rate_limited' })
    const u = await prisma.aiUsage.findFirstOrThrow({ where: { userId: m.id } })
    expect(u).toMatchObject({ status: 'ERROR', errorCode: 'rate_limited', totalTokens: 0 })
  })

  it('members can read and delete only their own conversations', async () => {
    const a = await makeUser({ tag: 'ai-own-a', tier: 'PLUS' })
    const b = await makeUser({ tag: 'ai-own-b', tier: 'PLUS' })
    const c = await prisma.aiConversation.create({ data: { userId: a.id, title: 'mine', messages: { create: [{ role: 'user', content: 'x' }] } } })
    setSession({ id: b.id, email: b.email })
    expect((await convRoute.GET(req(`/api/vip/ai/conversations/${c.id}`), params({ id: c.id }))).status).toBe(404)
    expect((await convRoute.DELETE(req(`/api/vip/ai/conversations/${c.id}`, { method: 'DELETE' }), params({ id: c.id }))).status).toBe(404)
    setSession({ id: a.id, email: a.email })
    expect((await convRoute.GET(req(`/api/vip/ai/conversations/${c.id}`), params({ id: c.id }))).status).toBe(200)
    expect((await convRoute.DELETE(req(`/api/vip/ai/conversations/${c.id}`, { method: 'DELETE' }), params({ id: c.id }))).status).toBe(200)
    expect(await prisma.aiMessage.count({ where: { conversationId: c.id } })).toBe(0)
  })

  it('member context is added only when the admin turns it on', async () => {
    await configureOpenAi()
    stubOpenAi()
    const m = await makeUser({ tag: 'ai-ctx', tier: 'PREMIUM' })
    setSession({ id: m.id, email: m.email })
    const today = new Date().toISOString().slice(0, 10)
    await prisma.vipCheckin.create({ data: { userId: m.id, date: today, sleepHours: 7.5, steps: 9000 } })
    await send({ message: 'hi', stream: false })
    expect(calls[0].body.messages[0].content).not.toContain('average sleep')
    await prisma.aiAssistant.create({ data: { key: 'clubhouse', name: 'Coach', systemPrompt: 'Prompt.', tiers: ['PREMIUM'], useMemberContext: true } })
    await send({ message: 'hi', stream: false })
    expect(calls[1].body.messages[0].content).toContain('average sleep 7.5 h')
  })

  it('is in the clubhouse nav', () => {
    expect(VIP_NAV.find((n) => n.href === '/assistant')).toBeTruthy()
  })
})

describe('store chat (Vita)', () => {
  const storeReq = () => storeChat.POST(req('/api/ai/chat', { body: { sessionId: `zz-sess-${Math.random()}`, messages: [{ role: 'assistant', content: 'Hi!' }, { role: 'user', content: 'What do you sell?' }] } }))

  it('with nothing configured in admin, falls back to the env Anthropic key and the original model', async () => {
    const prev = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'sk-ant-env-zz'
    calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: any) => {
        calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) })
        return new Response(JSON.stringify({ content: [{ type: 'text', text: 'We carry research peptides.' }], usage: { input_tokens: 50, output_tokens: 8 } }))
      }),
    )
    try {
      const res = await storeReq()
      expect(await res.json()).toEqual({ message: 'We carry research peptides.' })
      expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages')
      expect(calls[0].headers['x-api-key']).toBe('sk-ant-env-zz')
      expect(calls[0].body).toMatchObject({ model: 'claude-sonnet-4-6', max_tokens: 512 })
      expect(calls[0].body.system).toContain('You are Vita')
      expect(await prisma.aiUsage.count({ where: { assistantKey: 'store', totalTokens: 58 } })).toBe(1)
      expect((await (await storeChat.GET()).json()).enabled).toBe(true)
    } finally {
      process.env.ANTHROPIC_API_KEY = prev
    }
  })

  it('uses the admin provider once configured, and can be switched off', async () => {
    await configureOpenAi()
    stubOpenAi('From the admin model.', { prompt_tokens: 5, completion_tokens: 4 }, false)
    expect((await (await storeReq()).json()).message).toBe('From the admin model.')
    expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions')
    await prisma.aiAssistant.create({ data: { key: 'store', name: 'Vita', systemPrompt: 'p', enabled: false } })
    expect((await storeReq()).status).toBe(503)
    expect((await (await storeChat.GET()).json()).enabled).toBe(false)
  })

  it('with no admin provider and no env key: unavailable (503), widget hidden', async () => {
    const prev = process.env.ANTHROPIC_API_KEY
    delete process.env.ANTHROPIC_API_KEY
    try {
      expect((await storeReq()).status).toBe(503)
      expect((await (await storeChat.GET()).json()).enabled).toBe(false)
    } finally {
      if (prev !== undefined) process.env.ANTHROPIC_API_KEY = prev
    }
  })
})
