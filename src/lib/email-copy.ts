import { AsyncLocalStorage } from 'node:async_hooks'
import { registerWarmer } from '@/lib/data-cache'
import {
  EMAIL_COPY,
  defaultSlots,
  emailCopyDef,
  emailCopyKey,
  slotsDiff,
  slotsFromStored,
  type EmailSlots,
} from '@/lib/email-copy-defs'

/**
 * Editable email wording — read side for the (synchronous) templates, and
 * the save side for /api/admin/emails.
 *
 * The templates in lib/email-templates.ts are synchronous, so they read a
 * process-wide snapshot of the saved wording (like siteConfigSnapshot()). The
 * snapshot is loaded at start-up, replaced at once by every save in this
 * process, and refreshed in the background when it is more than a minute old,
 * so an edit made on another process reaches every email within a minute.
 */

const REFRESH_MS = 60_000

type Snapshot = { at: number; byId: Record<string, EmailSlots> }
const g = globalThis as unknown as { __vpEmailCopy?: Snapshot; __vpEmailCopyLoading?: Promise<void> | null }

/** Wording forced for one render (the admin preview of unsaved edits). */
const preview = new AsyncLocalStorage<{ id: string; slots: EmailSlots }>()

export async function refreshEmailCopy(): Promise<void> {
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  const { prisma } = await import('@/lib/prisma')
  const rows = await prisma.siteSetting.findMany({
    where: { key: { in: EMAIL_COPY.map((d) => emailCopyKey(d.id)) } },
    select: { key: true, value: true },
  })
  const byKey = new Map(rows.map((r) => [r.key, r.value]))
  const byId: Record<string, EmailSlots> = {}
  for (const d of EMAIL_COPY) byId[d.id] = slotsFromStored(d, byKey.get(emailCopyKey(d.id)))
  g.__vpEmailCopy = { at: Date.now(), byId }
}

function backgroundRefresh(): void {
  if (g.__vpEmailCopyLoading || process.env.NEXT_PHASE === 'phase-production-build') return
  g.__vpEmailCopyLoading = refreshEmailCopy()
    .catch((err) => console.error('[email-copy] could not load email wording:', err))
    .finally(() => {
      g.__vpEmailCopyLoading = null
    })
}

/** The live wording of one email (saved edits over the defaults). */
export function emailSlots(id: string): EmailSlots {
  const def = emailCopyDef(id)
  if (!def) throw new Error(`Unknown email ${id}`)
  const forced = preview.getStore()
  if (forced && forced.id === id) return { ...defaultSlots(def), ...forced.slots }
  const snap = g.__vpEmailCopy
  if (!snap || Date.now() - snap.at > REFRESH_MS) backgroundRefresh()
  return snap?.byId[id] ?? defaultSlots(def)
}

/** Render `fn` with `slots` standing in for email `id`'s saved wording. */
export function withPreviewSlots<T>(id: string, slots: EmailSlots, fn: () => T): T {
  return preview.run({ id, slots }, fn)
}

export function escapeEmailHtml(str: string): string {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/**
 * The wording of one email, filled in. `vars` are the merge field values.
 *   plain(slot)  text for subjects, preview lines and the plain-text part
 *   inline(slot) HTML for one line (escaped; **bold** → <strong>)
 *   paras(slot)  the slot's paragraphs, each passed through `wrapPara`
 */
export function emailCopy(id: string, vars: Record<string, string | number | null | undefined>, strongStyle = '') {
  const slots = emailSlots(id)
  const value = (k: string) => {
    const v = vars[k]
    return v == null ? '' : String(v)
  }
  const fill = (s: string, esc: (x: string) => string) => s.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (_, k: string) => esc(value(k)))
  const bold = (html: string) => html.replace(/\*\*(.+?)\*\*/g, `<strong${strongStyle ? ` style="${strongStyle}"` : ''}>$1</strong>`)
  const plain = (k: string) => fill(slots[k] ?? '', (x) => x).replace(/\*\*(.+?)\*\*/g, '$1')
  const inline = (k: string) => bold(fill(escapeEmailHtml(slots[k] ?? ''), escapeEmailHtml))
  const parts = (k: string) => (slots[k] ?? '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
  return {
    has: (k: string) => !!(slots[k] ?? '').trim(),
    plain,
    inline,
    paras: (k: string, wrapPara: (html: string) => string) =>
      parts(k)
        .map((x) => wrapPara(bold(fill(escapeEmailHtml(x), escapeEmailHtml)).replace(/\n/g, '<br/>')))
        .join('\n'),
    /** Plain-text paragraphs, blank-line separated. */
    text: (k: string) => parts(k).map((x) => fill(x, (y) => y).replace(/\*\*(.+?)\*\*/g, '$1')).join('\n\n'),
  }
}

/* ───────────── save side ───────────── */

export async function saveEmailSlots(id: string, slots: EmailSlots): Promise<{ before: EmailSlots; after: EmailSlots; changed: string[] }> {
  const def = emailCopyDef(id)
  if (!def) throw new Error(`Unknown email ${id}`)
  const { prisma } = await import('@/lib/prisma')
  const key = emailCopyKey(id)
  const prev = await prisma.siteSetting.findUnique({ where: { key } })
  const before = slotsFromStored(def, prev?.value)
  const diff = slotsDiff(def, slots)
  if (Object.keys(diff).length === 0) await prisma.siteSetting.deleteMany({ where: { key } })
  else {
    const value = JSON.stringify(diff)
    await prisma.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } })
  }
  await refreshEmailCopy()
  const after = emailSlots(id)
  const changed = def.slots.map((s) => s.key).filter((k) => before[k] !== after[k])
  return { before, after, changed }
}

/** Every email with its live wording and which slots are edited (admin list). */
export async function getEmailCopyAdmin(): Promise<Array<{ id: string; slots: EmailSlots; edited: string[]; updatedAt: string | null }>> {
  const { prisma } = await import('@/lib/prisma')
  const rows = await prisma.siteSetting.findMany({ where: { key: { in: EMAIL_COPY.map((d) => emailCopyKey(d.id)) } } })
  const byKey = new Map(rows.map((r) => [r.key, r]))
  return EMAIL_COPY.map((d) => {
    const row = byKey.get(emailCopyKey(d.id))
    const slots = slotsFromStored(d, row?.value)
    return { id: d.id, slots, edited: Object.keys(slotsDiff(d, slots)), updatedAt: row?.updatedAt.toISOString() ?? null }
  })
}

// Load the saved wording at start-up (and after any cache warm-up), so the
// first email after a restart already uses it.
registerWarmer('email-copy', 'email-copy', () => refreshEmailCopy())
