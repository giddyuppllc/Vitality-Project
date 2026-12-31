import { createReadStream } from 'node:fs'
import { mkdir, open, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { randomUUID } from 'node:crypto'

/**
 * Self-hosted video files for the knowledge video library.
 *
 * Files live PRIVATELY on the box volume under
 * <cwd>/private-uploads/vip-videos (same docker volume as every other
 * clubhouse upload — docker-compose mounts ./private-uploads), never in
 * public/ and never on a third-party host. They are served only by the
 * members-only stream route (and the admin preview route), with HTTP Range
 * support so the player can seek.
 *
 * Uploads arrive in chunks (CHUNK_BYTES each, well under the 25MB request
 * cap that nginx and src/proxy.ts both apply), each written straight to disk
 * at its offset — a 2GB file is never held in memory. The type is decided by
 * the file's CONTENT (magic bytes) once the last chunk is in.
 */

export const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024 // 2 GB
export const CHUNK_BYTES = 16 * 1024 * 1024
/** A chunk request may carry at most this much (a little slack over CHUNK_BYTES). */
export const MAX_CHUNK_BYTES = CHUNK_BYTES + 1024 * 1024

const FINAL_RE = /^[0-9a-f-]{36}\.(mp4|webm|mov)$/
const PART_RE = /^[0-9a-f-]{36}\.part$/

export function isVideoKey(key: string): boolean {
  return FINAL_RE.test(key)
}

/** <cwd>/private-uploads/vip-videos (tests point VIP_VIDEO_DIR at a temp dir). */
function videoRoot(): string {
  return process.env.VIP_VIDEO_DIR
    ? path.resolve(/*turbopackIgnore: true*/ process.env.VIP_VIDEO_DIR)
    : path.join(/*turbopackIgnore: true*/ process.cwd(), 'private-uploads', 'vip-videos')
}

/**
 * A stored file's path, or null for anything but a well-formed key (no '/'
 * or '..' can get in). Every fs call below joins inline with an ignore
 * comment so the build's file tracing stays scoped (same idiom as
 * lib/wholesale-docs.ts).
 */
function keyPath(key: string): string | null {
  if (!FINAL_RE.test(key) && !PART_RE.test(key)) return null
  return path.join(/*turbopackIgnore: true*/ videoRoot(), key)
}

export const VIDEO_KINDS = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
} as const
export type VideoExt = keyof typeof VIDEO_KINDS

/** Decide a video's container from its first bytes. null = not a supported video. */
export function sniffVideo(head: Buffer): { ext: VideoExt; mime: string } | null {
  if (head.length < 12) return null
  // WebM: EBML header, doc type "webm" (Matroska .mkv is not playable in browsers).
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return head.subarray(0, 64).toString('latin1').includes('webm') ? { ext: 'webm', mime: VIDEO_KINDS.webm } : null
  }
  const box = head.subarray(4, 8).toString('latin1')
  if (box === 'ftyp') {
    const brand = head.subarray(8, 12).toString('latin1')
    if (/^(M4A |M4B |M4P )$/.test(brand)) return null // audio-only
    if (brand === 'qt  ') return { ext: 'mov', mime: VIDEO_KINDS.mov }
    return { ext: 'mp4', mime: VIDEO_KINDS.mp4 }
  }
  // Older QuickTime files start straight with a moov / mdat / wide / free atom.
  if (['moov', 'mdat', 'wide', 'free', 'skip'].includes(box)) return { ext: 'mov', mime: VIDEO_KINDS.mov }
  return null
}

/** Start an upload: an empty .part file on disk. */
export async function createPart(): Promise<string> {
  const key = `${randomUUID()}.part`
  const p = keyPath(key)!
  await mkdir(/*turbopackIgnore: true*/ videoRoot(), { recursive: true })
  const fh = await open(/*turbopackIgnore: true*/ p, 'wx')
  await fh.close()
  return key
}

/**
 * Write one chunk at `offset`, streaming the request body to disk. Returns the
 * bytes written, or an error when the body is larger than allowed.
 */
