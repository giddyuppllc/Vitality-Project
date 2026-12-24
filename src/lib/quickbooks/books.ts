import { prisma } from '@/lib/prisma'
import { accountingCall, type ApiResult } from './connection'
import { PROVIDER, qboLiteral } from './core'

/**
 * The bookkeeping half: every captured membership charge lands in QuickBooks
 * as a SalesReceipt linked to its QuickBooks Payments charge (TxnSource
 * IntuitPayment + the charge id), against the member's QuickBooks customer
 * and one service item, "Vitality Membership". A refund lands as a
 * RefundReceipt the same way.
 *
 * Never blocks the money path: a failure is stored on the MembershipCharge row
 * (bookError) and the renewal cron writes it again on its next run. Each write
 * looks for its DocNumber first, so a retry never books the same charge twice.
 */

export const MEMBERSHIP_ITEM_NAME = 'Vitality Membership'

const query = <T>(q: string) => accountingCall<{ QueryResponse?: T }>('GET', `/query?query=${encodeURIComponent(q)}`)
const amount = (cents: number) => Math.round(cents) / 100

/** The QuickBooks customer for a member: found by display name, else made (with their email). */
export async function findOrMakeCustomer(input: { name: string | null; email: string }): Promise<ApiResult<{ id: string }>> {
  const display = `${(input.name ?? '').trim() || input.email} (${input.email})`.replace(/:/g, '-').slice(0, 100)
  const found = await query<{ Customer?: { Id: string }[] }>(`select Id from Customer where DisplayName = ${qboLiteral(display)}`)
  if (!found.ok) return found
  const hit = found.body.QueryResponse?.Customer?.[0]
  if (hit) return { ok: true, body: { id: hit.Id }, status: 200 }
  const made = await accountingCall<{ Customer?: { Id: string } }>('POST', '/customer', {
    DisplayName: display,
    ...(input.name?.trim() ? { GivenName: input.name.trim().split(/\s+/)[0].slice(0, 100) } : {}),
    PrimaryEmailAddr: { Address: input.email },
  })
  if (!made.ok) return made
  return made.body.Customer?.Id
    ? { ok: true, body: { id: made.body.Customer.Id }, status: 200 }
    : { ok: false, why: 'QuickBooks made no customer.' }
}

/** The service item membership sales book to — found or made once, then remembered on the connection. */
async function membershipItem(): Promise<ApiResult<{ id: string }>> {
  const row = await prisma.integrationToken.findUnique({ where: { provider: PROVIDER }, select: { itemId: true } })
  if (row?.itemId) return { ok: true, body: { id: row.itemId }, status: 200 }
  const remember = async (id: string) => {
    await prisma.integrationToken.updateMany({ where: { provider: PROVIDER }, data: { itemId: id } })
    return { ok: true as const, body: { id }, status: 200 }
  }
  const found = await query<{ Item?: { Id: string }[] }>(`select Id from Item where Name = ${qboLiteral(MEMBERSHIP_ITEM_NAME)}`)
  if (!found.ok) return found
  const hit = found.body.QueryResponse?.Item?.[0]
  if (hit) return remember(hit.Id)
  const acct = await query<{ Account?: { Id: string; Name: string }[] }>(`select Id, Name from Account where AccountType = 'Income' maxresults 50`)
  if (!acct.ok) return acct
  const list = acct.body.QueryResponse?.Account ?? []
  const income = list.find((a) => /membership/i.test(a.Name)) ?? list.find((a) => /sales|services/i.test(a.Name)) ?? list[0]
  if (!income) return { ok: false, why: 'QuickBooks has no income account to book membership sales to.' }
  const made = await accountingCall<{ Item?: { Id: string } }>('POST', '/item', {
    Name: MEMBERSHIP_ITEM_NAME,
    Type: 'Service',
    IncomeAccountRef: { value: income.Id },
  })
  if (!made.ok) return made
  return made.body.Item?.Id ? remember(made.body.Item.Id) : { ok: false, why: 'QuickBooks made no item.' }
}

const ymd = (d: Date) => d.toISOString().slice(0, 10)

