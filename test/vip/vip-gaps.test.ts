import { beforeAll, describe, expect, it } from 'vitest'
import type { NextRequest } from 'next/server'
import { renderToStaticMarkup } from 'react-dom/server'
import { prisma } from '@/lib/prisma'
import { makeUser, params, req, setSession } from '../helpers'
import * as posts from '@/app/api/vip/posts/route'
import * as postApi from '@/app/api/vip/posts/[id]/route'
import * as comments from '@/app/api/vip/posts/[id]/comments/route'
import * as spaceApi from '@/app/api/vip/spaces/[slug]/route'
import * as teamLine from '@/app/api/vip/team-line/route'
import * as teamThread from '@/app/api/vip/team-line/[id]/route'
import * as eventQuestions from '@/app/api/vip/events/[id]/questions/route'
import * as adminTeamLine from '@/app/api/admin/vip/team-line/route'
import * as adminEventQuestions from '@/app/api/admin/vip/events/[id]/questions/route'
import * as adminLevels from '@/app/api/admin/vip/levels/route'
import * as adminSpaces from '@/app/api/admin/vip/spaces/route'
import * as adminSpace from '@/app/api/admin/vip/spaces/[id]/route'
import { loadVipViewer } from '@/lib/vip/access'
import { listFeed } from '@/lib/vip/feed'
import { canSeeSpace, hiddenSpaceIds, listSpaceCards } from '@/lib/vip/spaces'
import { loadDashboard } from '@/lib/vip/dashboard'
import { memberActivity } from '@/lib/vip/social'
import { buildInclusions, getLevelInclusions, inclusionsUpTo, parseExtraLines, parseTeamLine, teamLineOpen, TEAM_LINE_KEY } from '@/lib/vip/levels'
import { sortForTeam, takesQuestions } from '@/lib/vip/event-questions'
import { tierBullets } from '@/lib/vip/copy'
import { DEFAULT_TIER_LABELS } from '@/lib/membership-tiers'
import { visibleNav } from '@/lib/vip/nav'
import { notificationType } from '@/lib/vip/notification-types'
import MembershipPage from '@/app/vip/(club)/membership/page'
import TeamLinePage from '@/app/vip/(club)/team-line/page'

