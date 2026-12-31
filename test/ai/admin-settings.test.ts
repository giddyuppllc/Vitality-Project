import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { makeUser, params, req, setSession } from '../helpers'
import { decryptSecret, encryptSecret, last4 } from '@/lib/ai/secret'
import * as providerRoute from '@/app/api/admin/ai/provider/route'
import * as testRoute from '@/app/api/admin/ai/provider/test/route'
import * as modelsRoute from '@/app/api/admin/ai/provider/models/route'
import * as assistantRoute from '@/app/api/admin/ai/assistants/[key]/route'
import * as allowanceRoute from '@/app/api/admin/ai/allowances/route'
import * as memberRoute from '@/app/api/admin/ai/members/[userId]/route'
import * as exportRoute from '@/app/api/admin/ai/usage/export/route'
import * as membersRoute from '@/app/api/admin/ai/members/route'
import { CLUBHOUSE_DEFAULT_PROMPT } from '@/lib/ai/config'

const KEY = 'sk-ant-zz-super-secret-key-WXYZ'

async function reset() {
  await prisma.aiProviderConfig.deleteMany()
  await prisma.aiAssistant.deleteMany()
  await prisma.aiTierAllowance.deleteMany()
  await prisma.aiMemberAllowance.deleteMany()
  await prisma.aiUsage.deleteMany()
}

let admin: Awaited<ReturnType<typeof makeUser>>
beforeEach(async () => {
  await reset()
  admin = await makeUser({ tag: 'ai-admin', role: 'ADMIN' })
  setSession({ id: admin.id, email: admin.email, role: 'ADMIN' })
})
afterEach(() => vi.unstubAllGlobals())

const put = (body: unknown) => providerRoute.PUT(req('/api/admin/ai/provider', { method: 'PUT', body }))

describe('key encryption', () => {
  it('round-trips with AES-256-GCM and refuses tampering', () => {
    const enc = encryptSecret(KEY)
    expect(enc.startsWith('v1:')).toBe(true)
    expect(enc).not.toContain(KEY)
    expect(encryptSecret(KEY)).not.toBe(enc) // random IV
    expect(decryptSecret(enc)).toBe(KEY)
    const parts = enc.split(':')
    const ct = Buffer.from(parts[3], 'base64')
    ct[0] ^= 1
    expect(decryptSecret([parts[0], parts[1], parts[2], ct.toString('base64')].join(':'))).toBeNull()
    expect(decryptSecret('garbage')).toBeNull()
    expect(last4(KEY)).toBe('WXYZ')
  })
  it('a key encrypted under another server secret is unreadable', () => {
    const enc = encryptSecret(KEY)
    const prev = process.env.NEXTAUTH_SECRET
    process.env.NEXTAUTH_SECRET = 'a-different-secret'
    try {
      expect(decryptSecret(enc)).toBeNull()
    } finally {
      process.env.NEXTAUTH_SECRET = prev
    }
  })
})

