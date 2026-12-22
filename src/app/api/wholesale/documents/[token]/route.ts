import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { notifyAdmin } from '@/lib/notify'
import { adminAlertEmail } from '@/lib/email-templates'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { checkDocs, findInfoRequestByToken, removeDocs, writeDocs } from '@/lib/wholesale-docs'

export const dynamic = 'force-dynamic'

const MAX_REPLY = 5000

const GONE: Record<'invalid' | 'expired' | 'used', { status: number; error: string }> = {
  invalid: { status: 404, error: 'This link is not valid. Please use the link in our most recent email.' },
  expired: { status: 410, error: 'This link has expired. Reply to our email and we will send you a new one.' },
  used: { status: 410, error: 'This link has already been used. Reply to our email if you need to send anything else.' },
}

/**
 * The wholesale applicant answers a request for more information through
 * the one-time link in their email: documents (PDF / JPG / PNG, checked by
 * content) and/or a written reply. One answer per link. The request is
 * claimed conditionally (still OPEN and unexpired), so a double submit can't
 * answer it twice; the account goes back to PENDING for review, the admin is
 * alerted, and the answer is audit-logged.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const rl = checkRateLimit(req, 'wholesale-docs', { limit: 10, windowMs: 60 * 60_000 })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)

  const { token } = await params
  const found = await findInfoRequestByToken(token)
  if (found.state !== 'open') return NextResponse.json({ error: GONE[found.state].error }, { status: GONE[found.state].status })

  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Please attach your documents and try again.' }, { status: 400 })
  const reply = String(form.get('reply') ?? '').trim()
  if (reply.length > MAX_REPLY) return NextResponse.json({ error: `Keep your note under ${MAX_REPLY} characters.` }, { status: 400 })
  const files = form.getAll('files').filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f && f.size > 0)
  if (files.length === 0 && !reply) {
    return NextResponse.json({ error: 'Attach at least one document or write a note.' }, { status: 400 })
  }

  const checked = await checkDocs(files)
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: checked.status })

  const keys = await writeDocs(checked.docs)
  const { request, account } = found
  try {
    await prisma.$transaction(async (tx) => {
      const now = new Date()
      const { count } = await tx.wholesaleInfoRequest.updateMany({
        where: { id: request.id, status: 'OPEN', expiresAt: { gt: now } },
        data: { status: 'RESPONDED', reply: reply || null, respondedAt: now },
      })
      if (count !== 1) throw new ClaimLostError()
      if (keys.length) {
        await tx.wholesaleDocument.createMany({
          data: checked.docs.map((d, i) => ({
            accountId: account.id,
            requestId: request.id,
            storageKey: keys[i],
            fileName: d.fileName,
            mimeType: d.mime,
            sizeBytes: d.buf.length,
          })),
        })
      }
      // Back to the review queue — only from INFO_REQUESTED (an admin may
      // have approved or rejected meanwhile; that decision stands).
      await tx.wholesaleAccount.updateMany({ where: { id: account.id, status: 'INFO_REQUESTED' }, data: { status: 'PENDING' } })
    })
  } catch (err) {
    await removeDocs(keys)
    if (err instanceof ClaimLostError) return NextResponse.json({ error: GONE.used.error }, { status: 410 })
    throw err
  }

  await logAudit({
    userId: account.userId,
    userEmail: account.email,
    action: 'wholesale.info_received',
    entityType: 'WholesaleAccount',
    entityId: account.id,
    metadata: {
      requestId: request.id,
      documents: checked.docs.map((d) => ({ fileName: d.fileName, sizeBytes: d.buf.length })),
      replied: !!reply,
    },
  })

  const docCount = checked.docs.length
  const summary = `${docCount} document${docCount === 1 ? '' : 's'}${reply ? ' and a note' : ''}`
  await notifyAdmin({
    key: 'admin.wholesale_info_received',
    dedupeKey: request.id,
    inapp: {
      type: 'WHOLESALE',
      title: `Wholesale documents received: ${account.businessName}`,
      body: `${account.contactName} · ${account.email} sent ${summary}. Back in the review queue.`,
      link: `/admin/wholesale/${account.id}`,
      entityType: 'WholesaleAccount',
      entityId: account.id,
    },
    email: () =>
      adminAlertEmail({
        subject: `[Wholesale] Documents received — ${account.businessName}`,
        heading: 'A wholesale applicant sent the information you asked for',
        intro: `${account.businessName} sent ${summary}. The account is back in the review queue.`,
        rows: [
          ['Business', account.businessName],
          ['Contact', `${account.contactName} · ${account.email}`],
          ['Documents', String(docCount)],
          ['Note', reply ? (reply.length > 400 ? `${reply.slice(0, 400)}…` : reply) : null],
        ],
        linkPath: `/admin/wholesale/${account.id}`,
        linkLabel: 'Review in admin',
      }),
    replyTo: account.email,
  })

  return NextResponse.json({ ok: true, documents: docCount })
}

class ClaimLostError extends Error {}