type H = (r: NextRequest, c: { params: Promise<Record<string, unknown>> }) => Promise<Response>
type U = Awaited<ReturnType<typeof makeUser>>
async function as<T = Record<string, unknown>>(u: U | null, fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) {
  setSession(u ? { ...u, role: u.role } : null)
  const res = await (fn as H)(r, params(p))
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T & { error?: string } }
}
const viewerOf = async (u: U) => (await loadVipViewer(u.id))!
const html = (el: unknown) => renderToStaticMarkup(el as React.ReactElement)
const stamp = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// ─── Level-gated spaces ─────────────────────────────────────────────────────
describe('level-gated spaces (vip_spaces.minTier)', () => {
  let admin: U, club: U, plus: U, premium: U
  let slug: string, spaceId: string, postId: string
  beforeAll(async () => {
    admin = await makeUser({ tag: 'lg-admin', role: 'ADMIN' })
    club = await makeUser({ tag: 'lg-club', tier: 'CLUB' })
    plus = await makeUser({ tag: 'lg-plus', tier: 'PLUS' })
    premium = await makeUser({ tag: 'lg-prem', tier: 'PREMIUM' })
    slug = `zz-inner-${stamp()}`
    const created = await as<{ space: { id: string; minTier: string | null } }>(admin, adminSpaces.POST, req('/api/admin/vip/spaces', { body: { name: `ZZ Inner ${slug}`, slug, minTier: 'PREMIUM' } }))
    expect(created.status).toBe(201)
    expect(created.data.space.minTier).toBe('PREMIUM')
    spaceId = created.data.space.id
    postId = (await prisma.vipPost.create({ data: { authorId: premium.id, spaceId, body: `inner circle note ${slug}` } })).id
  })

  it('members below the level never see the posts — feed, the space feed, post detail, comments', async () => {
    const c = await viewerOf(club)
    expect(await hiddenSpaceIds(c)).toContain(spaceId)
    expect(await canSeeSpace(c, spaceId)).toBe(false)
    const all = await listFeed({ viewer: c })
    expect(all.posts.some((p) => p.id === postId)).toBe(false)
    const inSpace = await listFeed({ viewer: c, space: slug })
    expect(inSpace.posts.length + inSpace.pinned.length).toBe(0)
    expect((await as(club, postApi.GET, req(`/api/vip/posts/${postId}`), { id: postId })).status).toBe(404)
    expect((await as(club, comments.POST, req(`/api/vip/posts/${postId}/comments`, { body: { body: 'sneaky' } }), { id: postId })).status).toBe(404)
    // Plus is below Premium too.
    expect(await canSeeSpace(await viewerOf(plus), spaceId)).toBe(false)
  })

  it('they see the space as locked with its level, and cannot join or post into it', async () => {
    const card = (await listSpaceCards(await viewerOf(club))).find((s) => s.id === spaceId)!
    expect(card.tierLocked).toBe(true)
    expect(card.minTier).toBe('PREMIUM')
    const join = await as(club, spaceApi.POST, req(`/api/vip/spaces/${slug}`, { body: { action: 'join' } }), { slug })
    expect(join.status).toBe(403)
    const p = await as(club, posts.POST, req('/api/vip/posts', { body: { body: `trying ${slug}`, spaceId } }))
    expect(p.status).toBeGreaterThanOrEqual(400)
    expect(await prisma.vipPost.count({ where: { spaceId, authorId: club.id } })).toBe(0)
  })

  it('members at the level and the team see and post', async () => {
    const pv = await viewerOf(premium)
    expect(await canSeeSpace(pv, spaceId)).toBe(true)
    expect((await listFeed({ viewer: pv, space: slug })).posts.some((p) => p.id === postId)).toBe(true)
    expect((await listSpaceCards(pv)).find((s) => s.id === spaceId)!.tierLocked).toBe(false)
    expect((await as(premium, spaceApi.POST, req(`/api/vip/spaces/${slug}`, { body: { action: 'join' } }), { slug })).data).toMatchObject({ status: 'ACTIVE' })
    const p = await as<{ post: { id: string } }>(premium, posts.POST, req('/api/vip/posts', { body: { body: `premium post ${slug}`, spaceId } }))
    expect(p.status).toBe(201)
    expect(await canSeeSpace(await viewerOf(admin), spaceId)).toBe(true)
  })

  it('the team changes the level; CLUB clears it', async () => {
    expect((await as(admin, adminSpace.PATCH, req(`/api/admin/vip/spaces/${spaceId}`, { method: 'PATCH', body: { minTier: 'PLUS' } }), { id: spaceId })).status).toBe(200)
    expect(await canSeeSpace(await viewerOf(plus), spaceId)).toBe(true)
    expect(await canSeeSpace(await viewerOf(club), spaceId)).toBe(false)
    await as(admin, adminSpace.PATCH, req(`/api/admin/vip/spaces/${spaceId}`, { method: 'PATCH', body: { minTier: 'CLUB' } }), { id: spaceId })
    expect((await prisma.vipSpace.findUnique({ where: { id: spaceId } }))!.minTier).toBeNull()
    expect(await canSeeSpace(await viewerOf(club), spaceId)).toBe(true)
    expect(await prisma.auditLog.count({ where: { entityId: spaceId, action: 'vip.space.update' } })).toBeGreaterThanOrEqual(2)
    await prisma.vipSpace.update({ where: { id: spaceId }, data: { minTier: 'PREMIUM' } })
  })
})