describe('admin provider settings', () => {
  it('non-admins are refused', async () => {
    const u = await makeUser({ tag: 'ai-cust', tier: 'PREMIUM' })
    setSession({ id: u.id, email: u.email })
    expect((await providerRoute.GET()).status).toBe(401)
    expect((await put({ provider: 'OPENAI', model: 'x', apiKey: KEY })).status).toBe(401)
    expect((await testRoute.POST(req('/api/admin/ai/provider/test', { body: {} }))).status).toBe(401)
  })

  it('every /api/admin/ai handler refuses members and signed-out users', async () => {
    const m = await makeUser({ tag: 'ai-gate', tier: 'PREMIUM' })
    const runs: [string, () => Promise<Response>][] = [
      ['GET provider', () => providerRoute.GET()],
      ['PUT provider', () => put({})],
      ['POST test', () => testRoute.POST(req('/x', { body: {} }))],
      ['POST models', () => modelsRoute.POST(req('/x', { body: {} }))],
      ['GET assistant', () => assistantRoute.GET(req('/x'), params({ key: 'store' }))],
      ['PUT assistant', () => assistantRoute.PUT(req('/x', { method: 'PUT', body: {} }), params({ key: 'store' }))],
      ['GET allowances', () => allowanceRoute.GET()],
      ['PUT allowances', () => allowanceRoute.PUT(req('/x', { method: 'PUT', body: {} }))],
      ['GET members', () => membersRoute.GET(req('/x?q=zz'))],
      ['GET member', () => memberRoute.GET(req('/x'), params({ userId: m.id }))],
      ['PUT member', () => memberRoute.PUT(req('/x', { method: 'PUT', body: {} }), params({ userId: m.id }))],
      ['DELETE member', () => memberRoute.DELETE(req('/x', { method: 'DELETE' }), params({ userId: m.id }))],
      ['GET export', () => exportRoute.GET(req('/x'))],
    ]
    for (const who of [null, m]) {
      setSession(who ? { id: who.id, email: who.email } : null)
      for (const [name, run] of runs) expect((await run()).status, name).toBe(401)
    }
  })

  it('stores the key encrypted, never returns it, and audits without it', async () => {
    const res = await put({ provider: 'ANTHROPIC', model: 'claude-x', apiKey: KEY, temperature: 0.5, maxOutputTokens: 800 })
    expect(res.status).toBe(200)
    const putText = await res.text()
    expect(putText).not.toContain(KEY)
    const row = await prisma.aiProviderConfig.findUniqueOrThrow({ where: { id: 'default' } })
    expect(row.apiKeyEnc).toBeTruthy()
    expect(row.apiKeyEnc).not.toContain(KEY)
    expect(decryptSecret(row.apiKeyEnc)).toBe(KEY)

    const get = await providerRoute.GET()
    const text = await get.text()
    expect(text).not.toContain(KEY)
    expect(text).not.toContain(row.apiKeyEnc!)
    const body = JSON.parse(text)
    expect(body.provider).toMatchObject({ provider: 'ANTHROPIC', model: 'claude-x', keySet: true, keyLast4: 'WXYZ', configured: true, temperature: 0.5, maxOutputTokens: 800 })
    expect(Object.keys(body.provider)).not.toContain('apiKey')
    expect(Object.keys(body.provider)).not.toContain('apiKeyEnc')

    const logs = await prisma.auditLog.findMany({ where: { userId: admin.id, action: { startsWith: 'ai.provider' } } })
    expect(logs.map((l) => l.action).sort()).toEqual(['ai.provider.key_replaced', 'ai.provider.update'])
    for (const l of logs) expect(JSON.stringify(l)).not.toContain(KEY)
  })

  it('saving without a key keeps it; clearKey removes it (audited); switching provider clears it', async () => {
    await put({ provider: 'ANTHROPIC', model: 'claude-x', apiKey: KEY })
    await put({ model: 'claude-y' })
    expect(decryptSecret((await prisma.aiProviderConfig.findUniqueOrThrow({ where: { id: 'default' } })).apiKeyEnc)).toBe(KEY)
    await put({ clearKey: true })
    expect((await prisma.aiProviderConfig.findUniqueOrThrow({ where: { id: 'default' } })).apiKeyEnc).toBeNull()
    expect(await prisma.auditLog.count({ where: { action: 'ai.provider.key_cleared' } })).toBe(1)

    await put({ provider: 'ANTHROPIC', model: 'claude-x', apiKey: KEY })
    await put({ provider: 'OPENAI_COMPATIBLE', baseUrl: 'https://api.x.ai/v1', model: 'grok' })
    const row = await prisma.aiProviderConfig.findUniqueOrThrow({ where: { id: 'default' } })
    expect(row.apiKeyEnc).toBeNull()
    expect(row.provider).toBe('OPENAI_COMPATIBLE')
  })

  it('validates input', async () => {
    expect((await put({ provider: 'NOPE', model: 'x' })).status).toBe(400)
    expect((await put({ provider: 'OPENAI_COMPATIBLE', model: 'x' })).status).toBe(400)
    expect((await put({ provider: 'OPENAI', baseUrl: 'ftp://x', model: 'x' })).status).toBe(400)
  })

  it('Test connection uses the stored key server-side and returns the mapped result', async () => {
    await put({ provider: 'OPENAI', model: 'gpt-x', apiKey: KEY })
    const seen: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init: any) => {
        seen.push(init.headers.authorization)
        return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 10, completion_tokens: 1 } }), { headers: { 'content-type': 'application/json' } })
      }),
    )
    const res = await testRoute.POST(req('/api/admin/ai/provider/test', { body: {} }))
    const text = await res.text()
    expect(JSON.parse(text)).toMatchObject({ ok: true, reply: 'OK', usage: { inputTokens: 10, outputTokens: 1 } })
    expect(text).not.toContain(KEY)
    expect(seen[0]).toBe(`Bearer ${KEY}`)

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: `bad key ${KEY}` } }), { status: 401 })))
    const bad = await (await testRoute.POST(req('/api/admin/ai/provider/test', { body: {} }))).text()
    expect(JSON.parse(bad)).toMatchObject({ ok: false, code: 'bad_key' })
    expect(bad).not.toContain(KEY)
  })

  it('Fetch models lists the provider models', async () => {
    await put({ provider: 'OPENAI', model: 'gpt-x', apiKey: KEY })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'gpt-b' }, { id: 'gpt-a' }] }))))
    const r = await (await modelsRoute.POST(req('/api/admin/ai/provider/models', { body: {} }))).json()
    expect(r).toEqual({ ok: true, models: ['gpt-a', 'gpt-b'] })
  })
})

