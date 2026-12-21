import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { makeUser, params, req, setSession } from '../helpers'
import * as eventJoin from '@/app/api/vip/events/[id]/join/route'
import * as attendanceApi from '@/app/api/admin/vip/events/[id]/attendance/route'
import * as badgesApi from '@/app/api/admin/vip/members/[id]/badges/route'
import * as invitesApi from '@/app/api/vip/invites/route'
import * as optOutApi from '@/app/api/vip/invites/optout/route'
import * as posts from '@/app/api/vip/posts/route'
import * as pollApi from '@/app/api/vip/posts/[id]/poll/route'
import * as reactions from '@/app/api/vip/reactions/route'
import * as block from '@/app/api/vip/members/[id]/block/route'
import * as account from '@/app/api/vip/account/route'
import { pointsBalance } from '@/lib/vip/points'
import { lifetimeEarned } from '@/lib/vip/badges'
import { markAttendance, recordEventJoin } from '@/lib/vip/attendance'
import { setNotificationToggle } from '@/lib/vip/notification-center'
import { hashInviteEmail, signOptOut, INVITE_DONE } from '@/lib/vip/invites'
import { NOTIFICATION_TYPES } from '@/lib/vip/notification-types'
import { listFeed } from '@/lib/vip/feed'
import { loadVipViewer } from '@/lib/vip/access'

type H = (r: NextRequest, c: { params: Promise<Record<string, unknown>> }) => Promise<Response>
type U = Awaited<ReturnType<typeof makeUser>>
const call = (fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) => (fn as H)(r, params(p))
async function as<T = Record<string, unknown>>(u: U | null, fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) {
  setSession(u)
  const res = await call(fn, r, p)
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T & { error?: string; code?: string } }
}
const live = (globalThis as unknown as { __vipDomainLive: { value: boolean } }).__vipDomainLive
let n = 0
const uniq = (s: string) => `${s} ${++n} ${Math.random().toString(36).slice(2, 7)}`
const fakeAddr = (t: string) => `zz-invitee-${t}-${Date.now().toString(36)}-${++n}@example.invalid`

beforeEach(() => {
  vi.mocked(sendEmail).mockClear()
  live.value = true
})

