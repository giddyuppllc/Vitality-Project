import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'

/**
 * Certificate-of-analysis files: one place that stores, replaces and removes
 * them, used by upload (POST), edit (PATCH) and delete.
 *
 * Files live in public/coa, which docker-compose mounts from the host
 * (./public/coa) so they survive rebuilds; nginx serves them directly.
 */
export const COA_DIR = process.env.COA_FILES_DIR
  ? path.resolve(process.env.COA_FILES_DIR) // tests: a temp dir, never public/coa
  : path.resolve(process.cwd(), 'public', 'coa')

// Served from the store's own origin (/coa/...), so only document/image types:
// an uploaded .html or .svg would be stored XSS on vitalityproject.global.
const ALLOWED_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp'])
// Phone cameras save HEIC/no-extension files; map the MIME type when the name
// carries no usable extension.
const EXT_BY_TYPE: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
}
export const MAX_COA_BYTES = 25 * 1024 * 1024

export type SavedFile = { documentUrl: string; fileName: string }
export class CoaFileError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function saveCoaFile(file: File): Promise<SavedFile> {
  const safeBase = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'coa'
  let ext = path.extname(safeBase).toLowerCase()
  if (!ALLOWED_EXT.has(ext) && EXT_BY_TYPE[file.type]) ext = EXT_BY_TYPE[file.type]
  if (!ALLOWED_EXT.has(ext)) {
    throw new CoaFileError(
      'Upload a PDF or a photo (JPG, PNG, WebP). On iPhone, set Camera → Formats → Most Compatible.',
      400,
    )
  }
  if (file.size > MAX_COA_BYTES) throw new CoaFileError('File too large (max 25MB)', 413)
  await fs.mkdir(COA_DIR, { recursive: true }).catch(() => {})
  const stem = path.basename(safeBase, path.extname(safeBase)) || 'coa'
  const finalName = `${crypto.randomBytes(8).toString('hex')}-${stem}${ext}`
  await fs.writeFile(path.join(COA_DIR, finalName), Buffer.from(await file.arrayBuffer()))
  return { documentUrl: `/coa/${finalName}`, fileName: file.name }
}

/** Best-effort removal of a stored file — only ever inside public/coa. */
export async function removeCoaFile(documentUrl: string | null | undefined): Promise<void> {
  if (!documentUrl?.startsWith('/coa/')) return
  const filePath = path.resolve(COA_DIR, documentUrl.slice('/coa/'.length))
  if (path.dirname(filePath) !== COA_DIR) return
  await fs.unlink(filePath).catch(() => {})
}

/** http(s) or a site path — rendered as a link on public pages (no javascript:/data:). */
export const documentUrlSchema = z
  .string()
  .trim()
  .refine(
    (u) => u === '' || /^https?:\/\//i.test(u) || /^\/(?!\/)/.test(u),
    'Document URL must start with https:// (or be a /path on this site)',
  )

/**
 * A CoA may only link to a product page that exists: a free-typed slug is how
 * the CJC-1295 + Ipamorelin certificates ended up on the plain CJC-1295 page.
 * Empty = not linked to a product page.
 */
export async function assertProductSlug(slug: string | undefined | null): Promise<string | null> {
  const s = slug?.trim()
  if (!s) return null
  const p = await prisma.product.findUnique({ where: { slug: s }, select: { slug: true } })
  if (!p) throw new CoaFileError(`No product with the link "${s}". Pick it from the list.`, 400)
  return p.slug
}

/** Multipart text fields as a plain object. */
export function textFields(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {}
  fd.forEach((v, k) => {
    if (typeof v === 'string') out[k] = v
  })
  return out
}

export function uploadedFile(fd: FormData): File | null {
  const f = fd.get('file')
  return f && f instanceof File && f.size > 0 ? f : null
}
