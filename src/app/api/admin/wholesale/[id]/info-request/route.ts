import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import type { WholesaleStatus } from '@prisma/client'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { notifyEmail } from '@/lib/notify'
import { wholesaleInfoRequested } from '@/lib/email-templates'
import { infoRequestItemLabel, infoRequestSchema } from '@/lib/wholesale'
import { infoRequestUrl, newInfoToken } from '@/lib/wholesale-docs'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'

const FROM: WholesaleStatus[] = ['PENDING', 'INFO_REQUESTED']

/**
 * Admin: ask a wholesale applicant for more information.
 *
 * PENDING (or already INFO_REQUESTED) → INFO_REQUESTED. Creates a request with
 * a fresh one-time upload link (only its SHA-256 is stored) and emails the
 * business. A newer request supersedes any older open one, so only the latest
 * link works. When the business answers, the account goes back to PENDING.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { id } = await params
  const parsed = infoRequestSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? zodMessage(parsed.error) }, { status: 400 })
  const { items, message } = parsed.data

  const account = await prisma.wholesaleAccount.findUnique({ where: { id } })
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!FROM.includes(account.status)) {
    return NextResponse.json(
      { error: `Can't request more information from an account that is ${account.status.toLowerCase()}.` },
      { status: 409 },
    )
  }

  const { token, tokenHash, expiresAt } = newInfoToken()
  let requestId: string
  try {
    requestId = await prisma.$transaction(async (tx) => {
      const { count } = await tx.wholesaleAccount.updateMany({
        where: { id, status: account.status },
        data: { status: 'INFO_REQUESTED', reviewedAt: new Date(), reviewedById: session.user.id },
      })
      if (count !== 1) throw new StaleStatusError()
      await tx.wholesaleInfoRequest.updateMany({ where: { accountId: id, status: 'OPEN' }, data: { status: 'SUPERSEDED' } })
      const created = await tx.wholesaleInfoRequest.create({
        data: { accountId: id, items, message, tokenHash, expiresAt, createdById: session.user.id },
        select: { id: true },
      })
      return created.id
    })
  } catch (err) {
    if (err instanceof StaleStatusError) {
      return NextResponse.json({ error: 'This account changed meanwhile — reload and try again.' }, { status: 409 })
    }
    throw err
  }

  await logAudit({
    userId: session.user.id,
    userEmail: session.user.email,
    action: 'wholesale.info_request',
    entityType: 'WholesaleAccount',
    entityId: id,
    metadata: { email: account.email, requestId, items, message, from: account.status, to: 'INFO_REQUESTED', expiresAt: expiresAt.toISOString() },
  })

  const res = await notifyEmail({
    key: 'wholesale.info_requested',
    dedupeKey: requestId,
    to: account.email,
    userId: account.userId,
    content: () =>
      wholesaleInfoRequested({
        contactName: account.contactName,
        businessName: account.businessName,
        items: items.map(infoRequestItemLabel),
        message,
        uploadUrl: infoRequestUrl(token),
        expiresAt,
      }),
  })

  const emailSent = res.outcome === 'sent' || res.outcome === 'duplicate'
  return NextResponse.json({
    ok: true,
    requestId,
    status: 'INFO_REQUESTED',
    expiresAt: expiresAt.toISOString(),
    emailSent,
    // Only when the email did not go out, so the admin can send the link by hand.
    uploadUrl: emailSent ? null : infoRequestUrl(token),
  })
}

class StaleStatusError extends Error {}
