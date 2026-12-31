import type { AiAssistant, AiProviderConfig } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { AI_PROVIDERS, isProviderId, validBaseUrl, resolveBaseUrl, type AiConnection, type AiProviderId } from './providers'
import { decryptSecret, encryptSecret, last4 } from './secret'

/**
 * AI tools settings (admin → AI tools). Server-only: the plain API key is
 * read here, handed to the provider layer for one call, and never returned.
 */

export const PROVIDER_ROW_ID = 'default'

// ─── provider ───────────────────────────────────────────────────────────────

/** What the admin page may see — never the key. */
export interface ProviderSettingsView {
  provider: AiProviderId
  baseUrl: string
  model: string
  temperature: number
  maxOutputTokens: number
  timeoutMs: number
  inputPricePerM: number | null
  outputPricePerM: number | null
  keySet: boolean
  keyLast4: string | null
  /** false when a key is stored but cannot be decrypted (server secret changed). */
  keyReadable: boolean
  configured: boolean
  updatedAt: string | null
}

export const PROVIDER_DEFAULTS = {
  provider: 'ANTHROPIC' as AiProviderId,
  baseUrl: '',
  model: '',
  temperature: 0.7,
  maxOutputTokens: 1024,
  timeoutMs: 60_000,
}

export const LIMITS = {
  maxOutputTokens: { min: 16, max: 64_000 },
  temperature: { min: 0, max: 2 },
  timeoutMs: { min: 5_000, max: 300_000 },
  systemPrompt: 20_000,
  name: 60,
  greeting: 1_000,
  model: 200,
  key: 1_000,
}

export async function getProviderRow(): Promise<AiProviderConfig | null> {
  return prisma.aiProviderConfig.findUnique({ where: { id: PROVIDER_ROW_ID } })
}

function isConfigured(row: AiProviderConfig | null, key: string | null): boolean {
  if (!row || !isProviderId(row.provider) || !row.model.trim()) return false
  if (AI_PROVIDERS[row.provider].keyRequired && !key) return false
  if (row.provider === 'OPENAI_COMPATIBLE' && !row.baseUrl?.trim()) return false
  return true
}

export function providerView(row: AiProviderConfig | null): ProviderSettingsView {
  const key = decryptSecret(row?.apiKeyEnc)
  return {
    provider: row && isProviderId(row.provider) ? row.provider : PROVIDER_DEFAULTS.provider,
    baseUrl: row?.baseUrl ?? '',
    model: row?.model ?? '',
    temperature: row?.temperature ?? PROVIDER_DEFAULTS.temperature,
    maxOutputTokens: row?.maxOutputTokens ?? PROVIDER_DEFAULTS.maxOutputTokens,
    timeoutMs: row?.timeoutMs ?? PROVIDER_DEFAULTS.timeoutMs,
    inputPricePerM: row?.inputPricePerM ?? null,
    outputPricePerM: row?.outputPricePerM ?? null,
    keySet: !!row?.apiKeyEnc,
    keyLast4: row?.apiKeyEnc ? row.apiKeyLast4 || null : null,
    keyReadable: !row?.apiKeyEnc || !!key,
    configured: isConfigured(row, key),
    updatedAt: row?.updatedAt?.toISOString() ?? null,
  }
}

export interface ProviderInput {
  provider?: unknown
  baseUrl?: unknown
  model?: unknown
  temperature?: unknown
  maxOutputTokens?: unknown
  timeoutMs?: unknown
  inputPricePerM?: unknown
  outputPricePerM?: unknown
  /** A new key replaces the stored one. Absent / empty = keep. */
  apiKey?: unknown
  clearKey?: unknown
}

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : Number.NaN
  if (!Number.isFinite(n)) return fallback
  return Math.min(hi, Math.max(lo, n))
}

function priceOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 && n < 100_000 ? n : null
}