// ─── Event attendance roster ────────────────────────────────────────────────
describe('event attendance (lib/vip/attendance.ts)', () => {
  let admin: U, ann: U, ben: U, cy: U
  let liveEventId: string
  let futureEventId: string
  beforeAll(async () => {
    admin = await makeUser({ tag: 'att-admin', role: 'ADMIN' })
    ann = await makeUser({ tag: 'att-ann', tier: 'CLUB' })
    ben = await makeUser({ tag: 'att-ben', tier: 'PLUS' })
    cy = await makeUser({ tag: 'att-cy', tier: 'CLUB' })
    await prisma.siteSetting.upsert({ where: { key: 'vip.points.event' }, update: { value: '50' }, create: { key: 'vip.points.event', value: '50' } })
    liveEventId = (
      await prisma.vipEvent.create({
        data: { title: uniq('ZZ live session'), startsAt: new Date(Date.now() - 10 * 60e3), endsAt: new Date(Date.now() + 50 * 60e3), joinUrl: 'https://example.invalid/call', published: true },
      })
    ).id
    futureEventId = (await prisma.vipEvent.create({ data: { title: uniq('ZZ later session'), startsAt: new Date(Date.now() + 5 * 86400e3), published: true } })).id
    await prisma.vipEventRsvp.create({ data: { eventId: liveEventId, userId: ben.id, status: 'GOING' } })
  })

  it('joining live records the join and pays once; joining again pays nothing', async () => {
    setSession(ann)
    const r1 = await call(eventJoin.GET, req(`/api/vip/events/${liveEventId}/join`), { id: liveEventId })
    expect(r1.status).toBe(303)
    expect(r1.headers.get('location')).toBe('https://example.invalid/call')
    expect(await pointsBalance(ann.id)).toBe(50)
    await call(eventJoin.GET, req(`/api/vip/events/${liveEventId}/join`), { id: liveEventId })
    expect(await pointsBalance(ann.id)).toBe(50)
    const row = await prisma.vipEventAttendance.findUnique({ where: { eventId_userId: { eventId: liveEventId, userId: ann.id } } })
    expect(row?.joinedAt).toBeTruthy()
    expect(row?.status).toBeNull()
  })

  it('the team marks absent → points taken back once; repeat changes nothing; attended → paid again', async () => {
    const mark = (status: 'ATTENDED' | 'ABSENT' | null) =>
      as<{ ok: boolean; pointsDelta: number; attended: boolean }>(admin, attendanceApi.POST, req(`/api/admin/vip/events/${liveEventId}/attendance`, { body: { userId: ann.id, status } }), { id: liveEventId })
    const a = await mark('ABSENT')
    expect(a.status).toBe(200)
    expect(a.data.pointsDelta).toBe(-50)
    expect(await pointsBalance(ann.id)).toBe(0)
    expect((await mark('ABSENT')).data.pointsDelta).toBe(0)
    expect(await pointsBalance(ann.id)).toBe(0)
    // Lifetime earned counts the reversal (badges and milestones stay honest).
    expect(await lifetimeEarned(ann.id)).toBe(0)
    // Joining again while marked absent pays nothing.
    await recordEventJoin(ann.id, liveEventId)
    expect(await pointsBalance(ann.id)).toBe(0)
    const b = await mark('ATTENDED')
    expect(b.data.pointsDelta).toBe(50)
    expect(await pointsBalance(ann.id)).toBe(50)
    // Clearing the team's call: the join decides (she joined) → still attended, no change.
    const c = await mark(null)
    expect(c.data).toMatchObject({ attended: true, pointsDelta: 0 })
    expect(await pointsBalance(ann.id)).toBe(50)
  })

  it('two admins marking at once move the points exactly once', async () => {
    await Promise.all([
      markAttendance({ eventId: liveEventId, userId: ben.id, status: 'ATTENDED', actorId: admin.id }),
      markAttendance({ eventId: liveEventId, userId: ben.id, status: 'ATTENDED', actorId: admin.id }),
    ])
    expect(await pointsBalance(ben.id)).toBe(50)
    // Marked attended first, then joins: the join key is already used → no double pay.
    await recordEventJoin(ben.id, liveEventId)
    expect(await pointsBalance(ben.id)).toBe(50)
    const keys = await prisma.loyaltyTransaction.findMany({ where: { idempotencyKey: { startsWith: `event:${liveEventId}:${ben.id}` } } })
    expect(keys).toHaveLength(1)
  })

  it('points already spent cannot be taken back: 409 and nothing changes', async () => {
    await markAttendance({ eventId: liveEventId, userId: cy.id, status: 'ATTENDED', actorId: admin.id })
    expect(await pointsBalance(cy.id)).toBe(50)
    await prisma.loyaltyAccount.update({ where: { userId: cy.id }, data: { points: 10 } })
    const r = await as(admin, attendanceApi.POST, req(`/api/admin/vip/events/${liveEventId}/attendance`, { body: { userId: cy.id, status: 'ABSENT' } }), { id: liveEventId })
    expect(r.status).toBe(409)
    expect(r.data.error).toMatch(/already spent/)
    const row = await prisma.vipEventAttendance.findUnique({ where: { eventId_userId: { eventId: liveEventId, userId: cy.id } } })
    expect(row?.status).toBe('ATTENDED')
    expect(await pointsBalance(cy.id)).toBe(10)
  })

  it('a session that has not started cannot be marked; the roster lists RSVPs, joins and points', async () => {
    const early = await as(admin, attendanceApi.POST, req(`/api/admin/vip/events/${futureEventId}/attendance`, { body: { userId: ann.id, status: 'ATTENDED' } }), { id: futureEventId })
    expect(early.status).toBe(409)
    const roster = await as<{ roster: Array<{ userId: string; rsvp: string | null; joinedAt: string | null; attended: boolean; points: number }> }>(
      admin,
      attendanceApi.GET,
      req(`/api/admin/vip/events/${liveEventId}/attendance`),
      { id: liveEventId },
    )
    const by = new Map(roster.data.roster.map((r) => [r.userId, r]))
    expect(by.get(ann.id)).toMatchObject({ rsvp: null, attended: true, points: 50 })
    expect(by.get(ann.id)?.joinedAt).toBeTruthy()
    expect(by.get(ben.id)).toMatchObject({ rsvp: 'GOING', attended: true, points: 50 })
  })

  it('members cannot read or change the roster', async () => {
    expect((await as(ann, attendanceApi.GET, req(`/api/admin/vip/events/${liveEventId}/attendance`), { id: liveEventId })).status).toBe(401)
    expect((await as(ann, attendanceApi.POST, req(`/api/admin/vip/events/${liveEventId}/attendance`, { body: { userId: ann.id, status: 'ATTENDED' } }), { id: liveEventId })).status).toBe(401)
  })
})