// ─── Dashboard + profile activity leaks (fixed) ─────────────────────────────
describe('member home and profile activity follow feed visibility', () => {
  it('no scheduled team post before its time, nothing from private or higher-level spaces', async () => {
    const admin = await makeUser({ tag: 'lk-admin', role: 'ADMIN' })
    const author = await makeUser({ tag: 'lk-author', tier: 'PREMIUM' })
    const reader = await makeUser({ tag: 'lk-reader', tier: 'CLUB' })
    const s = stamp()
    const priv = await prisma.vipSpace.create({ data: { slug: `zz-lk-priv-${s}`, name: 'ZZ lk private', visibility: 'PRIVATE' } })
    const gated = await prisma.vipSpace.create({ data: { slug: `zz-lk-gated-${s}`, name: 'ZZ lk gated', minTier: 'PREMIUM' } })
    const future = await prisma.vipPost.create({ data: { authorId: admin.id, body: `scheduled ${s}`, createdAt: new Date(Date.now() + 86400e3), scheduledAt: new Date(Date.now() + 86400e3) } })
    const inPriv = await prisma.vipPost.create({ data: { authorId: author.id, spaceId: priv.id, body: `private ${s}` } })
    const inGated = await prisma.vipPost.create({ data: { authorId: author.id, spaceId: gated.id, body: `gated ${s}` } })
    const open = await prisma.vipPost.create({ data: { authorId: author.id, body: `open ${s}` } })
    await prisma.vipComment.create({ data: { postId: inGated.id, authorId: author.id, body: `gated comment ${s}` } })

    const rv = await viewerOf(reader)
    const dash = await loadDashboard(rv)
    const ids = dash.posts.map((r) => r.id)
    expect(ids).not.toContain(future.id)
    expect(ids).not.toContain(inPriv.id)
    expect(ids).not.toContain(inGated.id)

    const act = await memberActivity(rv, author.id)
    const texts = act.map((a) => a.text ?? '')
    expect(texts.some((t) => t.includes(`open ${s}`))).toBe(true)
    expect(texts.some((t) => t.includes(`private ${s}`) || t.includes(`gated ${s}`) || t.includes(`gated comment ${s}`))).toBe(false)
    expect((await memberActivity(rv, admin.id)).some((a) => a.postId === future.id)).toBe(false)
    // The author's own level sees the gated post.
    expect((await memberActivity(await viewerOf(author), author.id)).some((a) => a.postId === inGated.id)).toBe(true)
    void open
  })
})