/** Parse + validate admin input into the columns to write. Returns an error string on bad input. */
export function parseProviderInput(
  input: ProviderInput,
  current: ProviderSettingsView,
): { ok: true; data: Omit<AiProviderConfig, 'id' | 'createdAt' | 'updatedAt' | 'apiKeyEnc' | 'apiKeyLast4' | 'updatedBy'>; key: string | null; clearKey: boolean } | { ok: false; error: string } {
  const provider = input.provider === undefined ? current.provider : input.provider
  if (!isProviderId(provider)) return { ok: false, error: 'Pick a provider.' }
  const baseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : input.baseUrl === undefined ? current.baseUrl : ''
  if (baseUrl && !validBaseUrl(baseUrl)) return { ok: false, error: 'The base URL must start with https:// or http://' }
  if (provider === 'OPENAI_COMPATIBLE' && !baseUrl) return { ok: false, error: 'An OpenAI-compatible provider needs a base URL.' }
  const model = typeof input.model === 'string' ? input.model.trim() : current.model
  if (model.length > LIMITS.model) return { ok: false, error: 'The model id is too long.' }
  const key = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  if (key.length > LIMITS.key) return { ok: false, error: 'That API key is too long.' }
  if (/\s/.test(key)) return { ok: false, error: 'The API key cannot contain spaces.' }
  return {
    ok: true,
    data: {
      provider,
      baseUrl: baseUrl || null,
      model,
      temperature: clampNum(input.temperature, LIMITS.temperature.min, LIMITS.temperature.max, current.temperature),
      maxOutputTokens: Math.round(clampNum(input.maxOutputTokens, LIMITS.maxOutputTokens.min, LIMITS.maxOutputTokens.max, current.maxOutputTokens)),
      timeoutMs: Math.round(clampNum(input.timeoutMs, LIMITS.timeoutMs.min, LIMITS.timeoutMs.max, current.timeoutMs)),
      inputPricePerM: input.inputPricePerM === undefined ? current.inputPricePerM : priceOrNull(input.inputPricePerM),
      outputPricePerM: input.outputPricePerM === undefined ? current.outputPricePerM : priceOrNull(input.outputPricePerM),
    },
    key: key || null,
    clearKey: input.clearKey === true,
  }
}

/** Save; returns what happened to the key ('replaced' | 'cleared' | null) for the audit log (never the key). */
export async function saveProvider(input: ProviderInput, adminId: string): Promise<{ ok: true; view: ProviderSettingsView; keyChange: 'replaced' | 'cleared' | null } | { ok: false; error: string }> {
  const row = await getProviderRow()
  const parsed = parseProviderInput(input, providerView(row))
  if (!parsed.ok) return parsed
  // A key is never sent to a provider or address it was not entered for:
  // switching either without typing a new key clears the stored one.
  const targetChanged = !!row && (parsed.data.provider !== row.provider || (parsed.data.baseUrl ?? null) !== (row.baseUrl ?? null))
  if (targetChanged && !parsed.key) parsed.clearKey = true
  const keyCols = parsed.key
    ? { apiKeyEnc: encryptSecret(parsed.key), apiKeyLast4: last4(parsed.key) }
    : parsed.clearKey
      ? { apiKeyEnc: null, apiKeyLast4: null }
      : {}
  const saved = await prisma.aiProviderConfig.upsert({
    where: { id: PROVIDER_ROW_ID },
    create: { id: PROVIDER_ROW_ID, ...parsed.data, ...keyCols, updatedBy: adminId },
    update: { ...parsed.data, ...keyCols, updatedBy: adminId },
  })
  return { ok: true, view: providerView(saved), keyChange: parsed.key ? 'replaced' : parsed.clearKey && row?.apiKeyEnc ? 'cleared' : null }
}

/**
 * A connection for an admin "Test" / "Fetch models" click: the form's
 * (possibly unsaved) values, with the stored key unless a new one was typed.
 */
export async function draftConnection(input: ProviderInput): Promise<{ ok: true; conn: AiConnection } | { ok: false; error: string }> {
  const row = await getProviderRow()
  const parsed = parseProviderInput(input, providerView(row))
  if (!parsed.ok) return parsed
  // The stored key is only sent to the provider + address it was saved for.
  const sameTarget = parsed.data.provider === row?.provider && (parsed.data.baseUrl ?? null) === (row?.baseUrl ?? null)
  const stored = sameTarget ? decryptSecret(row?.apiKeyEnc) : null
  return {
    ok: true,
    conn: {
      provider: parsed.data.provider as AiProviderId,
      apiKey: parsed.key ?? (parsed.clearKey ? null : stored),
      baseUrl: parsed.data.baseUrl,
      model: parsed.data.model,
      timeoutMs: parsed.data.timeoutMs,
    },
  }
}

export interface LiveProvider {
  conn: AiConnection
  temperature: number
  maxOutputTokens: number
  inputPricePerM: number | null
  outputPricePerM: number | null
}

/** The saved, usable provider — or null when the admin has not finished setting one up. */
export async function loadProvider(): Promise<LiveProvider | null> {
  const row = await getProviderRow()
  const key = decryptSecret(row?.apiKeyEnc)
  if (!row || !isConfigured(row, key)) return null
  return {
    conn: { provider: row.provider as AiProviderId, apiKey: key, baseUrl: row.baseUrl, model: row.model, timeoutMs: row.timeoutMs },
    temperature: row.temperature,
    maxOutputTokens: row.maxOutputTokens,
    inputPricePerM: row.inputPricePerM,
    outputPricePerM: row.outputPricePerM,
  }
}

