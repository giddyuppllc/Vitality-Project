import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { confirmOrderPayment } from '@/lib/order-payment'

// Admin-only. Flips a Zelle order from UNPAID -> PAID, fires fulfillment
// routing, and emails the customer that we received their payment
// (lib/order-payment: the same pipeline a $0 member-credit order runs).
// Idempotent: if already PAID, returns 200 with a no-op result.
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const r = await confirmOrderPayment(id, {
    actor: { userId: session.user.id, userEmail: session.user.email },
    // A manually-confirmed Zelle deposit, so the audit trail shows it wasn't a card transaction.
    paymentId: `zelle_manual_${Date.now().toString(36)}`,
    source: 'admin mark-paid',
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r)
}
