import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { notifyEmail } from '@/lib/notify'
import { wholesalePricingReady } from '@/lib/email-templates'
import { quotePricingSchema } from '@/lib/wholesale'
import { zodMessage } from '@/lib/zod-message'

export const dynamic = 'force-dynamic'

/**
 * Admin: save one wholesale account's custom quote.
 *
 * The body carries only the sizes that differ from the standard wholesale
 * price — a custom price, or "off" (not offered to this account). Every other
 * size falls back to the standard price. The whole quote is replaced in one
 * transaction, conditional on the version the admin loaded
 * (pricingUpdatedAt), so two admins can't silently overwrite each other.
 *
 * An APPROVED account is emailed "your pricing is ready" (unless notify is
 * false), deduped on the save. Prices are never put in the email.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { id } = await params
  const parsed = quotePricingSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  const { version, note, lines, notify } = parsed.data

  const account = await prisma.wholesaleAccount.findUnique({ where: { id } })
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // One entry per size; every size must be a real size of that product.
  const bySize = new Map<string, (typeof lines)[number]>()
  for (const l of lines) bySize.set(`${l.productId}:${l.variantKey}`, l)
  const wanted = [...bySize.values()]
  const products = await prisma.product.findMany({
    where: { id: { in: [...new Set(wanted.map((l) => l.productId))] } },
    select: { id: true, name: true, variants: { select: { id: true } } },
  })
  for (const l of wanted) {
    const p = products.find((x) => x.id === l.productId)
    if (!p) return NextResponse.json({ error: 'One of the products no longer exists — reload and try again.' }, { status: 400 })
    const ok = l.variantKey ? p.variants.some((v) => v.id === l.variantKey) : p.variants.length === 0
    if (!ok) return NextResponse.json({ error: `A size of ${p.name} no longer exists — reload and try again.` }, { status: 400 })
  }

  const before = await prisma.wholesaleQuotePrice.findMany({
    where: { accountId: id },
    select: { productId: true, variantKey: true, price: true, offered: true },
  })
  const stamp = new Date()

  try {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.wholesaleAccount.updateMany({
        where: { id, pricingUpdatedAt: version ? new Date(version) : null },
        data: { pricingUpdatedAt: stamp, quoteNote: note },
      })
      if (count !== 1) throw new StaleQuoteError()
      await tx.wholesaleQuotePrice.deleteMany({ where: { accountId: id } })
      if (wanted.length) {
        await tx.wholesaleQuotePrice.createMany({
          data: wanted.map((l) => ({
            accountId: id,
            productId: l.productId,
            variantKey: l.variantKey,
            price: l.mode === 'custom' ? l.price : null,
            offered: l.mode === 'custom',
          })),
        })
      }
    })
  } catch (err) {
    if (err instanceof StaleQuoteError) {
      return NextResponse.json(
        { error: 'Someone else saved this pricing meanwhile — reload to see it, then make your change again.' },
        { status: 409 },
      )
    }
    throw err
  }

  // What changed, for the audit trail (quoted prices only — never cost).
  const describe = (r: { price: number | null; offered: boolean } | undefined) =>
    !r ? 'standard' : !r.offered ? 'off' : `custom:${r.price}`
  const prev = new Map(before.map((r) => [`${r.productId}:${r.variantKey}`, r]))
  const changes: Array<{ productId: string; variantKey: string; from: string; to: string }> = []
  for (const k of new Set([...prev.keys(), ...bySize.keys()])) {
    const n = bySize.get(k)
    const from = describe(prev.get(k))
    const to = describe(n ? { price: n.mode === 'custom' ? n.price : null, offered: n.mode === 'custom' } : undefined)
    if (from !== to) {
      const [productId, variantKey] = k.split(':')
      changes.push({ productId, variantKey, from, to })
    }
  }
  await logAudit({
    userId: session.user.id,
    userEmail: session.user.email,
    action: 'wholesale.pricing',
    entityType: 'WholesaleAccount',
    entityId: id,
    metadata: {
      email: account.email,
      custom: wanted.filter((l) => l.mode === 'custom').length,
      notOffered: wanted.filter((l) => l.mode === 'off').length,
      changed: changes.length,
      changes: changes.slice(0, 200),
      noteChanged: (account.quoteNote ?? null) !== note,
    },
  })

  let emailSent: boolean | null = null
  if (notify && account.status === 'APPROVED') {
    const res = await notifyEmail({
      key: 'wholesale.pricing_ready',
      dedupeKey: `${id}:pricing:${stamp.getTime()}`,
      to: account.email,
      userId: account.userId,
      content: () => wholesalePricingReady({ contactName: account.contactName, businessName: account.businessName, note }),
    })
    emailSent = res.outcome === 'sent' || res.outcome === 'duplicate'
  }

  return NextResponse.json({ ok: true, pricingUpdatedAt: stamp.toISOString(), changed: changes.length, emailSent })
}

class StaleQuoteError extends Error {}
