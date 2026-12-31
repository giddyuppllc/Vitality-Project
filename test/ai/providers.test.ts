import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiError, chat, chatStream, listModels, mapHttpError, normalizeMessages, redact, type AiConnection } from '@/lib/ai/providers'

/** Every provider adapter, against a mocked fetch: request shape, text + usage parsing, streaming, errors. */

type Call = { url: string; init: RequestInit & { headers: Record<string, string> }; body: any }
let calls: Call[] = []

function mockFetch(...responses: (Response | (() => Response) | Error)[]) {
  calls = []
  const queue = [...responses]
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      calls.push({ url: String(url), init, body: init?.body ? JSON.parse(init.body) : null })
      const next = queue.shift()
      if (!next) throw new Error('unexpected fetch')
      if (next instanceof Error) throw next
      return typeof next === 'function' ? next() : next
    }),
  )
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const sse = (events: unknown[]) =>
  new Response(events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })

const KEY = 'sk-test-abcdefghijklmnop-1234'
const req = { system: 'Be brief.', messages: [{ role: 'assistant' as const, content: 'Hi!' }, { role: 'user' as const, content: 'Hello' }], maxTokens: 100, temperature: 0.3 }

afterEach(() => vi.unstubAllGlobals())

describe('Anthropic', () => {
  const conn: AiConnection = { provider: 'ANTHROPIC', apiKey: KEY, baseUrl: null, model: 'claude-x' }
  it('sends the Messages API shape and reads text + usage', async () => {
    mockFetch(json({ content: [{ type: 'text', text: 'Hey ' }, { type: 'text', text: 'there' }], usage: { input_tokens: 12, output_tokens: 3 } }))
    const r = await chat(conn, req)
    expect(r).toEqual({ text: 'Hey there', usage: { inputTokens: 12, outputTokens: 3, estimated: false } })
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages')
    expect(calls[0].init.headers['x-api-key']).toBe(KEY)
    expect(calls[0].init.headers['anthropic-version']).toBe('2023-06-01')
    expect(calls[0].body).toMatchObject({ model: 'claude-x', max_tokens: 100, system: 'Be brief.', temperature: 0.3 })
    // The leading assistant greeting is dropped (providers want user first).
    expect(calls[0].body.messages).toEqual([{ role: 'user', content: 'Hello' }])
  })
  it('streams deltas and reads usage from message_start / message_delta', async () => {
    mockFetch(
      sse([
        { type: 'message_start', message: { usage: { input_tokens: 20, output_tokens: 1 } } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'A' } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'B' } },
        { type: 'message_delta', usage: { output_tokens: 7 } },
        { type: 'message_stop' },
      ]),
    )
    const deltas: string[] = []
    const r = await chatStream(conn, req, (t) => deltas.push(t))
    expect(deltas).toEqual(['A', 'B'])
    expect(r).toEqual({ text: 'AB', usage: { inputTokens: 20, outputTokens: 7, estimated: false } })
    expect(calls[0].body.stream).toBe(true)
  })
  it('lists models', async () => {
    mockFetch(json({ data: [{ id: 'b-model' }, { id: 'a-model' }] }))
    expect(await listModels(conn)).toEqual(['a-model', 'b-model'])
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/models?limit=1000')
  })
})

