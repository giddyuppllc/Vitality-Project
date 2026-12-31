/**
 * LLM provider layer — plain fetch, no SDKs.
 *
 * One interface for every provider the owner can pick in admin → AI tools:
 *   ANTHROPIC          Messages API              (api.anthropic.com/v1/messages)
 *   OPENAI             Chat Completions          (api.openai.com/v1/chat/completions)
 *   GEMINI             generateContent           (generativelanguage.googleapis.com/v1beta)
 *   OPENAI_COMPATIBLE  Chat Completions at a custom base URL — xAI, OpenRouter,
 *                      Groq, Together, a local Ollama / LM Studio, …
 *
 * chat()        → full reply + token usage read from the provider's response
 * chatStream()  → same, streaming text deltas over SSE (falls back to a normal
 *                 response when a server ignores `stream`)
 * listModels()  → model ids, where the provider's API lists them
 *
 * Errors are AiError with a small fixed set of codes. The API key is never in
 * an error message (provider messages are redacted) and never logged.
 */

export const AI_PROVIDER_IDS = ['ANTHROPIC', 'OPENAI', 'GEMINI', 'OPENAI_COMPATIBLE'] as const
export type AiProviderId = (typeof AI_PROVIDER_IDS)[number]

export const AI_PROVIDERS: Record<AiProviderId, { label: string; defaultBaseUrl: string; keyRequired: boolean; hint: string }> = {
  ANTHROPIC: {
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com',
    keyRequired: true,
    hint: 'Key from console.anthropic.com. Model ids look like claude-sonnet-4-6.',
  },
  OPENAI: {
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyRequired: true,
    hint: 'Key from platform.openai.com. Model ids look like gpt-4.1-mini.',
  },
  GEMINI: {
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyRequired: true,
    hint: 'Key from aistudio.google.com. Model ids look like gemini-2.5-flash.',
  },
  OPENAI_COMPATIBLE: {
    label: 'OpenAI-compatible (custom URL)',
    defaultBaseUrl: '',
    keyRequired: false,
    hint: 'Any server that speaks the OpenAI Chat Completions format: xAI (https://api.x.ai/v1), OpenRouter (https://openrouter.ai/api/v1), Groq (https://api.groq.com/openai/v1), Together (https://api.together.xyz/v1), or a local Ollama (http://localhost:11434/v1) / LM Studio (http://localhost:1234/v1). Leave the key empty if the server does not need one.',
  },
}

export function isProviderId(v: unknown): v is AiProviderId {
  return typeof v === 'string' && (AI_PROVIDER_IDS as readonly string[]).includes(v)
}

export interface AiConnection {
  provider: AiProviderId
  apiKey: string | null
  baseUrl: string | null
  model: string
  timeoutMs?: number
}

export interface AiChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface AiChatRequest {
  messages: AiChatMessage[]
  system: string
  maxTokens: number
  temperature: number
}

export interface AiUsageCount {
  inputTokens: number
  outputTokens: number
  /** True when the provider reported no usage and the counts are estimates. */
  estimated: boolean
}

export interface AiChatResult {
  text: string
  usage: AiUsageCount
}

export type AiErrorCode =
  | 'not_configured'
  | 'bad_key'
  | 'model_not_found'
  | 'rate_limited'
  | 'provider_down'
  | 'timeout'
  | 'bad_request'
  | 'bad_response'

const ERROR_TEXT: Record<AiErrorCode, string> = {
  not_configured: 'The AI provider is not set up yet.',
  bad_key: 'The provider refused the API key (wrong, revoked, or without access).',
  model_not_found: 'The provider does not know that model id, or the key cannot use it.',
  rate_limited: 'The provider is rate limiting requests or the account is out of credit.',
  provider_down: 'The provider could not be reached or had an error.',
  timeout: 'The provider took too long to answer.',
  bad_request: 'The provider rejected the request.',
  bad_response: 'The provider sent a reply this site could not read.',
}

export class AiError extends Error {
  readonly code: AiErrorCode
  readonly status: number | null
  /** Provider's own message, redacted (never contains the key). */
  readonly detail: string | null
  constructor(code: AiErrorCode, detail: string | null = null, status: number | null = null) {
    super(ERROR_TEXT[code])
    this.name = 'AiError'
    this.code = code
    this.status = status
    this.detail = detail
  }
}

export function aiErrorText(code: AiErrorCode): string {
  return ERROR_TEXT[code]
}

/** ~4 characters per token — used for the pre-call allowance check and when a provider reports no usage. */
export function estimateTokens(text: string): number {
  return Math.ceil((text || '').length / 4)
}

const DEFAULT_TIMEOUT_MS = 60_000

// ─── helpers ────────────────────────────────────────────────────────────────

