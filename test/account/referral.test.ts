import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { invalidateSiteSettings } from '@/lib/site-settings'
import { confirmOrderPayment } from '@/lib/order-payment'
import { getOrCreateReferralCode, mailboxKey, recordCustomerReferral } from '@/lib/customer-referral'
import { GET as inviteGET } from '@/app/invite/[code]/route'
import { GET as adminReferralsGET } from '@/app/api/admin/referrals/route'
import { POST as settingsPOST } from '@/app/api/admin/settings/route'
import { makeUser, params, req, setSession } from '../helpers'

async function setRewards(referrer: string, friend: string) {
  for (const [key, value] of [['referralRewardReferrer', referrer], ['referralRewardFriend', friend]]) {
    await prisma.siteSetting.upsert({ where: { key }, update: { value }, create: { key, value } })
  }
  await invalidateSiteSettings()
}

let seq = 0
async function order(userId: string, email: string, extra: { notes?: string; salesChannel?: 'WHOLESALE' } = {}) {
  seq += 1
  return prisma.order.create({
    data: { orderNumber: `ZZ-REF-${Date.now()}-${seq}`, userId, email, subtotal: 5000, total: 5000, ...extra },
  })
}
const pay = (id: string) => confirmOrderPayment(id, { actor: null, paymentId: `zz_${id}`, source: 'test', customerEmail: false })
const credit = async (userId: string) => (await prisma.storeCredit.findUnique({ where: { userId } }))?.balance ?? 0

describe('customer refer-a-friend', () => {
  beforeEach(() => setRewards('10', '15'))
  afterAll(() => setRewards('0', '0'))

  it('mailbox key folds +tags, case and Gmail dots', () => {
    expect(mailboxKey('Jane.Doe+shop@GMAIL.com')).toBe(mailboxKey('janedoe@gmail.com'))
    expect(mailboxKey('a+x@example.invalid')).toBe('a@example.invalid')
    expect(mailboxKey('a.b@example.invalid')).not.toBe(mailboxKey('ab@example.invalid'))
  })

  it('two-sided store credit on the friend’s first PAID store order — exactly once', async () => {
    const referrer = await makeUser({ tag: 'ref-a' })
    const friend = await makeUser({ tag: 'ref-b' })
    const code = await getOrCreateReferralCode(referrer.id)
    expect(await getOrCreateReferralCode(referrer.id)).toBe(code)
    expect(await recordCustomerReferral(friend.id, code.toLowerCase())).toBe('recorded')
    // Second referrer can't claim the same friend.
    const other = await makeUser({ tag: 'ref-c' })
    expect(await recordCustomerReferral(friend.id, await getOrCreateReferralCode(other.id))).toBe('ignored')

    // A membership invoice is not a store order.
    const membership = await order(friend.id, friend.email, { notes: 'MEMBERSHIP:zz-none:CLUB' })
    await pay(membership.id)
    expect(await credit(friend.id)).toBe(0)

    const o1 = await order(friend.id, friend.email)
    await pay(o1.id)
    expect(await credit(referrer.id)).toBe(1000)
    expect(await credit(friend.id)).toBe(1500)
    const row = await prisma.customerReferral.findUniqueOrThrow({ where: { referredUserId: friend.id } })
    expect(row).toMatchObject({ status: 'REWARDED', orderId: o1.id, referrerRewardCents: 1000, friendRewardCents: 1500 })

    const o2 = await order(friend.id, friend.email)
    await pay(o2.id)
    expect(await credit(referrer.id)).toBe(1000)
    expect(await credit(friend.id)).toBe(1500)
    const txns = await prisma.storeCreditTxn.count({ where: { type: 'REFERRAL_BONUS', orderId: { in: [o1.id, o2.id] } } })
    expect(txns).toBe(2)
  })

  it('never yourself; same mailbox is recorded as blocked and never rewarded', async () => {
    const me = await prisma.user.create({ data: { email: `zz-refself-${Date.now()}@example.invalid`, name: 'ZZ self' } })
    const code = await getOrCreateReferralCode(me.id)
    expect(await recordCustomerReferral(me.id, code)).toBe('ignored')
    const alias = await prisma.user.create({ data: { email: me.email.replace('@', '+alt@'), name: 'ZZ alias' } })
    expect(await recordCustomerReferral(alias.id, code)).toBe('blocked')
    const o = await order(alias.id, alias.email)
    await pay(o.id)
    expect(await credit(me.id)).toBe(0)
    expect(await credit(alias.id)).toBe(0)
  })

  it('programme off: links record nothing, and a pending friend gets no reward', async () => {
    const referrer = await makeUser({ tag: 'ref-off-a' })
    const friend = await makeUser({ tag: 'ref-off-b' })
    const code = await getOrCreateReferralCode(referrer.id)
    await recordCustomerReferral(friend.id, code)
    await setRewards('0', '0')
    const late = await makeUser({ tag: 'ref-off-late' })
    expect(await recordCustomerReferral(late.id, code)).toBe('ignored')
    const o = await order(friend.id, friend.email)
    await pay(o.id)
    expect(await credit(referrer.id)).toBe(0)
    expect((await prisma.customerReferral.findUniqueOrThrow({ where: { referredUserId: friend.id } })).status).toBe('NO_REWARD')
  })

  it('/invite/<code> remembers the code and opens signup; unknown codes just open the store', async () => {
    const referrer = await makeUser({ tag: 'ref-link' })
    const code = await getOrCreateReferralCode(referrer.id)
    const res = await inviteGET(req(`/invite/${code}`), params({ code }))
    expect(res.headers.get('location')).toContain('/auth/register?invited=1')
    expect(res.headers.get('set-cookie')).toContain(`vp_friend_ref=${code}`)
    const bad = await inviteGET(req('/invite/NOPE0000'), params({ code: 'NOPE0000' }))
    expect(bad.headers.get('location')).toContain('/products')
    expect(bad.headers.get('set-cookie')).toBeNull()
  })

  it('admin list + CSV are admin-only', async () => {
    setSession(null)
    expect((await adminReferralsGET(req('/api/admin/referrals'))).status).toBe(401)
    setSession(await makeUser({ tag: 'ref-cust' }))
    expect((await adminReferralsGET(req('/api/admin/referrals'))).status).toBe(401)
    const admin = await makeUser({ tag: 'ref-admin', role: 'ADMIN' })
    setSession({ ...admin, role: 'ADMIN' })
    const r = await adminReferralsGET(req('/api/admin/referrals?status=REWARDED'))
    const body = await r.json()
    expect(body.rows.every((x: { status: string }) => x.status === 'REWARDED')).toBe(true)
    const csv = await (await adminReferralsGET(req('/api/admin/referrals?format=csv'))).text()
    expect(csv.split('\n')[0]).toBe('created,status,reason,code,referrer_email,referrer_name,friend_email,friend_name,first_order,referrer_reward,friend_reward,rewarded_at')
  })

  it('settings validate reward amounts', async () => {
    const admin = await makeUser({ tag: 'ref-set', role: 'ADMIN' })
    setSession({ ...admin, role: 'ADMIN' })
    const bad = await settingsPOST(req('/api/admin/settings', { body: { referralRewardReferrer: '-5' } }))
    expect(bad.status).toBe(400)
    const ok = await settingsPOST(req('/api/admin/settings', { body: { referralRewardReferrer: '12.50', referralRewardFriend: '0' } }))
    expect(ok.status).toBe(200)
  })
})