export function providerLabel(conn: Pick<AiConnection, 'provider' | 'baseUrl'>): string {
  if (conn.provider !== 'OPENAI_COMPATIBLE') return AI_PROVIDERS[conn.provider].label
  try {
    return new URL(resolveBaseUrl(conn)).host
  } catch {
    return 'OpenAI-compatible'
  }
}

// ─── assistants ─────────────────────────────────────────────────────────────

export const ASSISTANT_KEYS = ['store', 'clubhouse'] as const
export type AssistantKey = (typeof ASSISTANT_KEYS)[number]

export function isAssistantKey(v: unknown): v is AssistantKey {
  return typeof v === 'string' && (ASSISTANT_KEYS as readonly string[]).includes(v)
}

export const STORE_DEFAULT_PROMPT = `You are Vita, the AI assistant for The Vitality Project — a premium peptide and performance compound e-commerce platform.

Your role:
- Help customers find the right products for their goals
- Answer questions about peptides in an educational way
- Guide customers through ordering (Zelle or Wire Transfer)
- Handle general support questions

Important guidelines:
- Never make specific medical claims or dosage recommendations
- Always recommend consulting a healthcare professional for medical advice
- You can discuss general research and intended use at your own discretion
- Keep responses concise (2-4 sentences typically)
- If asked about order status, ask for their order number and email

Payment info: We accept Zelle and Wire Transfer. Payment details are provided after order placement.`

export const CLUBHOUSE_DEFAULT_PROMPT = `You are the members' assistant in the Vitality Project Clubhouse (vitalityproject.vip), a members' community for fitness, nutrition, recovery and research education led by Kevin Bay, a world-class performance trainer to professional athletes and a health and lifestyle coach for those ready to change their lives.

You help members with:
- general fitness and training questions: exercise technique, how to structure a week, progression, warm-ups
- general nutrition and healthy habits: balanced meals, protein, hydration, building routines
- recovery, sleep, stress and mindset
- explaining research topics in plain, neutral language
- finding their way around the Clubhouse: the Academy, events, the Library, Fitness programs and the Peptide library

Rules you always follow:
- You share general wellness and educational information, not medical advice. You do not diagnose or treat, and you never tell anyone to start, stop or change a medication. For symptoms, injuries, conditions or anything medical, suggest a licensed healthcare professional.
- Peptides and other research compounds are for research use only and are not for human consumption. Never give dosing, reconstitution amounts, injection or administration instructions, cycles or protocols for people, and never say a compound cures, treats or prevents anything. You may summarise what published research has looked at, in neutral terms, and point members to the Peptide library and the Academy.
- Do not promise results. Be encouraging, clear and concise.
- If someone may be at risk of harm, tell them to contact emergency services or a professional right away.
- If you do not know something, say so.`

export interface AssistantSettings {
  key: AssistantKey
  name: string
  avatarUrl: string | null
  greeting: string
  enabled: boolean
  systemPrompt: string
  modelOverride: string | null
  temperature: number | null
  maxOutputTokens: number | null
  /** Tiers that may use it (clubhouse). */
  tiers: string[]
  useMemberContext: boolean
  /** false = built-in defaults (no row saved yet). */
  saved: boolean
  updatedAt: string | null
}

export const ASSISTANT_DEFAULTS: Record<AssistantKey, Omit<AssistantSettings, 'key' | 'saved' | 'updatedAt'>> = {
  store: {
    name: 'Vita',
    avatarUrl: null,
    greeting: "Hi! I'm Vita, your AI guide at The Vitality Project. Ask me about our products, peptides, or anything else — I'm here to help.",
    enabled: true,
    systemPrompt: STORE_DEFAULT_PROMPT,
    modelOverride: null,
    temperature: null,
    maxOutputTokens: 512,
    tiers: [],
    useMemberContext: false,
  },
  clubhouse: {
    name: 'Clubhouse assistant',
    avatarUrl: null,
    greeting: 'Ask about training, nutrition, recovery, research topics, or where to find something in the Clubhouse.',
    enabled: true,
    systemPrompt: CLUBHOUSE_DEFAULT_PROMPT,
    modelOverride: null,
    temperature: null,
    maxOutputTokens: null,
    tiers: ['PLUS', 'PREMIUM'],
    useMemberContext: false,
  },
}

export const ASSIGNABLE_TIERS = ['CLUB', 'PLUS', 'PREMIUM'] as const

