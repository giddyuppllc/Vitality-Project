import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { notifyAdmin, notifyEmail } from '@/lib/notify'
import { wholesaleInquiryAdminAlert, wholesaleInquiryReceived } from '@/lib/email-templates'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { verifyTurnstile } from '@/lib/turnstile'
import { inquirySchema } from '@/lib/wholesale'

// One answer for every accepted inquiry, whether it created, updated or left
// alone an account — so the form can't be used to learn which emails already
// have a (possibly approved) wholesale account.
const accepted = () =>
  NextResponse.json({
    ok: true,
    message: "Thank you — we've received your inquiry and will be in touch by email.",
  })

/**
 * Public "Inquire about wholesale" form (/wholesale).
 *  - new email            → WholesaleAccount PENDING
 *  - PENDING / REJECTED   → details refreshed, status PENDING (re-review)
 *  - INFO_REQUESTED       → details refreshed, still waiting on their documents
 *  - APPROVED / SUSPENDED → nothing is changed
 */
export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, 'wholesale-inquire', { limit: 5, windowMs: 60 * 60_000 })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)

  const body = await req.json().catch(() => null)
  const parsed = inquirySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Please check the form.' }, { status: 400 })
  }
  const d = parsed.data

  const captchaOk = await verifyTurnstile(
    d.turnstileToken,
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
  )
  if (!captchaOk) {
    return NextResponse.json({ error: 'Verification failed. Please try again.' }, { status: 400 })
  }

  const fields = {
    businessName: d.businessName,
    contactName: d.contactName,
    phone: d.phone,
    website: d.website,
    businessType: d.businessType,
    shippingState: d.shippingState,
    expectedVolume: d.expectedVolume,
    message: d.message,
  }

  try {
    const existing = await prisma.wholesaleAccount.findUnique({ where: { email: d.email } })
    if (existing && (existing.status === 'APPROVED' || existing.status === 'SUSPENDED')) {
      return accepted()
    }

    let accountId: string
    let reapplied = false
    if (existing) {
      // Conditional on the status we read, so an approval landing in between
      // is never overwritten.
      const { count } = await prisma.wholesaleAccount.updateMany({
        where: { id: existing.id, status: existing.status },
        data: { ...fields, status: existing.status === 'INFO_REQUESTED' ? 'INFO_REQUESTED' : 'PENDING' },
      })
      if (count !== 1) return accepted()
      accountId = existing.id
      reapplied = true
    } else {
      try {
        const created = await prisma.wholesaleAccount.create({ data: { email: d.email, ...fields } })
        accountId = created.id
      } catch {
        // Lost a race with a parallel submit for the same email.
        return accepted()
      }
    }

    // One notice per submission: keyed on the account's write time, so a
    // re-submitted (updated) inquiry alerts again but a retry never doubles.
    const stamp = (await prisma.wholesaleAccount.findUnique({ where: { id: accountId }, select: { updatedAt: true } }))
      ?.updatedAt.getTime() ?? Date.now()
    const dedupeKey = `${accountId}:${stamp}`
    await notifyAdmin({
      key: 'admin.wholesale_inquiry',
      dedupeKey,
      inapp: {
        type: 'WHOLESALE',
        title: `${reapplied ? 'Updated' : 'New'} wholesale inquiry: ${d.businessName}`,
        body: `${d.contactName} · ${d.email} · ${d.expectedVolume}`,
        link: `/admin/wholesale/${accountId}`,
        entityType: 'WholesaleAccount',
        entityId: accountId,
      },
      email: () => wholesaleInquiryAdminAlert({ accountId, email: d.email, reapplied, ...fields }),
      replyTo: d.email,
    })
    // Acknowledge to the business (fire-and-forget).
    await notifyEmail({
      key: 'wholesale.inquiry_received',
      dedupeKey,
      to: d.email,
      content: () => wholesaleInquiryReceived({ contactName: d.contactName, businessName: d.businessName }),
    })

    return accepted()
  } catch (err) {
    console.error('[wholesale/inquire] failed:', err)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
