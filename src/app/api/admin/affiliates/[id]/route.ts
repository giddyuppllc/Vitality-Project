import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { affiliateApproved, affiliateDeclined } from '@/lib/email-templates'
import { notifyEmail } from '@/lib/notify'
import { logAudit } from '@/lib/audit'
import { z } from 'zod'
import { zodMessage } from '@/lib/zod-message'

const patchSchema = z.object({
  status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']).optional(),
  commissionRate: z.number().min(0).max(1).optional(),
})

// PATCH /api/admin/affiliates/[id] — update status / commission rate
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  // Parsed outside any try before — a bad body (e.g. rate 12 instead of
  // 0.12) threw and came back as an unformatted 500.
  let data: z.infer<typeof patchSchema>
  try {
    data = patchSchema.parse(await req.json())
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof z.ZodError ? zodMessage(err) : 'Invalid request' },
      { status: 400 },
    )
  }

  const before = await prisma.affiliate.findUnique({
    where: { id },
    include: { user: { select: { name: true, email: true } } },
  })
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const updated = await prisma.affiliate.update({
    where: { id },
    data,
  })

  // Send approval email when status transitions PENDING -> ACTIVE
  const becameActive =
    data.status === 'ACTIVE' && before.status !== 'ACTIVE'

  if (becameActive) {
    // Close out the matching affiliate-application lead on the board.
    await prisma.salesLead
      .updateMany({
        where: {
          source: 'affiliate_application',
          contactEmail: before.user.email.toLowerCase(),
          stage: { notIn: ['CLOSED_WON', 'CLOSED_LOST'] },
        },
        data: { stage: 'CLOSED_WON', closedAt: new Date() },
      })
      .catch(() => {})

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://vitalityproject.global'
    void notifyEmail({
      key: 'affiliate.approved',
      dedupeKey: `${id}:${updated.updatedAt.getTime()}`,
      to: before.user.email,
      userId: before.userId,
      content: () =>
        affiliateApproved({
          name: before.user.name ?? 'there',
          code: updated.code,
          dashboardUrl: `${appUrl}/account/affiliate`,
        }),
    })
  }

  // Suspending an application that was never approved = declining it.
  const declined = data.status === 'SUSPENDED' && before.status === 'PENDING'
  if (declined) {
    void notifyEmail({
      key: 'affiliate.declined',
      dedupeKey: `${id}:${updated.updatedAt.getTime()}`,
      to: before.user.email,
      userId: before.userId,
      content: () => affiliateDeclined({ name: before.user.name ?? 'there' }),
    })
  }

  await logAudit({
    userId: session.user.id ?? undefined,
    userEmail: session.user.email ?? undefined,
    action: data.status === 'ACTIVE' ? 'affiliate.approve' : declined ? 'affiliate.decline' : 'affiliate.update',
    entityType: 'Affiliate',
    entityId: id,
    metadata: JSON.stringify({
      from: { status: before.status, commissionRate: before.commissionRate },
      to: data,
    }),
  }).catch(() => {})

  return NextResponse.json({ affiliate: updated })
}

// DELETE /api/admin/affiliates/[id] — permanently remove an affiliate
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params

  const existing = await prisma.affiliate.findUnique({
    where: { id },
    include: { user: { select: { email: true } } },
  })
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  try {
    // Related links/clicks/commissions/payouts cascade via onDelete: Cascade.
    await prisma.affiliate.delete({ where: { id } })

    // Best-effort: clear any matching affiliate-application lead from the board.
    await prisma.salesLead
      .deleteMany({
        where: {
          source: 'affiliate_application',
          contactEmail: existing.user.email.toLowerCase(),
        },
      })
      .catch(() => {})

    await logAudit({
      userId: session.user.id ?? undefined,
      userEmail: session.user.email ?? undefined,
      action: 'affiliate.delete',
      entityType: 'Affiliate',
      entityId: id,
      metadata: JSON.stringify({ code: existing.code, email: existing.user.email }),
    }).catch(() => {})

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Delete affiliate error:', error)
    return NextResponse.json({ error: 'Failed to delete affiliate' }, { status: 500 })
  }
}