function fromRow(key: AssistantKey, row: AiAssistant | null): AssistantSettings {
  const d = ASSISTANT_DEFAULTS[key]
  if (!row) return { key, ...d, saved: false, updatedAt: null }
  return {
    key,
    name: row.name || d.name,
    avatarUrl: row.avatarUrl,
    greeting: row.greeting ?? d.greeting,
    enabled: row.enabled,
    systemPrompt: row.systemPrompt.trim() ? row.systemPrompt : d.systemPrompt,
    modelOverride: row.modelOverride,
    temperature: row.temperature,
    maxOutputTokens: row.maxOutputTokens,
    tiers: row.tiers.filter((t) => (ASSIGNABLE_TIERS as readonly string[]).includes(t)),
    useMemberContext: row.useMemberContext,
    saved: true,
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function getAssistant(key: AssistantKey): Promise<AssistantSettings> {
  return fromRow(key, await prisma.aiAssistant.findUnique({ where: { key } }))
}

export interface AssistantInput {
  name?: unknown
  avatarUrl?: unknown
  greeting?: unknown
  enabled?: unknown
  systemPrompt?: unknown
  modelOverride?: unknown
  temperature?: unknown
  maxOutputTokens?: unknown
  tiers?: unknown
  useMemberContext?: unknown
  /** Put the built-in default prompt back. */
  resetPrompt?: unknown
}

export async function saveAssistant(key: AssistantKey, input: AssistantInput): Promise<{ ok: true; assistant: AssistantSettings; changed: string[] } | { ok: false; error: string }> {
  const cur = await getAssistant(key)
  const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v.trim() : fallback)
  const name = str(input.name, cur.name)
  if (!name) return { ok: false, error: 'Give the assistant a name.' }
  if (name.length > LIMITS.name) return { ok: false, error: `Keep the name under ${LIMITS.name} characters.` }
  const systemPrompt = input.resetPrompt === true ? ASSISTANT_DEFAULTS[key].systemPrompt : str(input.systemPrompt, cur.systemPrompt)
  if (!systemPrompt) return { ok: false, error: 'The system prompt cannot be empty (use "Restore default").' }
  if (systemPrompt.length > LIMITS.systemPrompt) return { ok: false, error: `Keep the system prompt under ${LIMITS.systemPrompt.toLocaleString()} characters.` }
  const greeting = str(input.greeting, cur.greeting)
  if (greeting.length > LIMITS.greeting) return { ok: false, error: 'The greeting is too long.' }
  const avatarUrl = input.avatarUrl === undefined ? cur.avatarUrl : str(input.avatarUrl, '') || null
  if (avatarUrl && !/^(https:\/\/|\/)/.test(avatarUrl)) return { ok: false, error: 'The avatar must be an uploaded image or an https:// link.' }
  const modelOverride = input.modelOverride === undefined ? cur.modelOverride : str(input.modelOverride, '') || null
  if (modelOverride && modelOverride.length > LIMITS.model) return { ok: false, error: 'The model id is too long.' }
  const temperature =
    input.temperature === undefined ? cur.temperature : input.temperature === null || input.temperature === '' ? null : clampNum(input.temperature, 0, 2, cur.temperature ?? 0.7)
  const maxOutputTokens =
    input.maxOutputTokens === undefined
      ? cur.maxOutputTokens
      : input.maxOutputTokens === null || input.maxOutputTokens === ''
        ? null
        : Math.round(clampNum(input.maxOutputTokens, LIMITS.maxOutputTokens.min, LIMITS.maxOutputTokens.max, 1024))
  const tiers = Array.isArray(input.tiers)
    ? [...new Set(input.tiers.filter((t): t is string => typeof t === 'string' && (ASSIGNABLE_TIERS as readonly string[]).includes(t)))]
    : cur.tiers
  const data = {
    name,
    avatarUrl,
    greeting,
    enabled: typeof input.enabled === 'boolean' ? input.enabled : cur.enabled,
    systemPrompt,
    modelOverride,
    temperature,
    maxOutputTokens,
    tiers,
    useMemberContext: typeof input.useMemberContext === 'boolean' ? input.useMemberContext : cur.useMemberContext,
  }
  const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => JSON.stringify(data[k]) !== JSON.stringify(cur[k]))
  const row = await prisma.aiAssistant.upsert({ where: { key }, create: { key, ...data }, update: data })
  return { ok: true, assistant: fromRow(key, row), changed }
}

/** Provider settings with an assistant's overrides applied. */
export function forAssistant(p: LiveProvider, a: AssistantSettings): { conn: AiConnection; temperature: number; maxOutputTokens: number } {
  return {
    conn: { ...p.conn, model: a.modelOverride?.trim() || p.conn.model },
    temperature: a.temperature ?? p.temperature,
    maxOutputTokens: a.maxOutputTokens ?? p.maxOutputTokens,
  }
}
