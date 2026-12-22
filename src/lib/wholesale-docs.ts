import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import {
  INFO_REQUEST_TTL_DAYS,
  WHOLESALE_DOC_MAX_BYTES,
  WHOLESALE_DOC_MAX_FILES,
  WHOLESALE_DOC_MAX_TOTAL_BYTES,
} from '@/lib/wholesale-shared'

// ──────────────────────────────────────────────────────────────────────────
// Wholesale "request more information"
//
// An admin asks an applicant for documents. The applicant gets a one-time
// link (/wholesale/documents/<token>); only the SHA-256 of the token is
// stored. Uploaded files are stored PRIVATELY in
// <cwd>/private-uploads/wholesale-docs (the docker volume already mounted for
// member uploads), never in public/, and are served only to admins by
// /api/admin/wholesale/documents/<id>.
//
// A file's type is decided by its CONTENT (magic bytes), not its name or the
// browser's claim: PDF, PNG and JPEG only.
// ──────────────────────────────────────────────────────────────────────────

export function wholesaleDocsDir(): string {
  return process.env.WHOLESALE_DOCS_DIR
    ? path.resolve(/*turbopackIgnore: true*/ process.env.WHOLESALE_DOCS_DIR) // tests: a temp dir
    : path.join(/*turbopackIgnore: true*/ process.cwd(), 'private-uploads', 'wholesale-docs')
}

const KINDS = [
  { ext: 'pdf', mime: 'application/pdf', test: (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { ext: 'png', mime: 'image/png', test: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', mime: 'image/jpeg', test: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
] as const

const KEY_RE = /^[0-9a-f-]{36}\.(pdf|png|jpg)$/

export function sniffDocKind(buf: Buffer) {
  return KINDS.find((k) => k.test(buf)) ?? null
}

function cleanFileName(name: string, ext: string): string {
  const base = name
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .normalize('NFKD')
    .replace(/[^\w .()-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
  return `${base || 'document'}.${ext}`
}

// ─── Tokens ───────────────────────────────────────────────────────────────

export function hashInfoToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function newInfoToken(): { token: string; tokenHash: string; expiresAt: Date } {
  const token = randomBytes(32).toString('base64url')
  return { token, tokenHash: hashInfoToken(token), expiresAt: new Date(Date.now() + INFO_REQUEST_TTL_DAYS * 86400e3) }
}

export function infoRequestUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'
  return `${base}/wholesale/documents/${token}`
}

const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/

export type InfoRequestLookup =
  | { state: 'invalid' }
  | { state: 'expired' | 'used' }
  | {
      state: 'open'
      request: { id: string; items: string[]; message: string | null; expiresAt: Date }
      account: { id: string; businessName: string; contactName: string; email: string; userId: string | null; status: string }
    }

/** Looks a link token up. Never says more than open / used / expired / invalid. */
export async function findInfoRequestByToken(token: string): Promise<InfoRequestLookup> {
  if (!TOKEN_RE.test(token)) return { state: 'invalid' }
  const row = await prisma.wholesaleInfoRequest.findUnique({
    where: { tokenHash: hashInfoToken(token) },
    select: {
      id: true,
      items: true,
      message: true,
      expiresAt: true,
      status: true,
      account: { select: { id: true, businessName: true, contactName: true, email: true, userId: true, status: true } },
    },
  })
  if (!row) return { state: 'invalid' }
  if (row.status !== 'OPEN') return { state: 'used' }
  if (row.expiresAt.getTime() <= Date.now()) return { state: 'expired' }
  return {
    state: 'open',
    request: { id: row.id, items: row.items, message: row.message, expiresAt: row.expiresAt },
    account: row.account,
  }
}

// ─── Files ────────────────────────────────────────────────────────────────

export interface CheckedDoc {
  buf: Buffer
  ext: string
  mime: string
  fileName: string
}

/** Validates uploads (count, size, real type). Returns readable errors. */
export async function checkDocs(files: File[]): Promise<{ ok: true; docs: CheckedDoc[] } | { ok: false; error: string; status: number }> {
  if (files.length > WHOLESALE_DOC_MAX_FILES) {
    return { ok: false, error: `Upload at most ${WHOLESALE_DOC_MAX_FILES} files at a time.`, status: 400 }
  }
  let total = 0
  const docs: CheckedDoc[] = []
  for (const f of files) {
    if (f.size === 0) return { ok: false, error: `${f.name || 'A file'} is empty.`, status: 400 }
    if (f.size > WHOLESALE_DOC_MAX_BYTES) {
      return { ok: false, error: `${f.name || 'A file'} is too large (max ${WHOLESALE_DOC_MAX_BYTES / 1024 / 1024}MB each).`, status: 413 }
    }
    total += f.size
    if (total > WHOLESALE_DOC_MAX_TOTAL_BYTES) {
      return { ok: false, error: `Files are too large together (max ${WHOLESALE_DOC_MAX_TOTAL_BYTES / 1024 / 1024}MB).`, status: 413 }
    }
    const buf = Buffer.from(await f.arrayBuffer())
    const kind = sniffDocKind(buf)
    if (!kind) return { ok: false, error: `${f.name || 'A file'} is not a PDF, JPG or PNG.`, status: 415 }
    docs.push({ buf, ext: kind.ext, mime: kind.mime, fileName: cleanFileName(f.name || 'document', kind.ext) })
  }
  return { ok: true, docs }
}

/** Writes checked files to private storage; returns their storage keys. */
export async function writeDocs(docs: CheckedDoc[]): Promise<string[]> {
  const dir = wholesaleDocsDir()
  await mkdir(dir, { recursive: true })
  const keys: string[] = []
  try {
    for (const d of docs) {
      const key = `${randomUUID()}.${d.ext}`
      await writeFile(path.join(/*turbopackIgnore: true*/ dir, key), d.buf, { mode: 0o600 })
      keys.push(key)
    }
  } catch (err) {
    await removeDocs(keys)
    throw err
  }
  return keys
}

export async function removeDocs(keys: string[]): Promise<void> {
  const dir = wholesaleDocsDir()
  await Promise.all(keys.filter((k) => KEY_RE.test(k)).map((k) => rm(path.join(/*turbopackIgnore: true*/ dir, k), { force: true }).catch(() => {})))
}

export async function readDoc(storageKey: string): Promise<Buffer | null> {
  if (!KEY_RE.test(storageKey)) return null
  try {
    return await readFile(path.join(/*turbopackIgnore: true*/ wholesaleDocsDir(), storageKey))
  } catch {
    return null
  }
}