// ─── Badges ─────────────────────────────────────────────────────────────────
describe('team badges (award / revoke)', () => {
  let admin: U, mem: U
  beforeAll(async () => {
    admin = await makeUser({ tag: 'bdg-admin', role: 'ADMIN' })
    mem = await makeUser({ tag: 'bdg-mem', tier: 'CLUB' })
  })
  const post = (u: U | null, body: Record<string, unknown>, id = mem.id) => as<{ awarded?: boolean; badgeKey: string }>(u, badgesApi.POST, req(`/api/admin/vip/members/${id}/badges`, { body }), { id })

  it('awards a preset once, a custom team badge, and revokes', async () => {
    const a = await post(admin, { op: 'award', badgeKey: 'team.community_helper' })
    expect(a.data).toMatchObject({ awarded: true, badgeKey: 'team.community_helper' })
    expect((await post(admin, { op: 'award', badgeKey: 'team.community_helper' })).data.awarded).toBe(false)
    const c = await post(admin, { op: 'award', label: 'Workshop host' })
    expect(c.data.badgeKey).toBe('team:workshop_host')
    expect(await prisma.vipUserBadge.count({ where: { userId: mem.id } })).toBe(2)
    expect((await post(admin, { op: 'revoke', badgeKey: 'team:workshop_host' })).status).toBe(200)
    expect((await post(admin, { op: 'revoke', badgeKey: 'team:workshop_host' })).status).toBe(404)
    expect(await prisma.auditLog.count({ where: { action: { in: ['vip.badge.award', 'vip.badge.revoke'] }, entityId: mem.id } })).toBe(3)
  })

  it('rejects unknown presets, empty names and missing members; members get 401', async () => {
    expect((await post(admin, { op: 'award', badgeKey: 'made.up' })).status).toBe(400)
    expect((await post(admin, { op: 'award', label: '   ' })).status).toBe(400)
    expect((await post(admin, { op: 'award', badgeKey: 'team.ambassador' }, 'nobody')).status).toBe(404)
    expect((await post(mem, { op: 'award', badgeKey: 'team.ambassador' })).status).toBe(401)
    expect((await post(null, { op: 'revoke', badgeKey: 'team.community_helper' })).status).toBe(401)
  })
})