// ─── What each level includes ───────────────────────────────────────────────
describe('levels: inclusions from live content', () => {
  it('pure: groups courses, series, spaces, Team line and extra lines by the level they open at', () => {
    const inc = buildInclusions({
      courses: [{ slug: 'a', title: 'Orientation', minTier: 'CLUB' }, { slug: 'b', title: 'Foundations', minTier: 'PLUS' }, { slug: 'c', title: 'Reset', minTier: 'PREMIUM' }],
      series: [{ key: '1', title: 'Live Q&A', minTier: 'CLUB' }, { key: '2', title: 'Live Q&A', minTier: 'CLUB' }, { key: '3', title: 'Roundtable', minTier: 'PREMIUM' }],
      spaces: [{ slug: 'inner', name: 'Inner Circle', minTier: 'PREMIUM' }, { slug: 'open', name: 'Open', minTier: null }],
      teamLine: 'PREMIUM',
      extras: { CLUB: [], PLUS: ['Quarterly workshop'], PREMIUM: [] },
    })
    expect(inc.CLUB.map((i) => i.label)).toEqual(['Orientation course', 'Live Q&A every month'])
    expect(inc.PLUS.map((i) => i.label)).toEqual(['Foundations course', 'Quarterly workshop'])
    expect(inc.PREMIUM.map((i) => i.label)).toEqual(['Reset course', 'Roundtable every month', 'The # Inner Circle space', 'Team line: a direct line to the Vitality team'])
    expect(inclusionsUpTo(inc, 'PLUS').length).toBe(4)
    const bullets = tierBullets('PREMIUM', { monthlyCreditCents: 5000, discountPct: 15, freeShipping: true }, DEFAULT_TIER_LABELS, inc)
    expect(bullets[0]).toBe(`Everything in ${DEFAULT_TIER_LABELS.PLUS}`)
    expect(bullets).toContain('Reset course')
    expect(bullets).toContain('$50 store credit on the 1st of every month')
    expect(buildInclusions({ courses: [], series: [], spaces: [], teamLine: 'OFF', extras: { CLUB: [], PLUS: [], PREMIUM: [] } }).PREMIUM).toEqual([])
  })

  it('parsing: Team line level and extra lines', () => {
    expect(parseTeamLine(undefined)).toBe('PREMIUM')
    expect(parseTeamLine('off')).toBe('OFF')
    expect(parseTeamLine('plus')).toBe('PLUS')
    expect(parseTeamLine('nonsense')).toBe('PREMIUM')
    expect(parseExtraLines('  a  \n\n b \r\n' + 'x'.repeat(300))).toEqual(['a', 'b', 'x'.repeat(120)])
    expect(teamLineOpen('PREMIUM', 'PLUS')).toBe(false)
    expect(teamLineOpen('PLUS', 'PREMIUM')).toBe(true)
    expect(teamLineOpen('OFF', 'PREMIUM')).toBe(false)
    expect(teamLineOpen('OFF', 'NONE', true)).toBe(true)
  })

  it('from the database: a published course, a monthly series and a gated space appear; drafts and purchase-only courses do not', async () => {
    const s = stamp()
    await prisma.vipCourse.create({ data: { slug: `zz-lv-${s}`, title: `ZZ Level Course ${s}`, minTier: 'PLUS', published: true } })
    await prisma.vipCourse.create({ data: { slug: `zz-lv-d-${s}`, title: `ZZ Draft ${s}`, minTier: 'PLUS', published: false } })
    await prisma.vipCourse.create({ data: { slug: `zz-lv-p-${s}`, title: `ZZ Paid ${s}`, minTier: 'PLUS', published: true, purchaseOnly: true } })
    await prisma.vipEvent.create({ data: { title: `ZZ Series ${s}`, startsAt: new Date(Date.now() + 5 * 86400e3), minTier: 'PREMIUM', published: true, repeatMonthly: true } })
    await prisma.vipSpace.create({ data: { slug: `zz-lv-sp-${s}`, name: `ZZ Lv Space ${s}`, minTier: 'PLUS' } })
    const inc = await getLevelInclusions()
    const plus = inc.PLUS.map((i) => i.label)
    expect(plus).toContain(`ZZ Level Course ${s} course`)
    expect(plus).toContain(`The # ZZ Lv Space ${s} space`)
    expect(plus.some((l) => l.includes(`ZZ Draft ${s}`) || l.includes(`ZZ Paid ${s}`))).toBe(false)
    expect(inc.PREMIUM.map((i) => i.label)).toContain(`ZZ Series ${s} every month`)
  })

  it('admin saves the Team line level and extra lines (audit-logged); members cannot', async () => {
    const admin = await makeUser({ tag: 'lv-admin', role: 'ADMIN' })
    const member = await makeUser({ tag: 'lv-member', tier: 'PREMIUM' })
    expect((await as(member, adminLevels.PUT, req('/api/admin/vip/levels', { method: 'PUT', body: { teamLine: 'CLUB' } }))).status).toBe(401)
    const r = await as(admin, adminLevels.PUT, req('/api/admin/vip/levels', { method: 'PUT', body: { teamLine: 'PLUS', extras: { PLUS: ['Monthly form check'] } } }))
    expect(r.status).toBe(200)
    const got = await as<{ teamLine: string; extras: Record<string, string[]>; inclusions: Record<string, Array<{ label: string }>> }>(admin, adminLevels.GET, req('/api/admin/vip/levels'))
    expect(got.data.teamLine).toBe('PLUS')
    expect(got.data.extras.PLUS).toEqual(['Monthly form check'])
    expect(got.data.inclusions.PLUS.map((i) => i.label)).toContain('Team line: a direct line to the Vitality team')
    expect(await prisma.auditLog.count({ where: { action: 'vip.levels.update', userId: admin.id } })).toBe(1)
    const bad = await as(admin, adminLevels.PUT, req('/api/admin/vip/levels', { method: 'PUT', body: { extras: { CLUB: Array(9).fill('x') } } }))
    expect(bad.status).toBe(400)
    await as(admin, adminLevels.PUT, req('/api/admin/vip/levels', { method: 'PUT', body: { teamLine: 'PREMIUM', extras: { PLUS: [] } } }))
  })
})

