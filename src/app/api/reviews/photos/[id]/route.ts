import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { readReviewPhoto } from '@/lib/review-photos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET — a review photo: public once its review is approved; before that only to admins and the uploader. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[a-z0-9]{8,40}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const session = await getServerSession(authOptions)
  const photo = await readReviewPhoto(id, session?.user ? { id: session.user.id, role: session.user.role } : null)
  if (!photo) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } })
  return new NextResponse(new Uint8Array(photo.bytes), {
    headers: {
      'Content-Type': 'image/jpeg',
      // Unapproved photos are never cached anywhere; approved ones briefly
      // (an unapproved review must disappear promptly).
      'Cache-Control': photo.isPublic ? 'public, max-age=300' : 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  })
}
