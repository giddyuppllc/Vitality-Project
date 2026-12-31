import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdminApi } from '@/lib/vip/access'
import { readMemberImage, MEDIA_URL_RE } from '@/lib/vip/media'
import { readAdminFile } from '@/lib/vip/files'
import { isPartnerImage } from '@/lib/vip/partner-network'
import { fileResponse } from '@/lib/vip/partner-video'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/vip/partners/asset?u=/api/vip/media/… | ?file=<VipFile id>
 * The admin preview of a partner's uploaded images and video (the members'
 * media routes do not answer on the admin host). Images only when a partner
 * record uses them; files only when they are MP4s.
 */
export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate.response) return gate.response
  const u = req.nextUrl.searchParams.get('u') ?? ''
  const fileId = req.nextUrl.searchParams.get('file') ?? ''
  if (u) {
    const m = MEDIA_URL_RE.exec(u)
    if (!m || !(await isPartnerImage(u))) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const bytes = await readMemberImage([m[1], `${m[2]}.jpg`])
    if (!bytes) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } })
  }
  if (/^[a-z0-9]{10,40}$/i.test(fileId)) {
    const file = await prisma.vipFile.findUnique({ where: { id: fileId } })
    const data = file && file.mimeType === 'video/mp4' ? await readAdminFile(file.storageKey) : null
    if (data) return fileResponse(req, data, 'video/mp4')
  }
  return NextResponse.json({ error: 'Not found' }, { status: 404 })
}