// ─── Team line ──────────────────────────────────────────────────────────────
describe('Team line (direct line to the team)', () => {
  let admin: U, club: U, premium: U, other: U
  let threadId: string
  beforeAll(async () => {
    await prisma.siteSetting.deleteMany({ where: { key: TEAM_LINE_KEY } }) // default: Premium Stacks
    admin = await makeUser({ tag: 'tl-admin', role: 'ADMIN' })
    club = await makeUser({ tag: 'tl-club', tier: 'CLUB' })
    premium = await makeUser({ tag: 'tl-prem', tier: 'PREMIUM' })
    other = await makeUser({ tag: 'tl-other', tier: 'PREMIUM' })
  })

  it('below the level: listed as closed, starting a conversation is refused', async () => {
    const g = await as<{ open: boolean }>(club, teamLine.GET, req('/api/vip/team-line'))
    expect(g.data.open).toBe(false)
    expect((await as(club, teamLine.POST, req('/api/vip/team-line', { body: { subject: 'Hello', body: 'Can I ask the team something?' } }))).status).toBe(403)
    expect(visibleNav({ suspended: false, teamLine: false }).some((n) => n.href === '/team-line')).toBe(false)
    expect(visibleNav({ suspended: false, teamLine: true }).some((n) => n.href === '/team-line')).toBe(true)
    const page = html(await (setSession(club), TeamLinePage()))
    expect(page).toContain('data-testid="team-line-locked"')
  })

  it('a Premium member starts a conversation; the team is alerted in-app (email off by default)', async () => {
    const r = await as<{ id: string }>(premium, teamLine.POST, req('/api/vip/team-line', { body: { subject: 'Plan check', body: 'Could the team look over my training week?' } }))
    expect(r.status).toBe(201)
    threadId = r.data.id
    expect(notificationType('admin.teamline_message').defaultEmail).toBe(false)
    expect(notificationType('teamline.reply').defaultEmail).toBe(false)
    await new Promise((res) => setTimeout(res, 300))
    expect(await prisma.vipNotification.count({ where: { userId: admin.id, type: 'admin.teamline_message' } })).toBeGreaterThanOrEqual(1)
    expect(await prisma.vipNotificationDelivery.count({ where: { type: 'admin.teamline_message', channel: 'EMAIL', userId: admin.id } })).toBe(0)
  })

  it('only the member (and the team) can read it — anyone else gets a 404', async () => {
    expect((await as(premium, teamThread.GET, req(`/api/vip/team-line/${threadId}`), { id: threadId })).status).toBe(200)
    expect((await as(other, teamThread.GET, req(`/api/vip/team-line/${threadId}`), { id: threadId })).status).toBe(404)
    expect((await as(other, teamThread.POST, req(`/api/vip/team-line/${threadId}`, { body: { body: 'hijack' } }), { id: threadId })).status).toBe(404)
    expect((await as(premium, adminTeamLine.GET, req('/api/admin/vip/team-line'))).status).toBe(401)
  })

  it('the team replies (audit-logged, member notified as "the team"), closes; a member reply reopens', async () => {
    const inbox = await as<{ threads: Array<{ id: string; lastFrom: string }> }>(admin, adminTeamLine.GET, req('/api/admin/vip/team-line'))
    expect(inbox.data.threads.find((t) => t.id === threadId)?.lastFrom).toBe('MEMBER')
    expect((await as(admin, adminTeamLine.POST, req('/api/admin/vip/team-line', { body: { op: 'reply', id: threadId, body: 'Looks solid — add one rest day.' } }))).status).toBe(200)
    expect(await prisma.auditLog.count({ where: { action: 'vip.teamline.reply', entityId: threadId } })).toBe(1)
    const note = await prisma.vipNotification.findFirst({ where: { userId: premium.id, type: 'teamline.reply' } })
    expect(note?.href).toBe(`/team-line/${threadId}`)
    const list = await as<{ threads: Array<{ id: string; unread: boolean; lastFrom: string }> }>(premium, teamLine.GET, req('/api/vip/team-line'))
    expect(list.data.threads[0]).toMatchObject({ id: threadId, unread: true, lastFrom: 'TEAM' })
    const t = await as<{ thread: { messages: Array<{ fromTeam: boolean; body: string }> } }>(premium, teamThread.GET, req(`/api/vip/team-line/${threadId}`), { id: threadId })
    expect(t.data.thread.messages.map((m) => m.fromTeam)).toEqual([false, true])
    expect(JSON.stringify(t.data)).not.toContain(admin.email)
    expect((await as<{ threads: Array<{ unread: boolean }> }>(premium, teamLine.GET, req('/api/vip/team-line'))).data.threads[0].unread).toBe(false)

    await as(admin, adminTeamLine.POST, req('/api/admin/vip/team-line', { body: { op: 'close', id: threadId } }))
    expect((await prisma.vipTeamThread.findUnique({ where: { id: threadId } }))!.status).toBe('CLOSED')
    expect((await as(premium, teamThread.POST, req(`/api/vip/team-line/${threadId}`, { body: { body: 'One more question.' } }), { id: threadId })).status).toBe(201)
    const after = (await prisma.vipTeamThread.findUnique({ where: { id: threadId } }))!
    expect(after.status).toBe('OPEN')
    expect(after.lastFrom).toBe('MEMBER')
  })

  it('validation and the open-conversation cap', async () => {
    expect((await as(premium, teamLine.POST, req('/api/vip/team-line', { body: { subject: 'x', body: 'short' } }))).status).toBe(400)
    for (let i = 0; i < 4; i++) await as(other, teamLine.POST, req('/api/vip/team-line', { body: { subject: `Topic ${i}`, body: 'A real question for the team.' } }))
    await as(other, teamLine.POST, req('/api/vip/team-line', { body: { subject: 'Topic 5', body: 'A real question for the team.' } }))
    expect((await as(other, teamLine.POST, req('/api/vip/team-line', { body: { subject: 'Topic 6', body: 'A real question for the team.' } }))).status).toBe(409)
  })

  it('the team can open it to more levels', async () => {
    await prisma.siteSetting.upsert({ where: { key: TEAM_LINE_KEY }, update: { value: 'CLUB' }, create: { key: TEAM_LINE_KEY, value: 'CLUB' } })
    expect((await as(club, teamLine.POST, req('/api/vip/team-line', { body: { subject: 'Hello team', body: 'Now I can write to you.' } }))).status).toBe(201)
    await prisma.siteSetting.deleteMany({ where: { key: TEAM_LINE_KEY } })
  })
})

