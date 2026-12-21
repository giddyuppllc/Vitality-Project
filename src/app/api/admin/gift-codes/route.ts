import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { csvResponse } from '@/lib/csv'
import { notifyEmail } from '@/lib/notify'
import { giftCodeIssued } from '@/lib/email-templates'
import { MAX_BATCH, MAX_GIFT_CENTS, giftCodesCsv, giftCounts, issueGiftCodes, listGiftCodes, parseGiftStatus } from '@/lib/gift-codes'

export const dynamic = 'force-dynamic'

/** GET ?status=active|redeemed|void|expired&q=&page=&format=csv */
export async function GET(req: NextRequest) {
  if (!(await adminSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const f = { status: parseGiftStatus(sp.get('status')), q: sp.get('q') }
  if (sp.get('format') === 'csv') {
    return csvResponse(await giftCodesCsv(f), `gift-codes-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  const page = Number.parseInt(sp.get('page') ?? '1', 10) || 1
  const [list, counts] = await Promise.all([listGiftCodes({ ...f, page }), giftCounts()])
  return NextResponse.json({ ...list, counts })
}

const schema = z
  .object({
    amount: z.coerce.number().positive('Enter an amount above $0').max(MAX_GIFT_CENTS / 100, `Gift codes are capped at $${MAX_GIFT_CENTS / 100}`),
    count: z.coerce.number().int().min(1).max(MAX_BATCH).default(1),
    recipientEmail: z.string().trim().email('Enter a valid recipient email').max(200).optional().or(z.literal('').transform(() => undefined)),
    note: z.string().trim().max(300).optional(),
    expiresAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick an expiry date')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    sendEmail: z.boolean().optional(),
  })
  .refine((v) => !(v.recipientEmail && v.count > 1), { message: 'A recipient email is for a single code — set the number to 1.' })
  .refine((v) => !v.sendEmail || !!v.recipientEmail, { message: 'Add a recipient email to email the code.' })

/** POST — issue one or more gift codes (admin only, audit-logged). */
export async function POST(req: NextRequest) {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid gift code' }, { status: 400 })
  const v = parsed.data
  const amountCents = Math.round(v.amount * 100)
  // End of the chosen day (UTC) so "expires 2027-01-31" still works that day.
  const expiresAt = v.expiresAt ? new Date(`${v.expiresAt}T23:59:59.999Z`) : null
  if (expiresAt && expiresAt <= new Date()) return NextResponse.json({ error: 'The expiry date is in the past' }, { status: 400 })

  const codes = await issueGiftCodes({ amountCents, count: v.count, recipientEmail: v.recipientEmail, note: v.note, expiresAt, createdById: admin.id })
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'gift_code.issue',
    entityType: 'GiftCode',
    entityId: codes.length === 1 ? codes[0].id : null,
    metadata: { count: codes.length, amountCents, recipientEmail: v.recipientEmail ?? null, expiresAt, ids: codes.map((c) => c.id) },
  })

  let emailed: string | null = null
  if (v.sendEmail && v.recipientEmail && codes.length === 1) {
    const g = codes[0]
    const r = await notifyEmail({
      key: 'account.gift_code',
      dedupeKey: g.id,
      to: v.recipientEmail,
      content: () => giftCodeIssued({ amountCents, code: g.code, expiresAt: g.expiresAt, note: g.note }),
    })
    emailed = r.outcome
  }
  return NextResponse.json({ codes: codes.map((c) => ({ id: c.id, code: c.code, amountCents: c.amountCents })), emailed }, { status: 201 })
}