describe('OpenAI', () => {
  const conn: AiConnection = { provider: 'OPENAI', apiKey: KEY, baseUrl: null, model: 'gpt-x' }
  it('sends Chat Completions with a system message and reads text + usage', async () => {
    mockFetch(json({ choices: [{ message: { content: 'Yo' } }], usage: { prompt_tokens: 9, completion_tokens: 2 } }))
    const r = await chat(conn, req)
    expect(r).toEqual({ text: 'Yo', usage: { inputTokens: 9, outputTokens: 2, estimated: false } })
    expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions')
    expect(calls[0].init.headers.authorization).toBe(`Bearer ${KEY}`)
    expect(calls[0].body.messages[0]).toEqual({ role: 'system', content: 'Be brief.' })
    expect(calls[0].body.max_completion_tokens).toBe(100)
    expect(calls[0].body.max_tokens).toBeUndefined()
  })
  it('streams and reads the final usage chunk', async () => {
    mockFetch(
      sse([
        { choices: [{ delta: { content: 'He' } }] },
        { choices: [{ delta: { content: 'llo' } }] },
        { choices: [], usage: { prompt_tokens: 30, completion_tokens: 4 } },
        '[DONE]',
      ]),
    )
    const deltas: string[] = []
    const r = await chatStream(conn, req, (t) => deltas.push(t))
    expect(deltas.join('')).toBe('Hello')
    expect(r.usage).toEqual({ inputTokens: 30, outputTokens: 4, estimated: false })
    expect(calls[0].body.stream_options).toEqual({ include_usage: true })
  })
  it('retries once without temperature when the model rejects it', async () => {
    mockFetch(json({ error: { message: "Unsupported value: 'temperature' does not support 0.3" } }, 400), json({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
    const r = await chat(conn, req)
    expect(r.text).toBe('ok')
    expect(calls).toHaveLength(2)
    expect(calls[0].body.temperature).toBe(0.3)
    expect(calls[1].body.temperature).toBeUndefined()
  })
})

describe('Gemini', () => {
  const conn: AiConnection = { provider: 'GEMINI', apiKey: KEY, baseUrl: null, model: 'models/gemini-x' }
  it('sends generateContent and reads text + usageMetadata', async () => {
    mockFetch(json({ candidates: [{ content: { parts: [{ text: 'Hi ' }, { text: 'you' }] } }], usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 5 } }))
    const r = await chat(conn, { ...req, messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }] })
    expect(r).toEqual({ text: 'Hi you', usage: { inputTokens: 15, outputTokens: 5, estimated: false } })
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent')
    expect(calls[0].init.headers['x-goog-api-key']).toBe(KEY)
    expect(calls[0].url).not.toContain(KEY)
    expect(calls[0].body.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] })
    expect(calls[0].body.contents.map((c: any) => c.role)).toEqual(['user', 'model', 'user'])
    expect(calls[0].body.generationConfig).toEqual({ maxOutputTokens: 100, temperature: 0.3 })
  })
  it('streams over alt=sse', async () => {
    mockFetch(
      sse([
        { candidates: [{ content: { parts: [{ text: 'X' }] } }], usageMetadata: { promptTokenCount: 4 } },
        { candidates: [{ content: { parts: [{ text: 'Y' }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2 } },
      ]),
    )
    const r = await chatStream(conn, req, () => {})
    expect(r).toEqual({ text: 'XY', usage: { inputTokens: 4, outputTokens: 2, estimated: false } })
    expect(calls[0].url).toContain(':streamGenerateContent?alt=sse')
  })
  it('lists generateContent models without the models/ prefix', async () => {
    mockFetch(json({ models: [{ name: 'models/gemini-a', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }] }))
    expect(await listModels(conn)).toEqual(['gemini-a'])
  })
})

describe('OpenAI-compatible', () => {
  const conn: AiConnection = { provider: 'OPENAI_COMPATIBLE', apiKey: null, baseUrl: 'http://localhost:11434/v1/', model: 'llama3' }
  it('posts to the custom base URL with max_tokens and no auth header when there is no key', async () => {
    mockFetch(json({ choices: [{ message: { content: 'local' } }], usage: { prompt_tokens: 5, completion_tokens: 1 } }))
    const r = await chat(conn, req)
    expect(r.text).toBe('local')
    expect(calls[0].url).toBe('http://localhost:11434/v1/chat/completions')
    expect(calls[0].init.headers.authorization).toBeUndefined()
    expect(calls[0].body.max_tokens).toBe(100)
  })
  it('accepts a pasted full endpoint URL', async () => {
    mockFetch(json({ choices: [{ message: { content: 'x' } }] }))
    await chat({ ...conn, baseUrl: 'https://api.x.ai/v1/chat/completions', apiKey: 'xai-abcdefgh' }, req)
    expect(calls[0].url).toBe('https://api.x.ai/v1/chat/completions')
  })
  it('estimates usage when the server reports none', async () => {
    mockFetch(json({ choices: [{ message: { content: '12345678' } }] }))
    const r = await chat(conn, req)
    expect(r.usage.estimated).toBe(true)
    expect(r.usage.outputTokens).toBe(2)
    expect(r.usage.inputTokens).toBeGreaterThan(0)
  })
  it('reads plain JSON when the server ignores stream', async () => {
    mockFetch(json({ choices: [{ message: { content: 'whole' } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }))
    const deltas: string[] = []
    const r = await chatStream(conn, req, (t) => deltas.push(t))
    expect(deltas).toEqual(['whole'])
    expect(r.usage.estimated).toBe(false)
  })
  it('requires a base URL', async () => {
    await expect(chat({ ...conn, baseUrl: null }, req)).rejects.toMatchObject({ code: 'not_configured' })
  })
})

describe('errors', () => {
  const conn: AiConnection = { provider: 'OPENAI', apiKey: KEY, baseUrl: null, model: 'gpt-x' }
  it.each([
    [401, { error: { message: 'Incorrect API key provided' } }, 'bad_key'],
    [404, { error: { message: 'The model gpt-x does not exist' } }, 'model_not_found'],
    [429, { error: { message: 'Rate limit reached' } }, 'rate_limited'],
    [503, { error: { message: 'overloaded' } }, 'provider_down'],
    [400, { error: { message: 'API key not valid. Please pass a valid API key.' } }, 'bad_key'],
    [400, { error: { message: 'model "x" not found' } }, 'model_not_found'],
    [400, { error: { message: 'messages: field required' } }, 'bad_request'],
  ])('HTTP %i → %s', async (status, body, code) => {
    mockFetch(json(body, status as number))
    await expect(chat(conn, req)).rejects.toMatchObject({ code })
  })
  it('a network failure is provider_down', async () => {
    mockFetch(new TypeError('fetch failed'))
    await expect(chat(conn, req)).rejects.toMatchObject({ code: 'provider_down' })
  })
  it('a slow provider times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_u: string, init: any) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))),
    )
    await expect(chat({ ...conn, timeoutMs: 20 }, req)).rejects.toMatchObject({ code: 'timeout' })
  })
  it('never puts the key in an error', async () => {
    mockFetch(json({ error: { message: `Incorrect API key provided: ${KEY}` } }, 401))
    const e = (await chat(conn, req).catch((x) => x)) as AiError
    expect(e).toBeInstanceOf(AiError)
    expect(`${e.message} ${e.detail}`).not.toContain(KEY)
    expect(redact('key sk-proj-ABCDEFGHIJ leaked', null)).toBe('key [redacted] leaked')
    expect(mapHttpError(401, '', null).code).toBe('bad_key')
  })
  it('refuses a missing key for providers that need one', async () => {
    await expect(chat({ ...conn, apiKey: null }, req)).rejects.toMatchObject({ code: 'not_configured' })
  })
})

describe('normalizeMessages', () => {
  it('drops leading assistant turns, blanks and merges consecutive roles', () => {
    expect(
      normalizeMessages([
        { role: 'assistant', content: 'hello' },
        { role: 'user', content: 'a' },
        { role: 'user', content: 'b' },
        { role: 'assistant', content: ' ' },
        { role: 'assistant', content: 'c' },
      ]),
    ).toEqual([
      { role: 'user', content: 'a\n\nb' },
      { role: 'assistant', content: 'c' },
    ])
  })
})
