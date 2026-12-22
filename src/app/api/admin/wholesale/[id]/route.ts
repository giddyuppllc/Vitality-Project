import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { getServerSession } from 'next-auth'
import type { WholesaleStatus } from '@prisma/client'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { notifyEmail } from '@/lib/notify'
import { wholesaleApproved, wholesaleDeclined, wholesaleSuspended } from '@/lib/email-templates'
import { getWholesaleMinOrderCents } from '@/lib/wholesale'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'

const ACTIONS = ['approve', 'reject', 'suspend', 'reinstate'] as const
type Action = (typeof ACTIONS)[number]

/** Which statuses each action may start from, and where it lands. */
const TRANSITIONS: Record<Action, { from: WholesaleStatus[]; to: WholesaleStatus }> = {
  approve: { from: ['PENDING', 'INFO_REQUESTED', 'REJECTED'], to: 'APPROVED' },
  reject: { from: ['PENDING', 'INFO_REQUESTED'], to: 'REJECTED' },
  suspend: { from: ['APPROVED'], to: 'SUSPENDED' },
  reinstate: { from: ['SUSPENDED'], to: 'APPROVED' },
}

const schema = z
  .object({
    action: z.enum(ACTIONS).optional(),
    adminNotes: z.string().max(10_000).optional().nullable(),
  })
  .refine((v) => v.action !== undefined || v.adminNotes !== undefined, { message: 'Nothing to change' })

const SET_PASSWORD_TTL_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Admin: approve / reject / suspend / reinstate a wholesale account and/or
 * save admin notes. Every change is audit-logged.
 *
 * Approve links the account to the login with the same email, or creates
 * one (no password). A login without a password gets a 7-day set-password
 * link (the store's reset-password token) in the approval email.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  const { action, adminNotes } = parsed.data

  const account = await prisma.wholesaleAccount.findUnique({ where: { id } })
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const actor = { userId: session.user.id, userEmail: session.user.email }

  if (adminNotes !== undefined && (adminNotes ?? '') !== (account.adminNotes ?? '')) {
    await prisma.wholesaleAccount.update({ where: { id }, data: { adminNotes: adminNotes || null } })
    await logAudit({
      ...actor,
      action: 'wholesale.notes',
      entityType: 'WholesaleAccount',
      entityId: id,
      metadata: { email: account.email, from: account.adminNotes ?? null, to: adminNotes || null },
    })
  }

  if (!action) {
    return NextResponse.json(await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id } }))
  }

  const t = TRANSITIONS[action]
  if (!t.from.includes(account.status)) {
    return NextResponse.json(
      { error: `Can't ${action} an account that is ${account.status.toLowerCase()}.` },
      { status: 409 },
    )
  }

  let setPasswordToken: string | null = null
  let linkedUserId = account.userId
  let createdUser = false

  try {
    await prisma.$transaction(async (tx) => {
      // Conditional on the status we read — two admins can't both act.
      const { count } = await tx.wholesaleAccount.updateMany({
        where: { id, status: account.status },
        data: { status: t.to, reviewedAt: new Date(), reviewedById: session.user.id },
      })
      if (count !== 1) throw new StaleStatusError()

      if (action !== 'approve') return

      let user = account.userId
        ? await tx.user.findUnique({ where: { id: account.userId } })
        : await tx.user.findUnique({ where: { email: account.email } })
      if (!user) {
        user = await tx.user.create({
          data: { email: account.email, name: account.contactName, passwordHash: null, role: 'CUSTOMER' },
        })
        createdUser = true
      }
      // That login may already be linked to a different wholesale account.
      const other = await tx.wholesaleAccount.findFirst({ where: { userId: user.id, NOT: { id } } })
      if (other) throw new LinkedElsewhereError(other.email)

      if (!user.passwordHash) {
        setPasswordToken = randomBytes(32).toString('hex')
        await tx.user.update({
          where: { id: user.id },
          data: { resetToken: setPasswordToken, resetTokenExpiry: new Date(Date.now() + SET_PASSWORD_TTL_MS) },
        })
      }
      if (account.userId !== user.id) {
        await tx.wholesaleAccount.update({ where: { id }, data: { userId: user.id } })
      }
      linkedUserId = user.id
    })
  } catch (err) {
    if (err instanceof StaleStatusError) {
      return NextResponse.json({ error: 'This account changed meanwhile — reload and try again.' }, { status: 409 })
    }
    if (err instanceof LinkedElsewhereError) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    throw err
  }

  await logAudit({
    ...actor,
    action: `wholesale.${action}`,
    entityType: 'WholesaleAccount',
    entityId: id,
    metadata: {
      email: account.email,
      businessName: account.businessName,
      from: account.status,
      to: t.to,
      ...(action === 'approve' ? { userId: linkedUserId, createdUser, setPasswordLink: !!setPasswordToken } : {}),
    },
  })

  // Every status change tells the business. Keyed on the account + the
  // review time this action stamped, so a retry never sends twice.
  const reviewed = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id }, select: { reviewedAt: true } })
  const dedupeKey = `${id}:${action}:${reviewed.reviewedAt?.getTime() ?? Date.now()}`
  let emailSent: boolean | null = null
  if (action === 'approve' || action === 'reinstate') {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'
    const tpl = wholesaleApproved({
      contactName: account.contactName,
      businessName: account.businessName,
      setPasswordUrl: setPasswordToken ? `${baseUrl}/auth/reset-password/${setPasswordToken}?invite=1` : null,
      minOrderCents: await getWholesaleMinOrderCents(),
    })
    const res = await notifyEmail({ key: 'wholesale.approved', dedupeKey, to: account.email, userId: linkedUserId, content: tpl })
    emailSent = res.outcome === 'sent' || res.outcome === 'duplicate'
  } else if (action === 'reject') {
    const res = await notifyEmail({
      key: 'wholesale.declined',
      dedupeKey,
      to: account.email,
      content: wholesaleDeclined({ contactName: account.contactName, businessName: account.businessName }),
    })
    emailSent = res.outcome === 'sent' || res.outcome === 'duplicate'
  } else if (action === 'suspend') {
    const res = await notifyEmail({
      key: 'wholesale.suspended',
      dedupeKey,
      to: account.email,
      userId: account.userId,
      content: wholesaleSuspended({ contactName: account.contactName, businessName: account.businessName }),
    })
    emailSent = res.outcome === 'sent' || res.outcome === 'duplicate'
  }

  const updated = await prisma.wholesaleAccount.findUniqueOrThrow({ where: { id } })
  return NextResponse.json({ ...updated, emailSent })
}

class StaleStatusError extends Error {}
class LinkedElsewhereError extends Error {
  constructor(otherEmail: string) {
    super(`That login is already linked to the wholesale account for ${otherEmail}.`)
  }
}