/** Book one captured charge as a SalesReceipt (idempotent on DocNumber = the invoice's order number). */
export async function bookCharge(chargeRowId: string): Promise<{ ok: true; id: string } | { ok: false; why: string }> {
  const ch = await prisma.membershipCharge.findUnique({
    where: { id: chargeRowId },
    include: { membership: { select: { qboCustomerId: true } } },
  })
  if (!ch) return { ok: false, why: 'charge not found' }
  if (ch.salesReceiptId) return { ok: true, id: ch.salesReceiptId }
  if (ch.status !== 'captured' && ch.status !== 'refunded') return { ok: false, why: `charge is ${ch.status}` }
  const order = await prisma.order.findUnique({
    where: { id: ch.orderId },
    select: { orderNumber: true, email: true, items: { select: { name: true }, take: 1 } },
  })
  if (!order) return { ok: false, why: 'invoice order not found' }
  const fail = async (why: string) => {
    await prisma.membershipCharge.update({ where: { id: ch.id }, data: { bookError: why.slice(0, 1000) } })
    return { ok: false as const, why }
  }
  if (!ch.membership.qboCustomerId) return fail('member has no QuickBooks customer')
  const docNumber = order.orderNumber.slice(0, 21)
  const existing = await query<{ SalesReceipt?: { Id: string }[] }>(`select Id from SalesReceipt where DocNumber = ${qboLiteral(docNumber)}`)
  if (!existing.ok) return fail(existing.why)
  let id = existing.body.QueryResponse?.SalesReceipt?.[0]?.Id ?? null
  if (!id) {
    const item = await membershipItem()
    if (!item.ok) return fail(item.why)
    const made = await accountingCall<{ SalesReceipt?: { Id: string } }>('POST', '/salesreceipt', {
      DocNumber: docNumber,
      TxnDate: ymd(ch.createdAt),
      CustomerRef: { value: ch.membership.qboCustomerId },
      BillEmail: { Address: order.email },
      PrivateNote: `Vitality Project membership. QuickBooks Payments charge ${ch.chargeId ?? ''}`.trim(),
      Line: [
        {
          Amount: amount(ch.amountCents),
          DetailType: 'SalesItemLineDetail',
          Description: order.items[0]?.name ?? 'Monthly membership',
          SalesItemLineDetail: { ItemRef: { value: item.body.id }, Qty: 1, UnitPrice: amount(ch.amountCents) },
        },
      ],
      // Link the receipt to the Payments charge, so QuickBooks matches the
      // deposit to it instead of seeing the money twice.
      TxnSource: 'IntuitPayment',
      CreditCardPayment: {
        CreditChargeInfo: { ProcessPayment: false },
        CreditChargeResponse: { CCTransId: ch.chargeId ?? undefined, Status: 'Completed' },
      },
    })
    if (!made.ok) return fail(made.why)
    id = made.body.SalesReceipt?.Id ?? null
    if (!id) return fail('QuickBooks made no sales receipt.')
  }
  await prisma.membershipCharge.update({ where: { id: ch.id }, data: { salesReceiptId: id, bookError: null } })
  return { ok: true, id }
}

/** Book a Payments refund as a RefundReceipt (idempotent on DocNumber). Best-effort. */
export async function bookRefund(input: {
  chargeRowId: string
  refundId: string
  amountCents: number
  seq: number
}): Promise<{ ok: true; id: string } | { ok: false; why: string }> {
  const ch = await prisma.membershipCharge.findUnique({
    where: { id: input.chargeRowId },
    include: { membership: { select: { qboCustomerId: true } } },
  })
  if (!ch?.membership.qboCustomerId) return { ok: false, why: 'member has no QuickBooks customer' }
  const order = await prisma.order.findUnique({ where: { id: ch.orderId }, select: { orderNumber: true, email: true } })
  if (!order) return { ok: false, why: 'invoice order not found' }
  const docNumber = `${order.orderNumber}-R${input.seq}`.slice(0, 21)
  const existing = await query<{ RefundReceipt?: { Id: string }[] }>(`select Id from RefundReceipt where DocNumber = ${qboLiteral(docNumber)}`)
  if (!existing.ok) return existing
  const hit = existing.body.QueryResponse?.RefundReceipt?.[0]?.Id
  if (hit) return { ok: true, id: hit }
  const item = await membershipItem()
  if (!item.ok) return item
  const acct = await query<{ Account?: { Id: string }[] }>(`select Id from Account where AccountSubType = 'UndepositedFunds' maxresults 1`)
  if (!acct.ok) return acct
  const deposit = acct.body.QueryResponse?.Account?.[0]?.Id
  if (!deposit) return { ok: false, why: 'QuickBooks has no Undeposited Funds account to refund from.' }
  const made = await accountingCall<{ RefundReceipt?: { Id: string } }>('POST', '/refundreceipt', {
    DocNumber: docNumber,
    CustomerRef: { value: ch.membership.qboCustomerId },
    BillEmail: { Address: order.email },
    DepositToAccountRef: { value: deposit },
    PrivateNote: `Refund of QuickBooks Payments charge ${ch.chargeId ?? ''} (refund ${input.refundId})`,
    Line: [
      {
        Amount: amount(input.amountCents),
        DetailType: 'SalesItemLineDetail',
        Description: 'Membership refund',
        SalesItemLineDetail: { ItemRef: { value: item.body.id }, Qty: 1, UnitPrice: amount(input.amountCents) },
      },
    ],
    TxnSource: 'IntuitPayment',
    CreditCardPayment: {
      CreditChargeInfo: { ProcessPayment: false },
      CreditChargeResponse: { CCTransId: input.refundId, Status: 'Completed' },
    },
  })
  if (!made.ok) return made
  const id = made.body.RefundReceipt?.Id
  return id ? { ok: true, id } : { ok: false, why: 'QuickBooks made no refund receipt.' }
}
