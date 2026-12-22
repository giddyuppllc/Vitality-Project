import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { readDoc } from '@/lib/wholesale-docs'

export const dynamic = 'force-dynamic'

/**
 * Admin only: download a document a wholesale applicant uploaded. Files live
 * in private storage and are never reachable any other way.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ docId: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { docId } = await params
  const doc = await prisma.wholesaleDocument.findUnique({ where: { id: docId } })
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const buf = await readDoc(doc.storageKey)
  if (!buf) return NextResponse.json({ error: 'The file is missing from storage.' }, { status: 404 })
  const ascii = doc.fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': doc.mimeType,
      'Content-Length': String(buf.length),
      // Always a download: an uploaded file never renders on this origin.
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
}