// ─── Questions ahead of a live session ──────────────────────────────────────
describe('session questions', () => {
  let admin: U, club: U, premium: U
  let qa: string, roundtable: string, workshop: string, started: string
  beforeAll(async () => {
    admin = await makeUser({ tag: 'q-admin', role: 'ADMIN' })
    club = await makeUser({ tag: 'q-club', tier: 'CLUB' })
    premium = await makeUser({ tag: 'q-prem', tier: 'PREMIUM' })
    const soon = new Date(Date.now() + 3 * 86400e3)
    qa = (await prisma.vipEvent.create({ data: { title: 'ZZ Live Q&A', startsAt: soon, minTier: 'CLUB', published: true, kind: 'AMA' } })).id
    roundtable = (await prisma.vipEvent.create({ data: { title: 'ZZ Roundtable', startsAt: soon, minTier: 'PREMIUM', published: true, kind: 'AMA' } })).id
    workshop = (await prisma.vipEvent.create({ data: { title: 'ZZ Workshop', startsAt: soon, minTier: 'CLUB', published: true, kind: 'WORKSHOP' } })).id
    started = (await prisma.vipEvent.create({ data: { title: 'ZZ Started', startsAt: new Date(Date.now() - 60e3), minTier: 'CLUB', published: true, kind: 'AMA' } })).id
  })
  const ask = (u: U, id: string, body: string) => as<{ question: { id: string; status: string } }>(u, eventQuestions.POST, req(`/api/vip/events/${id}/questions`, { body: { body } }), { id })

  it('which sessions take questions', () => {
    expect(takesQuestions({ questionsEnabled: null, kind: 'AMA' })).toBe(true)
    expect(takesQuestions({ questionsEnabled: null, kind: 'OFFICE_HOURS' })).toBe(true)
    expect(takesQuestions({ questionsEnabled: null, kind: 'WORKSHOP' })).toBe(false)
    expect(takesQuestions({ questionsEnabled: true, kind: 'CLASS' })).toBe(true)
    expect(takesQuestions({ questionsEnabled: false, kind: 'AMA' })).toBe(false)
  })

  it('members ask before the start, within their level; up to three each', async () => {
    expect((await ask(club, qa, 'How should I split my training week?')).status).toBe(201)
    expect((await ask(club, roundtable, 'Can I join?')).status).toBe(403)
    expect((await ask(club, workshop, 'Any prep needed?')).status).toBe(400)
    expect((await ask(club, started, 'Too late?')).status).toBe(409)
    expect((await ask(club, qa, 'hi')).status).toBe(400)
    await ask(club, qa, 'Second question here.')
    await ask(club, qa, 'Third question here.')
    expect((await ask(club, qa, 'Fourth question here.')).status).toBe(409)
    const mine = await as<{ questions: Array<{ body: string }> }>(club, eventQuestions.GET, req(`/api/vip/events/${qa}/questions`), { id: qa })
    expect(mine.data.questions.length).toBe(3)
    // Nobody else sees them.
    expect((await as<{ questions: unknown[] }>(premium, eventQuestions.GET, req(`/api/vip/events/${qa}/questions`), { id: qa })).data.questions).toEqual([])
  })

  it('the team sees highest level first, marks answered (member notified in-app, audit-logged); members withdraw open ones', async () => {
    const p = await ask(premium, qa, 'Premium question, asked later.')
    expect(p.status).toBe(201)
    const list = await as<{ questions: Array<{ id: string; tier: string; member: { id: string } }> }>(admin, adminEventQuestions.GET, req(`/api/admin/vip/events/${qa}/questions`), { id: qa })
    expect(list.data.questions[0].tier).toBe('PREMIUM')
    expect(list.data.questions.length).toBe(4)
    const clubQ = list.data.questions.find((q) => q.member.id === club.id)!
    expect((await as(admin, adminEventQuestions.POST, req(`/api/admin/vip/events/${qa}/questions`, { body: { questionId: clubQ.id, status: 'ANSWERED' } }), { id: qa })).status).toBe(200)
    expect(await prisma.vipNotification.count({ where: { userId: club.id, type: 'event.question_answered' } })).toBe(1)
    expect(await prisma.auditLog.count({ where: { entityId: clubQ.id, action: 'vip.event.question.answered' } })).toBe(1)
    // wrong event id → 404
    expect((await as(admin, adminEventQuestions.POST, req(`/api/admin/vip/events/${workshop}/questions`, { body: { questionId: clubQ.id, status: 'HIDDEN' } }), { id: workshop })).status).toBe(404)
    // an answered question cannot be withdrawn; another member's cannot either
    expect((await as(club, eventQuestions.DELETE, req(`/api/vip/events/${qa}/questions`, { method: 'DELETE', body: { questionId: clubQ.id } }), { id: qa })).status).toBe(404)
    expect((await as(club, eventQuestions.DELETE, req(`/api/vip/events/${qa}/questions`, { method: 'DELETE', body: { questionId: p.data.question.id } }), { id: qa })).status).toBe(404)
    expect((await as(premium, eventQuestions.DELETE, req(`/api/vip/events/${qa}/questions`, { method: 'DELETE', body: { questionId: p.data.question.id } }), { id: qa })).status).toBe(200)
    expect(sortForTeam([
      { tier: 'CLUB', createdAt: '2026-01-01', status: 'OPEN' as const },
      { tier: 'PREMIUM', createdAt: '2026-01-02', status: 'ANSWERED' as const },
      { tier: 'PLUS', createdAt: '2026-01-03', status: 'OPEN' as const },
    ]).map((r) => r.tier)).toEqual(['PLUS', 'CLUB', 'PREMIUM'])
  })
})

// ─── My membership ──────────────────────────────────────────────────────────
describe('My membership page', () => {
  it('shows the level, what it opens in the Clubhouse and the store perks; higher levels with what they add', async () => {
    const plus = await makeUser({ tag: 'mm-plus', tier: 'PLUS' })
    setSession(plus)
    const out = html(await MembershipPage())
    expect(out).toContain('data-testid="membership-card"')
    expect(out).toContain('data-testid="clubhouse-inclusions"')
    expect(out).toContain('data-testid="store-perks"')
    expect(out).toContain('tier pricing with participating partners on every order')
    expect(out).toContain('data-testid="level-PREMIUM"')
    expect(out).not.toContain('data-testid="level-PLUS"')
    expect(out).not.toContain('data-testid="level-CLUB"')
    const premium = await makeUser({ tag: 'mm-prem', tier: 'PREMIUM' })
    setSession(premium)
    expect(html(await MembershipPage())).not.toContain('More at a higher level')
    setSession(null)
  })
})