describe('admin assistants + allowances', () => {
  it('edits an assistant, restores the default prompt, and refuses unknown keys', async () => {
    const r = await assistantRoute.PUT(req('/api/admin/ai/assistants/clubhouse', { method: 'PUT', body: { name: 'Coach K', systemPrompt: 'Custom prompt.', tiers: ['PREMIUM', 'BOGUS'], enabled: false, useMemberContext: true } }), params({ key: 'clubhouse' }))
    expect(r.status).toBe(200)
    const a = (await r.json()).assistant
    expect(a).toMatchObject({ name: 'Coach K', systemPrompt: 'Custom prompt.', tiers: ['PREMIUM'], enabled: false, useMemberContext: true, saved: true })
    const reset = await (await assistantRoute.PUT(req('/api/admin/ai/assistants/clubhouse', { method: 'PUT', body: { resetPrompt: true } }), params({ key: 'clubhouse' }))).json()
    expect(reset.assistant.systemPrompt).toBe(CLUBHOUSE_DEFAULT_PROMPT)
    expect(CLUBHOUSE_DEFAULT_PROMPT).toMatch(/research use only/i)
    expect(CLUBHOUSE_DEFAULT_PROMPT).toMatch(/never give dosing/i)
    expect((await assistantRoute.GET(req('/api/admin/ai/assistants/x'), params({ key: 'x' }))).status).toBe(404)
    expect(await prisma.auditLog.count({ where: { action: 'ai.assistant.update' } })).toBe(2)
  })

  it('tier allowances default to 0 / 200k / 2M and are editable', async () => {
    const d = await (await allowanceRoute.GET()).json()
    expect(d.tiers.CLUB.monthlyTokens).toBe(0)
    expect(d.tiers.PLUS.monthlyTokens).toBe(200_000)
    expect(d.tiers.PREMIUM.monthlyTokens).toBe(2_000_000)
    const r = await (await allowanceRoute.PUT(req('/api/admin/ai/allowances', { method: 'PUT', body: { tiers: { CLUB: { monthlyTokens: '5,000' }, PREMIUM: { unlimited: true } } } }))).json()
    expect(r.tiers.CLUB).toMatchObject({ monthlyTokens: 5000, saved: true })
    expect(r.tiers.PREMIUM).toMatchObject({ unlimited: true })
    expect((await allowanceRoute.PUT(req('/api/admin/ai/allowances', { method: 'PUT', body: { tiers: { PLUS: { monthlyTokens: -1 } } } }))).status).toBe(400)
  })

  it('member override: custom, extra, unlimited, remove', async () => {
    const m = await makeUser({ tag: 'ai-ovr', tier: 'PLUS' })
    const call = (body: unknown) => memberRoute.PUT(req(`/api/admin/ai/members/${m.id}`, { method: 'PUT', body }), params({ userId: m.id }))
    let d = await (await call({ customMonthly: 1000, addExtra: 500, note: 'trial' })).json()
    expect(d.allowance).toMatchObject({ limit: 1500, source: 'custom', extra: 500 })
    d = await (await call({ addExtra: 250 })).json()
    expect(d.allowance.limit).toBe(1750)
    d = await (await call({ unlimited: true })).json()
    expect(d.allowance).toMatchObject({ limit: null, remaining: null, source: 'unlimited' })
    d = await (await memberRoute.DELETE(req(`/api/admin/ai/members/${m.id}`, { method: 'DELETE' }), params({ userId: m.id }))).json()
    expect(d.allowance).toMatchObject({ limit: 200_000, source: 'tier' })
    expect(d.override).toBeNull()
  })

  it('exports the usage ledger as CSV (counts only)', async () => {
    const m = await makeUser({ tag: 'ai-csv', tier: 'PLUS' })
    await prisma.aiUsage.create({ data: { userId: m.id, assistantKey: 'clubhouse', provider: 'OpenAI', model: 'gpt-x', period: '2026-12', inputTokens: 10, outputTokens: 5, totalTokens: 15 } })
    const res = await exportRoute.GET(req('/api/admin/ai/usage/export'))
    expect(res.headers.get('content-type')).toContain('text/csv')
    const csv = await res.text()
    expect(csv.split('\n')[0]).toContain('totalTokens')
    expect(csv).toContain(m.email)
    expect(csv).toContain(',15,')
  })
})
