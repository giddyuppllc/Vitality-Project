import { prisma } from '@/lib/prisma'
import { cleanFileName } from '../files'
import { CHUNK_BYTES, MAX_CHUNK_BYTES, MAX_VIDEO_BYTES, createPart, fileSize, finalisePart, readHead, removeVideoFile, sniffVideo, writeChunk } from './storage'

/**
 * Chunked admin video uploads (KnowledgeUpload rows + .part files on disk).
 *   init     → an empty .part file and the chunk size to use
 *   chunk    → PUT raw bytes at ?offset= (must be the next byte, or a resend)
 *   complete → every byte in, content checked, renamed to <uuid>.<ext>
 * The finished upload is then attached to a video by the videos API.
 */

type Fail = { ok: false; error: string; status: number }

const busy = new Set<string>()

const STALE_MS = 24 * 3600 * 1000
const UNATTACHED_MS = 7 * 24 * 3600 * 1000

/** Remove abandoned uploads (unfinished after a day, finished but never attached after a week). */
export async function sweepStaleUploads(now = Date.now()) {
  const stale = await prisma.knowledgeUpload.findMany({
    where: {
      OR: [
        { completedAt: null, updatedAt: { lt: new Date(now - STALE_MS) } },
        { completedAt: { lt: new Date(now - UNATTACHED_MS) } },
      ],
    },
    select: { id: true, storageKey: true },
    take: 100,
  })
  for (const u of stale) {
    await removeVideoFile(u.storageKey)
    await prisma.knowledgeUpload.delete({ where: { id: u.id } }).catch(() => undefined)
  }
}

export async function initUpload(fileName: string, sizeBytes: number, userId: string): Promise<{ ok: true; uploadId: string; chunkBytes: number } | Fail> {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) return { ok: false, error: 'The file is empty.', status: 400 }
  if (sizeBytes > MAX_VIDEO_BYTES) return { ok: false, error: 'Video is too large (max 2 GB).', status: 413 }
  if (!/\.(mp4|m4v|webm|mov)$/i.test(fileName)) return { ok: false, error: 'Upload an MP4, WebM or MOV video.', status: 415 }
  await sweepStaleUploads().catch(() => undefined)
  const storageKey = await createPart()
  const row = await prisma.knowledgeUpload.create({
    data: { storageKey, fileName: cleanFileName(fileName, fileName.split('.').pop()!.toLowerCase()), expectedBytes: BigInt(sizeBytes), uploadedById: userId },
  })
  return { ok: true, uploadId: row.id, chunkBytes: CHUNK_BYTES }
}

export async function uploadStatus(uploadId: string) {
  const u = await prisma.knowledgeUpload.findUnique({ where: { id: uploadId } })
  if (!u) return null
  return { uploadId: u.id, receivedBytes: Number(u.receivedBytes), expectedBytes: Number(u.expectedBytes), completed: !!u.completedAt }
}

export async function putChunk(
  uploadId: string,
  offset: number,
  body: ReadableStream<Uint8Array> | null,
): Promise<{ ok: true; receivedBytes: number } | Fail> {
  if (!Number.isSafeInteger(offset) || offset < 0) return { ok: false, error: 'Bad offset', status: 400 }
  const u = await prisma.knowledgeUpload.findUnique({ where: { id: uploadId } })
  if (!u) return { ok: false, error: 'Upload not found', status: 404 }
  if (u.completedAt) return { ok: false, error: 'This upload is already finished', status: 409 }
  const received = Number(u.receivedBytes)
  const expected = Number(u.expectedBytes)
  // The next byte, or a resend of the last chunk after a dropped response.
  if (offset > received) return { ok: false, error: `Expected offset ${received}`, status: 409 }
  if (busy.has(uploadId)) return { ok: false, error: 'A chunk for this upload is already being written', status: 409 }
  busy.add(uploadId)
  try {
    const w = await writeChunk(u.storageKey, offset, body, Math.min(MAX_CHUNK_BYTES, expected - offset))
    if (!w.ok) return w
    const now = Math.max(received, offset + w.written)
    await prisma.knowledgeUpload.update({ where: { id: uploadId }, data: { receivedBytes: BigInt(now) } })
    return { ok: true, receivedBytes: now }
  } finally {
    busy.delete(uploadId)
  }
}

export async function completeUpload(uploadId: string): Promise<{ ok: true; upload: { id: string; fileName: string; mimeType: string; sizeBytes: number } } | Fail> {
  const u = await prisma.knowledgeUpload.findUnique({ where: { id: uploadId } })
  if (!u) return { ok: false, error: 'Upload not found', status: 404 }
  if (u.completedAt && u.mimeType) {
    return { ok: true, upload: { id: u.id, fileName: u.fileName, mimeType: u.mimeType, sizeBytes: Number(u.receivedBytes) } }
  }
  const size = await fileSize(u.storageKey)
  if (size !== Number(u.expectedBytes) || Number(u.receivedBytes) !== size) {
    return { ok: false, error: 'Not every part of the file arrived — upload it again', status: 409 }
  }
  const head = await readHead(u.storageKey)
  const kind = head ? sniffVideo(head) : null
  if (!kind) {
    await removeVideoFile(u.storageKey)
    await prisma.knowledgeUpload.delete({ where: { id: u.id } })
    return { ok: false, error: 'That file is not an MP4, WebM or MOV video.', status: 415 }
  }
  const finalKey = await finalisePart(u.storageKey, kind.ext)
  const fileName = cleanFileName(u.fileName, kind.ext)
  await prisma.knowledgeUpload.update({ where: { id: u.id }, data: { storageKey: finalKey, mimeType: kind.mime, fileName, completedAt: new Date() } })
  return { ok: true, upload: { id: u.id, fileName, mimeType: kind.mime, sizeBytes: size } }
}

export async function abortUpload(uploadId: string): Promise<boolean> {
  const u = await prisma.knowledgeUpload.findUnique({ where: { id: uploadId } })
  if (!u) return false
  await removeVideoFile(u.storageKey)
  await prisma.knowledgeUpload.delete({ where: { id: u.id } })
  return true
}