/** Removes the key itself and anything shaped like an API key from a provider message. */
export function redact(text: string, apiKey: string | null): string {
  let t = text
  if (apiKey && apiKey.length >= 4) t = t.split(apiKey).join('[redacted]')
  t = t.replace(/\b(sk|xai|gsk|pk|rk|AIza)[-_A-Za-z0-9*]{6,}/g, '[redacted]')
  return t.slice(0, 300)
}

function trimBase(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function resolveBaseUrl(conn: Pick<AiConnection, 'provider' | 'baseUrl'>): string {
  const custom = conn.baseUrl?.trim()
  if (custom) {
    let b = trimBase(custom)
    // People paste the full endpoint; keep only the base.
    b = b.replace(/\/chat\/completions$/, '').replace(/\/v1\/messages$/, '')
    return b
  }
  return AI_PROVIDERS[conn.provider].defaultBaseUrl
}

export function validBaseUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * Providers want user first and roles alternating: drop leading assistant
 * turns (e.g. a greeting bubble) and merge consecutive same-role turns.
 */
export function normalizeMessages(messages: AiChatMessage[]): AiChatMessage[] {
  const out: AiChatMessage[] = []
  for (const m of messages) {
    const content = String(m.content ?? '').trim()
    if (!content || (m.role !== 'user' && m.role !== 'assistant')) continue
    if (out.length === 0 && m.role === 'assistant') continue
    const last = out[out.length - 1]
    if (last && last.role === m.role) last.content = `${last.content}\n\n${content}`
    else out.push({ role: m.role, content })
  }
  return out
}

function geminiModel(model: string): string {
  return model.trim().replace(/^models\//, '')
}

interface Built {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

function build(conn: AiConnection, req: AiChatRequest, stream: boolean, withTemperature = true): Built {
  const base = resolveBaseUrl(conn)
  const messages = normalizeMessages(req.messages)
  const key = conn.apiKey?.trim() || ''
  switch (conn.provider) {
    case 'ANTHROPIC':
      return {
        url: `${base}/v1/messages`,
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: {
          model: conn.model,
          max_tokens: req.maxTokens,
          ...(req.system ? { system: req.system } : {}),
          messages,
          ...(withTemperature ? { temperature: req.temperature } : {}),
          ...(stream ? { stream: true } : {}),
        },
      }
    case 'GEMINI': {
      const m = encodeURIComponent(geminiModel(conn.model))
      return {
        url: stream ? `${base}/models/${m}:streamGenerateContent?alt=sse` : `${base}/models/${m}:generateContent`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: {
          ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
          contents: messages.map((x) => ({ role: x.role === 'assistant' ? 'model' : 'user', parts: [{ text: x.content }] })),
          generationConfig: { maxOutputTokens: req.maxTokens, ...(withTemperature ? { temperature: req.temperature } : {}) },
        },
      }
    }
    case 'OPENAI':
    case 'OPENAI_COMPATIBLE': {
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      if (key) headers.authorization = `Bearer ${key}`
      const all = req.system ? [{ role: 'system', content: req.system }, ...messages] : messages
      return {
        url: `${base}/chat/completions`,
        headers,
        body: {
          model: conn.model,
          messages: all,
          // OpenAI's current models take max_completion_tokens; compatible servers still use max_tokens.
          ...(conn.provider === 'OPENAI' ? { max_completion_tokens: req.maxTokens } : { max_tokens: req.maxTokens }),
          ...(withTemperature ? { temperature: req.temperature } : {}),
          ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
        },
      }
    }
  }
}

function providerMessage(raw: string): string {
  try {
    const j = JSON.parse(raw) as Record<string, unknown>
    const e = (Array.isArray(j) ? (j[0] as Record<string, unknown>)?.error : j.error) as Record<string, unknown> | string | undefined
    if (typeof e === 'string') return e
    if (e && typeof e.message === 'string') return e.message
    if (typeof j.message === 'string') return j.message
  } catch {
    // not JSON
  }
  return raw
}

export function mapHttpError(status: number, rawBody: string, apiKey: string | null): AiError {
  const msg = redact(providerMessage(rawBody || ''), apiKey)
  const low = msg.toLowerCase()
  if (status === 401 || status === 403) return new AiError('bad_key', msg, status)
  if (status === 429) return new AiError('rate_limited', msg, status)
  if (status === 404) return new AiError('model_not_found', msg, status)
  if (status === 408) return new AiError('timeout', msg, status)
  if (status >= 500) return new AiError('provider_down', msg, status)
  if (status === 400 || status === 422) {
    if (/api key|api_key|apikey|unauthori[sz]ed|authentication/.test(low)) return new AiError('bad_key', msg, status)
    if (/model/.test(low) && /(not found|does not exist|invalid|unknown|not supported|no such|decommissioned)/.test(low)) {
      return new AiError('model_not_found', msg, status)
    }
  }
  return new AiError('bad_request', msg, status)
}

async function open(url: string, init: RequestInit, timeoutMs: number): Promise<{ res: Response; done: () => void; signal: AbortSignal }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const done = () => clearTimeout(timer)
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    return { res, done, signal: ctrl.signal }
  } catch (e) {
    done()
    if (ctrl.signal.aborted) throw new AiError('timeout')
    throw new AiError('provider_down', e instanceof Error ? e.message.slice(0, 200) : null)
  }
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null
}

/** Text + usage from a non-streamed response body. */
export function parseResponse(provider: AiProviderId, j: Record<string, any>): { text: string; input: number | null; output: number | null } {
  switch (provider) {
    case 'ANTHROPIC': {
      const text = Array.isArray(j.content) ? j.content.filter((b: any) => b?.type === 'text').map((b: any) => String(b.text ?? '')).join('') : ''
      return { text, input: num(j.usage?.input_tokens), output: num(j.usage?.output_tokens) }
    }
    case 'GEMINI': {
      const parts = j.candidates?.[0]?.content?.parts
      const text = Array.isArray(parts) ? parts.filter((p: any) => !p?.thought).map((p: any) => String(p?.text ?? '')).join('') : ''
      const u = j.usageMetadata ?? {}
      const out = num(u.candidatesTokenCount)
      const thoughts = num(u.thoughtsTokenCount) ?? 0
      return { text, input: num(u.promptTokenCount), output: out === null ? null : out + thoughts }
    }
    default: {
      const c = j.choices?.[0]
      const text = typeof c?.message?.content === 'string' ? c.message.content : typeof c?.text === 'string' ? c.text : ''
      return { text, input: num(j.usage?.prompt_tokens), output: num(j.usage?.completion_tokens) }
    }
  }
}

function finish(req: AiChatRequest, text: string, input: number | null, output: number | null): AiChatResult {
  const estimated = input === null || output === null
  const promptText = req.system + req.messages.map((m) => m.content).join('\n')
  return {
    text,
    usage: {
      inputTokens: input ?? estimateTokens(promptText),
      outputTokens: output ?? estimateTokens(text),
      estimated,
    },
  }
}

function checkConn(conn: AiConnection) {
  if (!conn.model?.trim()) throw new AiError('not_configured', 'No model is set.')
  if (AI_PROVIDERS[conn.provider].keyRequired && !conn.apiKey?.trim()) throw new AiError('not_configured', 'No API key is set.')
  if (conn.provider === 'OPENAI_COMPATIBLE' && !conn.baseUrl?.trim()) throw new AiError('not_configured', 'No base URL is set.')
  const base = resolveBaseUrl(conn)
  if (!validBaseUrl(base)) throw new AiError('not_configured', 'The base URL is not a valid http(s) address.')
}

/** POST once; on a 400 that names `temperature` (some models only take the default) retry once without it. */
async function post(conn: AiConnection, req: AiChatRequest, stream: boolean) {
  checkConn(conn)
  const timeoutMs = conn.timeoutMs ?? DEFAULT_TIMEOUT_MS
  for (const withTemperature of [true, false]) {
    const b = build(conn, req, stream, withTemperature)
    const o = await open(b.url, { method: 'POST', headers: b.headers, body: JSON.stringify(b.body) }, timeoutMs)
    if (o.res.ok) return o
    const raw = await o.res.text().catch(() => '')
    o.done()
    if (withTemperature && o.res.status === 400 && /temperature/i.test(raw)) continue
    throw mapHttpError(o.res.status, raw, conn.apiKey)
  }
  throw new AiError('bad_request')
}

// ─── public API ─────────────────────────────────────────────────────────────

export async function chat(conn: AiConnection, req: AiChatRequest): Promise<AiChatResult> {
  const o = await post(conn, req, false)
  try {
    const j = (await o.res.json().catch(() => null)) as Record<string, any> | null
    if (!j || typeof j !== 'object') throw new AiError('bad_response')
    const p = parseResponse(conn.provider, j)
    return finish(req, p.text, p.input, p.output)
  } catch (e) {
    if (e instanceof AiError) throw e
    if (o.signal.aborted) throw new AiError('timeout')
    throw new AiError('bad_response')
  } finally {
    o.done()
  }
}

/** The `data:` payloads of an SSE body, one string per event. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let data: string[] = []
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '')
        buf = buf.slice(i + 1)
        if (line === '') {
          if (data.length) yield data.join('\n')
          data = []
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''))
        }
      }
    }
    const tail = buf.replace(/\r$/, '')
    if (tail.startsWith('data:')) data.push(tail.slice(5).replace(/^ /, ''))
    if (data.length) yield data.join('\n')
  } finally {
    reader.releaseLock()
  }
}

/** One parsed stream event → text delta and/or usage numbers. */
export function parseStreamEvent(provider: AiProviderId, j: Record<string, any>): { delta?: string; input?: number; output?: number; error?: string } {
  switch (provider) {
    case 'ANTHROPIC': {
      if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') return { delta: String(j.delta.text ?? '') }
      if (j.type === 'message_start') return { input: num(j.message?.usage?.input_tokens) ?? undefined, output: num(j.message?.usage?.output_tokens) ?? undefined }
      if (j.type === 'message_delta') return { output: num(j.usage?.output_tokens) ?? undefined, input: num(j.usage?.input_tokens) ?? undefined }
      if (j.type === 'error') return { error: String(j.error?.message ?? 'stream error') }
      return {}
    }
    case 'GEMINI': {
      const p = parseResponse('GEMINI', j)
      return { delta: p.text || undefined, input: p.input ?? undefined, output: p.output ?? undefined }
    }
    default: {
      const delta = j.choices?.[0]?.delta?.content
      return {
        delta: typeof delta === 'string' && delta ? delta : undefined,
        input: num(j.usage?.prompt_tokens) ?? undefined,
        output: num(j.usage?.completion_tokens) ?? undefined,
        error: j.error ? String(j.error?.message ?? j.error) : undefined,
      }
    }
  }
}

/**
 * Streamed chat: `onDelta` gets each piece of text as it arrives; resolves
 * with the full text and usage. A server that answers with plain JSON (it
 * ignored `stream`) is read as a normal response.
 */
export async function chatStream(conn: AiConnection, req: AiChatRequest, onDelta: (text: string) => void): Promise<AiChatResult> {
  const o = await post(conn, req, true)
  try {
    const type = o.res.headers.get('content-type') || ''
    if (!type.includes('text/event-stream') || !o.res.body) {
      const j = (await o.res.json().catch(() => null)) as Record<string, any> | null
      if (!j || typeof j !== 'object') throw new AiError('bad_response')
      const p = parseResponse(conn.provider, j)
      if (p.text) onDelta(p.text)
      return finish(req, p.text, p.input, p.output)
    }
    let text = ''
    let input: number | null = null
    let output: number | null = null
    for await (const data of sseData(o.res.body)) {
      if (data === '[DONE]') break
      let j: Record<string, any>
      try {
        j = JSON.parse(data)
      } catch {
        continue
      }
      const ev = parseStreamEvent(conn.provider, j)
      if (ev.error) throw new AiError('provider_down', redact(ev.error, conn.apiKey))
      if (ev.delta) {
        text += ev.delta
        onDelta(ev.delta)
      }
      if (ev.input !== undefined) input = ev.input
      if (ev.output !== undefined) output = ev.output
    }
    return finish(req, text, input, output)
  } catch (e) {
    if (e instanceof AiError) throw e
    if (o.signal.aborted) throw new AiError('timeout')
    throw new AiError('bad_response')
  } finally {
    o.done()
  }
}

/** Model ids the provider lists for this key (sorted). */
export async function listModels(conn: Omit<AiConnection, 'model'>): Promise<string[]> {
  checkConn({ ...conn, model: 'list' })
  const base = resolveBaseUrl(conn)
  const key = conn.apiKey?.trim() || ''
  const timeoutMs = Math.min(conn.timeoutMs ?? DEFAULT_TIMEOUT_MS, 20_000)
  let url: string
  const headers: Record<string, string> = {}
  if (conn.provider === 'ANTHROPIC') {
    url = `${base}/v1/models?limit=1000`
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
  } else if (conn.provider === 'GEMINI') {
    url = `${base}/models?pageSize=1000`
    headers['x-goog-api-key'] = key
  } else {
    url = `${base}/models`
    if (key) headers.authorization = `Bearer ${key}`
  }
  const o = await open(url, { method: 'GET', headers }, timeoutMs)
  try {
    if (!o.res.ok) {
      const raw = await o.res.text().catch(() => '')
      if (o.res.status === 404) throw new AiError('bad_request', 'This server does not list its models. Type the model id instead.', 404)
      throw mapHttpError(o.res.status, raw, conn.apiKey)
    }
    const j = (await o.res.json().catch(() => null)) as Record<string, any> | null
    if (!j) throw new AiError('bad_response')
    let ids: string[] = []
    if (conn.provider === 'GEMINI') {
      ids = (Array.isArray(j.models) ? j.models : [])
        .filter((m: any) => !Array.isArray(m?.supportedGenerationMethods) || m.supportedGenerationMethods.includes('generateContent'))
        .map((m: any) => geminiModel(String(m?.name ?? '')))
    } else {
      const list = Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : []
      ids = list.map((m: any) => String(m?.id ?? m?.name ?? ''))
    }
    return [...new Set(ids.filter(Boolean))].sort()
  } finally {
    o.done()
  }
}
