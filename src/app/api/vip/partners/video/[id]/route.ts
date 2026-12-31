import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireVipApi, vipJson } from '@/lib/vip/access'
import { readAdminFile } from '@/lib/vip/files'
import { partnerVideoVisible } from '@/lib/vip/partner-network'
import { fileResponse } from '@/lib/vip/partner-video'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/vip/partners/video/:fileId — a partner's uploaded MP4, members
 * only, and only while a published profile of an active partner uses it.
 * Unknown and not-allowed both answer 404. Supports Range (Safari needs it).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireVipApi('member')
  if (gate.response) return gate.response
  const { id } = await params
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return vipJson({ error: 'Not found' }, { status: 404 })
  if (!gate.viewer.isAdmin && !(await partnerVideoVisible(id))) return vipJson({ error: 'Not found' }, { status: 404 })
  const file = await prisma.vipFile.findUnique({ where: { id } })
  if (!file || file.mimeType !== 'video/mp4') return vipJson({ error: 'Not found' }, { status: 404 })
  const data = await readAdminFile(file.storageKey)
  if (!data) return vipJson({ error: 'Not found' }, { status: 404 })
  return fileResponse(req, data, file.mimeType) ?? NextResponse.json({ error: 'Not found' }, { status: 404 })
}