export async function writeChunk(
  key: string,
  offset: number,
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<{ ok: true; written: number } | { ok: false; error: string; status: number }> {
  const p = keyPath(key)
  if (!p || !PART_RE.test(key)) return { ok: false, error: 'Upload not found', status: 404 }
  if (!body) return { ok: false, error: 'Empty chunk', status: 400 }
  const fh = await open(/*turbopackIgnore: true*/ p, 'r+')
  let written = 0
  try {
    const reader = body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value?.length) continue
      if (written + value.length > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, error: 'Chunk is larger than allowed', status: 413 }
      }
      await fh.write(value, 0, value.length, offset + written)
      written += value.length
    }
  } finally {
    await fh.close()
  }
  if (written === 0) return { ok: false, error: 'Empty chunk', status: 400 }
  return { ok: true, written }
}

export async function readHead(key: string, n = 64): Promise<Buffer | null> {
  const p = keyPath(key)
  if (!p) return null
  try {
    const fh = await open(/*turbopackIgnore: true*/ p, 'r')
    try {
      const buf = Buffer.alloc(n)
      const { bytesRead } = await fh.read(buf, 0, n, 0)
      return buf.subarray(0, bytesRead)
    } finally {
      await fh.close()
    }
  } catch {
    return null
  }
}

export async function fileSize(key: string): Promise<number | null> {
  const p = keyPath(key)
  if (!p) return null
  try {
    return (await stat(/*turbopackIgnore: true*/ p)).size
  } catch {
    return null
  }
}

/** Turn a finished .part into its final <uuid>.<ext> name. */
export async function finalisePart(partKey: string, ext: VideoExt): Promise<string> {
  const finalKey = partKey.replace(/\.part$/, `.${ext}`)
  await rename(/*turbopackIgnore: true*/ keyPath(partKey)!, /*turbopackIgnore: true*/ keyPath(finalKey)!)
  return finalKey
}

export async function removeVideoFile(key: string | null | undefined): Promise<void> {
  const p = key ? keyPath(key) : null
  if (!p) return
  await unlink(/*turbopackIgnore: true*/ p).catch(() => undefined)
}

// ─── Serving with HTTP Range ────────────────────────────────────────────────

export type RangeResult = { start: number; end: number } | 'unsatisfiable' | null

/**
 * Parse a Range header against a file of `size` bytes. One range only
 * ("bytes=0-", "bytes=100-199", "bytes=-500"); several ranges or anything
 * malformed → null (the whole file is sent, which RFC 9110 allows).
 */
export function parseRange(header: string | null, size: number): RangeResult {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m) return null
  const [, a, b] = m
  if (a === '' && b === '') return null
  let start: number
  let end: number
  if (a === '') {
    const suffix = Number(b)
    if (suffix === 0) return 'unsatisfiable'
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(a)
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1)
    if (b !== '' && Number(b) < start) return null
  }
  if (start >= size || size === 0) return 'unsatisfiable'
  return { start, end }
}

/** Stream a stored video, honouring Range. `head` = headers only (HEAD request). */
export async function serveVideo(
  key: string,
  opts: { mimeType: string; rangeHeader: string | null; ifRange?: string | null; head?: boolean },
): Promise<Response | null> {
  const p = keyPath(key)
  if (!p || !FINAL_RE.test(key)) return null
  let size: number
  let mtime: number
  try {
    const s = await stat(/*turbopackIgnore: true*/ p)
    size = s.size
    mtime = s.mtimeMs
  } catch {
    return null
  }
  const etag = `"${size.toString(16)}-${Math.floor(mtime).toString(16)}"`
  const base: Record<string, string> = {
    'Content-Type': opts.mimeType,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Disposition': 'inline',
  }
  // If-Range: only honour the Range when the client's copy is still this file.
  const useRange = !opts.ifRange || opts.ifRange === etag
  const range = useRange ? parseRange(opts.rangeHeader, size) : null
  if (range === 'unsatisfiable') {
    return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } })
  }
  const start = range ? range.start : 0
  const end = range ? range.end : size - 1
  const length = size === 0 ? 0 : end - start + 1
  const headers: Record<string, string> = { ...base, 'Content-Length': String(length) }
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  const status = range ? 206 : 200
  if (opts.head || length === 0) return new Response(null, { status, headers })
  const stream = Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ p, { start, end })) as unknown as ReadableStream<Uint8Array>
  return new Response(stream, { status, headers })
}
