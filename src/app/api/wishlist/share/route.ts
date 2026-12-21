import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { newShareToken, sharePath } from '@/lib/wishlist-share'

// The signed-in shopper's wishlist share link.
//   GET    -> { share: { path, createdAt } | null }
//   POST   -> make a link (replaces any existing one, so the old link dies)
//   DELETE -> revoke: the link stops working immediately
export const dynamic = 'force-dynamic'

async function userId() {
  const session = await getServerSession(authOptions)
  return session?.user?.id ?? null
}

const view = (s: { token: string; createdAt: Date } | null) => ({
  share: s ? { path: sharePath(s.token), createdAt: s.createdAt } : null,
})

export async function GET() {
  const uid = await userId()
  if (!uid) return NextResponse.json({ error: 'Sign in' }, { status: 401 })
  return NextResponse.json(view(await prisma.wishlistShare.findUnique({ where: { userId: uid } })))
}

export async function POST(req: NextRequest) {
  const uid = await userId()
  if (!uid) return NextResponse.json({ error: 'Sign in' }, { status: 401 })
  const limited = checkRateLimit(req, 'wishlist-share', { limit: 10, windowMs: 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)
  const token = newShareToken()
  const share = await prisma.wishlistShare.upsert({
    where: { userId: uid },
    update: { token, createdAt: new Date() },
    create: { userId: uid, token },
  })
  return NextResponse.json(view(share), { status: 201 })
}

export async function DELETE() {
  const uid = await userId()
  if (!uid) return NextResponse.json({ error: 'Sign in' }, { status: 401 })
  await prisma.wishlistShare.deleteMany({ where: { userId: uid } })
  return NextResponse.json(view(null))
}