// ─── Invite a friend ────────────────────────────────────────────────────────
describe('email a friend the invite link (referral.invite)', () => {
  let ann: U, ben: U, suspended: U, existing: U
  beforeAll(async () => {
    ann = await makeUser({ tag: 'inv-ann', tier: 'CLUB' })
    ben = await makeUser({ tag: 'inv-ben', tier: 'PLUS' })
    suspended = await makeUser({ tag: 'inv-sus', tier: 'CLUB', suspended: true })
    existing = await makeUser({ tag: 'inv-existing' })
  })
  const invite = (u: U | null, email: string) => as<{ message?: string }>(u, invitesApi.POST, req('/api/vip/invites', { body: { email } }))

  it('is a registered email type that starts OFF; while off nothing is sent', async () => {
    const t = NOTIFICATION_TYPES.find((x) => x.key === 'referral.invite')!
    expect(t).toMatchObject({ email: true, inApp: false, defaultEmail: false, status: 'new' })
    const r = await invite(ann, fakeAddr('off'))
    expect(r.status).toBe(403)
    expect(r.data.code).toBe('invites_off')
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('switched on: sends one email with the referral link, an opt-out link and the one-click header; stores only a hash', async () => {
    await setNotificationToggle('referral.invite', 'email', true)
    const addr = fakeAddr('ok')
    const r = await invite(ann, addr.toUpperCase())
    expect(r.status).toBe(200)
    expect(r.data.message).toBe(INVITE_DONE)
    expect(sendEmail).toHaveBeenCalledTimes(1)
    const arg = vi.mocked(sendEmail).mock.calls[0][0] as { to: string; subject: string; html: string; headers: Record<string, string> }
    expect(arg.to).toBe(addr)
    expect(arg.subject).toMatch(/invited you to The Vitality Project Clubhouse/)
    expect(arg.html).toContain('/membership?ref=')
    expect(arg.html).toContain('/invite-optout?')
    expect(arg.headers['List-Unsubscribe']).toContain('/api/vip/invites/optout?')
    const rows = await prisma.vipInvite.findMany({ where: { senderId: ann.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'SENT', emailHash: hashInviteEmail(addr) })
    expect(JSON.stringify(rows)).not.toContain(addr)
    expect(await prisma.vipNotificationDelivery.count({ where: { type: 'referral.invite', userId: ann.id, status: 'SENT' } })).toBe(1)

    // The same address again, from anyone, within 30 days → refused.
    const again = await invite(ben, addr)
    expect(again.status).toBe(409)
    expect(sendEmail).toHaveBeenCalledTimes(1)
  })

  it('existing accounts and your own address: same answer, no email (no account enumeration)', async () => {
    const r = await invite(ann, existing.email)
    expect(r.status).toBe(200)
    expect(r.data.message).toBe(INVITE_DONE)
    expect(sendEmail).not.toHaveBeenCalled()
    expect((await invite(ann, ann.email)).status).toBe(400)
    expect((await invite(ann, 'not-an-address')).status).toBe(400)
  })

  it('the opt-out link needs a valid signature; after it, invites to that address are never sent', async () => {
    const addr = fakeAddr('optout')
    const h = hashInviteEmail(addr)
    const bad = await call(optOutApi.POST, req('/api/vip/invites/optout', { body: { h, t: 'forged' } }))
    expect(bad.status).toBe(400)
    const ok = await call(optOutApi.POST, req(`/api/vip/invites/optout?h=${h}&t=${encodeURIComponent(signOptOut(h))}`, { method: 'POST' }))
    expect(ok.status).toBe(200)
    // idempotent
    expect((await call(optOutApi.POST, req('/api/vip/invites/optout', { body: { h, t: signOptOut(h) } }))).status).toBe(200)
    const r = await invite(ben, addr)
    expect(r.status).toBe(200)
    expect(sendEmail).not.toHaveBeenCalled()
    expect(await prisma.vipInvite.findFirst({ where: { emailHash: h }, select: { status: true } })).toEqual({ status: 'SKIPPED' })
  })

  it('limits: 10 a day per member (database), the per-member limiter, and the held domain', async () => {
    const heavy = await makeUser({ tag: 'inv-heavy', tier: 'CLUB' })
    await prisma.vipInvite.createMany({ data: Array.from({ length: 10 }, (_, i) => ({ senderId: heavy.id, emailHash: `zz${i}${heavy.id}`, status: 'SENT' })) })
    const r = await invite(heavy, fakeAddr('heavy'))
    expect(r.status).toBe(429)
    expect(r.data.error).toMatch(/10 invites a day/)

    const quick = await makeUser({ tag: 'inv-quick', tier: 'CLUB' })
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) statuses.push((await invite(quick, fakeAddr(`q${i}`))).status)
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true)
    expect(statuses[10]).toBe(429)

    live.value = false
    const held = await invite(ben, fakeAddr('held'))
    expect(held.status).toBe(403)
    expect(held.data.code).toBe('invites_off')
  })

  it('suspended members and non-members cannot send', async () => {
    expect((await invite(suspended, fakeAddr('s'))).status).toBe(403)
    expect((await invite(existing, fakeAddr('x'))).status).toBe(403)
    expect((await invite(null, fakeAddr('y'))).status).toBe(401)
  })
})

// ─── Reactions + polls + Top ────────────────────────────────────────────────
describe('reactions, polls and the Top feed', () => {
  let ann: U, ben: U, cy: U, admin: U
  beforeAll(async () => {
    ann = await makeUser({ tag: 'soc-ann', tier: 'PLUS', username: 'zz_soc_ann' })
    ben = await makeUser({ tag: 'soc-ben', tier: 'CLUB', username: 'zz_soc_ben' })
    cy = await makeUser({ tag: 'soc-cy', tier: 'CLUB', username: 'zz_soc_cy' })
    admin = await makeUser({ tag: 'soc-admin', role: 'ADMIN' })
  })
  const newPost = (u: U, body: Record<string, unknown>) => as<{ id: string }>(u, posts.POST, req('/api/vip/posts', { body }))
  const react = (u: U, body: Record<string, unknown>) => as<{ liked: boolean; kind: string | null; count: number; counts: Record<string, number> }>(u, reactions.POST, req('/api/vip/reactions', { body }))
  const vote = (u: U, postId: string, optionId: string | null) =>
    as<{ poll: { total: number; myOptionId: string | null; showResults: boolean; options: Array<{ id: string; votes: number }> } }>(u, pollApi.POST, req(`/api/vip/posts/${postId}/poll`, { body: { optionId } }), { id: postId })

  it('one reaction per member: picking another switches it, the same again removes it', async () => {
    const p = await newPost(ann, { body: uniq('Hit a new deadlift best today') })
    expect((await react(ben, { postId: p.data.id, kind: 'STRONG' })).data).toMatchObject({ liked: true, kind: 'STRONG', count: 1, counts: { STRONG: 1 } })
    expect((await react(cy, { postId: p.data.id })).data).toMatchObject({ kind: 'LIKE', count: 2 })
    expect((await react(ben, { postId: p.data.id, kind: 'CELEBRATE' })).data).toMatchObject({ kind: 'CELEBRATE', count: 2, counts: { CELEBRATE: 1, LIKE: 1 } })
    expect(await prisma.vipReaction.count({ where: { postId: p.data.id, userId: ben.id } })).toBe(1)
    expect((await react(ben, { postId: p.data.id, kind: 'CELEBRATE' })).data).toMatchObject({ liked: false, kind: null, count: 1 })
    expect((await react(ben, { postId: p.data.id, kind: 'NOPE' })).status).toBe(400)
    // The feed carries the viewer's reaction and per-kind counts.
    const viewer = (await loadVipViewer(cy.id))!
    const feed = await listFeed({ viewer, authorId: ann.id })
    const card = feed.posts.find((x) => x.id === p.data.id)!
    expect(card).toMatchObject({ myReaction: 'LIKE', likeCount: 1, reactionCounts: { LIKE: 1 } })
    // Only the first reaction notifies (switching kinds adds nothing).
    expect(await prisma.vipNotification.count({ where: { userId: ann.id, type: 'LIKE', postId: p.data.id } })).toBe(1)
  })

  it('polls: validated at creation, options filtered, results after voting, move / remove the vote', async () => {
    expect((await newPost(ann, { body: uniq('Which?'), poll: { options: ['Only one'] } })).status).toBe(400)
    const dup = await newPost(ann, { body: uniq('Which?'), poll: { options: ['Same', 'same '] } })
    expect(dup.status).toBe(400)
    expect(dup.data.error).toMatch(/different/)
    const blocked = await newPost(ann, { body: uniq('Best way?'), poll: { options: ['DM me for prices', 'Other'] } })
    expect(blocked.status).toBe(422)

    const p = await newPost(ann, { body: uniq('Morning or evening training?'), poll: { options: ['Morning', 'Evening', 'Whenever'], closesInDays: 3 } })
    expect(p.status).toBe(201)
    const poll = await prisma.vipPoll.findUniqueOrThrow({ where: { postId: p.data.id }, include: { options: { orderBy: { sortOrder: 'asc' } } } })
    expect(poll.options.map((o) => o.label)).toEqual(['Morning', 'Evening', 'Whenever'])
    expect(poll.closesAt!.getTime()).toBeGreaterThan(Date.now() + 2.9 * 86400e3)

    const [morning, evening] = poll.options
    const v1 = await vote(ben, p.data.id, morning.id)
    expect(v1.status).toBe(200)
    expect(v1.data.poll).toMatchObject({ total: 1, myOptionId: morning.id, showResults: true })
    // Before voting, another member sees no counts; the author always does.
    const cyView = (await listFeed({ viewer: (await loadVipViewer(cy.id))!, authorId: ann.id })).posts.find((x) => x.id === p.data.id)!.poll!
    expect(cyView.showResults).toBe(false)
    expect(cyView.options.every((o) => o.votes === 0)).toBe(true)
    expect(cyView.total).toBe(1)
    const annView = (await listFeed({ viewer: (await loadVipViewer(ann.id))!, authorId: ann.id })).posts.find((x) => x.id === p.data.id)!.poll!
    expect(annView.showResults).toBe(true)
    expect(annView.options[0].votes).toBe(1)

    const moved = await vote(ben, p.data.id, evening.id)
    expect(moved.data.poll.options.find((o) => o.id === evening.id)!.votes).toBe(1)
    expect(moved.data.poll.total).toBe(1)
    expect(await prisma.vipPollVote.count({ where: { pollId: poll.id } })).toBe(1)
    const removed = await vote(ben, p.data.id, null)
    expect(removed.data.poll.total).toBe(0)

    // An option from another poll, a closed poll, a hidden post.
    const other = await newPost(cy, { body: uniq('Other poll'), poll: { options: ['A', 'B'] } })
    const otherOpt = (await prisma.vipPollOption.findFirstOrThrow({ where: { poll: { postId: other.data.id } } })).id
    expect((await vote(ben, p.data.id, otherOpt)).status).toBe(400)
    await prisma.vipPoll.update({ where: { id: poll.id }, data: { closesAt: new Date(Date.now() - 1000) } })
    expect((await vote(ben, p.data.id, morning.id)).status).toBe(409)
    await prisma.vipPost.update({ where: { id: other.data.id }, data: { hiddenAt: new Date() } })
    expect((await vote(ben, other.data.id, otherOpt)).status).toBe(404)
  })

  it('blocks: no reacting to or voting on a blocked member’s post', async () => {
    const p = await newPost(cy, { body: uniq('Recovery day poll'), poll: { options: ['Walk', 'Stretch'] } })
    const opt = (await prisma.vipPollOption.findFirstOrThrow({ where: { poll: { postId: p.data.id } } })).id
    expect((await as(cy, block.POST, req(`/api/vip/members/${ann.id}/block`, { method: 'POST' }), { id: ann.id })).status).toBe(200)
    expect((await vote(ann, p.data.id, opt)).status).toBe(404)
    expect((await react(ann, { postId: p.data.id, kind: 'SUPPORT' })).status).toBe(404)
    await as(cy, block.DELETE, req(`/api/vip/members/${ann.id}/block`, { method: 'DELETE' }), { id: ann.id })
    expect((await vote(ann, p.data.id, opt)).status).toBe(200)
  })

  it('votes are rate limited per member', async () => {
    const p = await newPost(admin, { body: uniq('Team poll'), poll: { options: ['Yes', 'No'] } })
    const [yes, no] = await prisma.vipPollOption.findMany({ where: { poll: { postId: p.data.id } }, orderBy: { sortOrder: 'asc' } })
    const spammer = await makeUser({ tag: 'soc-spam', tier: 'CLUB' })
    let last = 0
    for (let i = 0; i < 61; i++) last = (await vote(spammer, p.data.id, i % 2 ? yes.id : no.id)).status
    expect(last).toBe(429)
  })

  it('Top this week ranks by reactions and leaves out older posts', async () => {
    const author = await makeUser({ tag: 'top-author', tier: 'CLUB' })
    const mk = async (body: string, ageDays = 0) =>
      (await prisma.vipPost.create({ data: { authorId: author.id, body: uniq(body), createdAt: new Date(Date.now() - ageDays * 86400e3) } })).id
    const quiet = await mk('quiet one')
    const loud = await mk('loud one')
    const old = await mk('old but loved', 10)
    for (const u of [ann, ben, cy]) await prisma.vipReaction.create({ data: { userId: u.id, postId: loud, kind: 'LIKE' } })
    for (const u of [ann, ben, cy, admin]) await prisma.vipReaction.create({ data: { userId: u.id, postId: old, kind: 'LIKE' } })
    await prisma.vipReaction.create({ data: { userId: ann.id, postId: quiet, kind: 'LIKE' } })
    const viewer = (await loadVipViewer(admin.id))!
    const ids: string[] = []
    let cursor: string | null = null
    do {
      const page: Awaited<ReturnType<typeof listFeed>> = await listFeed({ viewer, sort: 'top', cursor })
      ids.push(...page.posts.map((p) => p.id))
      cursor = page.nextCursor
    } while (cursor)
    expect(ids.indexOf(loud)).toBeGreaterThanOrEqual(0)
    expect(ids.indexOf(loud)).toBeLessThan(ids.indexOf(quiet))
    expect(ids).not.toContain(old)
  })

  it('deleting community data erases the member’s poll votes', async () => {
    const voter = await makeUser({ tag: 'soc-erase', tier: 'CLUB' })
    const pollAuthor = await makeUser({ tag: 'soc-erase-author', tier: 'CLUB' })
    const p = await newPost(pollAuthor, { body: uniq('Erase test poll'), poll: { options: ['One', 'Two'] } })
    expect(p.status).toBe(201)
    const opt = (await prisma.vipPollOption.findFirstOrThrow({ where: { poll: { postId: p.data.id } } })).id
    await vote(voter, p.data.id, opt)
    expect(await prisma.vipPollVote.count({ where: { userId: voter.id } })).toBe(1)
    const r = await as(voter, account.POST, req('/api/vip/account', { body: { action: 'delete', confirm: 'DELETE' } }))
    expect(r.status).toBe(200)
    expect(await prisma.vipPollVote.count({ where: { userId: voter.id } })).toBe(0)
  })
})
