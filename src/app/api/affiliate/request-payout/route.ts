import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { adminAlertEmail } from '@/lib/email-templates'
import { notifyAdmin } from '@/lib/notify'
import { formatPrice } from '@/lib/utils'

// Affiliate-initiated payout request. Posts an admin notification + emails
// the configured admin so they can run the actual payout flow from
// /admin/affiliates/<id>. Throttled to one outstanding request at a time
// via a SiteSetting marker keyed by affiliateId.
export async function POST() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Sign in' }, { status: 401 })
  }

  const affiliate = await prisma.affiliate.findUnique({
    where: { userId: session.user.id },
    include: { user: { select: { name: true, email: true } } },
  })
  if (!affiliate) {
    return NextResponse.json({ error: 'No affiliate record' }, { status: 404 })
  }
  if (affiliate.status !== 'ACTIVE') {
    return NextResponse.json(
      { error: `Affiliate status is ${affiliate.status}` },
      { status: 400 },
    )
  }

  // Sum APPROVED-but-unpaid balance.
  const approved = await prisma.affiliateCommission.aggregate({
    where: { affiliateId: affiliate.id, status: 'APPROVED' },
    _sum: { amount: true },
    _count: true,
  })
  const owed = approved._sum.amount ?? 0
  if (owed <= 0) {
    return NextResponse.json(
      { error: 'No approved balance to pay out yet' },
      { status: 400 },
    )
  }

  // Throttle: 24h cooldown per affiliate.
  const marker = `payout_request_${affiliate.id}`
  const existing = await prisma.siteSetting.findUnique({ where: { key: marker } })
  if (existing) {
    try {
      const parsed = JSON.parse(existing.value ?? '{}') as { requestedAt?: string }
      const requestedAt = parsed.requestedAt ? new Date(parsed.requestedAt) : null
      if (requestedAt && Date.now() - requestedAt.getTime() < 24 * 86400e3 / 24) {
        return NextResponse.json(
          {
            error: 'Already requested in the last 24 hours — admin will follow up',
            requestedAt: requestedAt.toISOString(),
          },
          { status: 429 },
        )
      }
    } catch {
      // bad marker — fall through and overwrite
    }
  }

  const now = new Date()
  const payload = JSON.stringify({
    requestedAt: now.toISOString(),
    owedCents: owed,
    commissionCount: approved._count,
  })

  // Upsert the marker so the throttle holds.
  await prisma.siteSetting.upsert({
    where: { key: marker },
    update: { value: payload },
    create: { key: marker, value: payload },
  })

  await notifyAdmin({
    key: 'admin.affiliate_payout_request',
    dedupeKey: `${affiliate.id}:${now.toISOString()}`,
    inapp: {
      type: 'AFFILIATE',
      title: `Payout requested: ${affiliate.code} — ${formatPrice(owed)}`,
      body: `${affiliate.user.name ?? affiliate.user.email} (code ${affiliate.code}) requested payout of ${formatPrice(owed)} across ${approved._count} approved commissions. Process from the affiliate detail page.`,
      link: `/admin/affiliates/${affiliate.id}`,
      entityType: 'Affiliate',
      entityId: affiliate.id,
    },
    // Best-effort email to ADMIN_EMAIL so the request lands in your inbox.
    email: () =>
      adminAlertEmail({
        subject: `Payout requested — ${affiliate.code} — ${formatPrice(owed)}`,
        heading: `Affiliate payout requested — ${formatPrice(owed)}`,
        intro: `${affiliate.user.name ?? affiliate.user.email} asked to be paid their approved commissions.`,
        rows: [
          ['Affiliate', affiliate.user.name ?? affiliate.user.email],
          ['Code', affiliate.code],
          ['Approved balance', formatPrice(owed)],
          ['Commissions', String(approved._count)],
        ],
        linkPath: `/admin/affiliates/${affiliate.id}`,
        linkLabel: 'Process payout',
      }),
  })

  return NextResponse.json({
    ok: true,
    requestedAt: now.toISOString(),
    owedCents: owed,
    commissionCount: approved._count,
  })
}
