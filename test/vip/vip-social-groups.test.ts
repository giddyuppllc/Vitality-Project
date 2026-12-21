import { beforeAll, describe, expect, it } from 'vitest'
import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { makeUser, params, req, setSession } from '../helpers'
import * as posts from '@/app/api/vip/posts/route'
import * as post from '@/app/api/vip/posts/[id]/route'
import * as comments from '@/app/api/vip/posts/[id]/comments/route'
import * as reactions from '@/app/api/vip/reactions/route'
import * as pollApi from '@/app/api/vip/posts/[id]/poll/route'
import * as reports from '@/app/api/vip/reports/route'
import * as historyApi from '@/app/api/vip/posts/[id]/history/route'
import * as spaceApi from '@/app/api/vip/spaces/[slug]/route'
import * as spaceModerate from '@/app/api/vip/spaces/moderate/route'
import * as block from '@/app/api/vip/members/[id]/block/route'
import * as conversation from '@/app/api/vip/messages/[id]/route'
import * as messages from '@/app/api/vip/messages/route'
import * as filtersApi from '@/app/api/admin/vip/filters/route'
import * as profileApi from '@/app/api/vip/profile/route'
import { loadVipViewer } from '@/lib/vip/access'
import { getPostView, listBookmarks, listFeed } from '@/lib/vip/feed'
import { loadProfile } from '@/lib/vip/social'
import { listMembers } from '@/lib/vip/members'
import { presenceOf, touchPresence } from '@/lib/vip/presence'
import { publishScheduledPosts } from '@/lib/vip/scheduled-posts'
import { scanContent, setCustomTerms } from '@/lib/community-compliance'
import { isPublicAddress, parsePreview, previewUrlOf, safeUrl } from '@/lib/vip/link-preview'
import { renderPostBody } from '@/lib/vip/text'
import { communityInsights } from '@/lib/vip/insights'

type H = (r: NextRequest, c: { params: Promise<Record<string, unknown>> }) => Promise<Response>
type U = Awaited<ReturnType<typeof makeUser>>
const call = (fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) => (fn as H)(r, params(p))
async function as<T = Record<string, unknown>>(u: U | null, fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) {
  setSession(u)
  const res = await call(fn, r, p)
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T & { error?: string } }
}
let n = 0
const uniq = (s: string) => `${s} ${++n} ${Math.random().toString(36).slice(2, 7)}`
const viewerOf = async (u: U) => (await loadVipViewer(u.id))!

// ─── Spaces ─────────────────────────────────────────────────────────────────
describe('spaces: join, private spaces, moderators', () => {
  let admin: U, mod: U, ann: U, ben: U
  let openSlug: string, privSlug: string, privId: string
  beforeAll(async () => {
    admin = await makeUser({ tag: 'sp-admin', role: 'ADMIN' })
    mod = await makeUser({ tag: 'sp-mod', tier: 'PLUS' })
    ann = await makeUser({ tag: 'sp-ann', tier: 'CLUB' })
    ben = await makeUser({ tag: 'sp-ben', tier: 'CLUB' })
    openSlug = `zz-open-${Date.now().toString(36)}`
    privSlug = `zz-priv-${Date.now().toString(36)}`
    await prisma.vipSpace.create({ data: { slug: openSlug, name: 'ZZ Open' } })
    privId = (await prisma.vipSpace.create({ data: { slug: privSlug, name: 'ZZ Private', visibility: 'PRIVATE' } })).id
  })
  const act = (u: U, slug: string, action: string, userId?: string) => as<{ status: string | null; role?: string }>(u, spaceApi.POST, req(`/api/vip/spaces/${slug}`, { body: { action, userId } }), { slug })

  it('open space: join and leave', async () => {
    expect((await act(ann, openSlug, 'join')).data.status).toBe('ACTIVE')
    expect((await act(ann, openSlug, 'join')).data.status).toBe('ACTIVE') // idempotent
    expect((await act(ann, openSlug, 'leave')).data.status).toBeNull()
  })

  it('private space: members ask, the team appoints a moderator, the moderator approves; others never see its posts', async () => {
    // The team joins directly; a moderator must be a member first.
    expect((await act(mod, privSlug, 'join')).data.status).toBe('PENDING')
    expect((await act(mod, privSlug, 'approve', mod.id)).status).toBe(403) // can't approve yourself
    expect((await act(admin, privSlug, 'approve', mod.id)).data.status).toBe('ACTIVE')
    expect((await act(mod, privSlug, 'promote', mod.id)).status).toBe(403) // only the team appoints
    expect((await act(admin, privSlug, 'promote', mod.id)).data.role).toBe('MODERATOR')
    // The moderator and the team hear about new requests.
    expect((await act(ann, privSlug, 'join')).data.status).toBe('PENDING')
    expect(await prisma.vipNotification.count({ where: { userId: mod.id, type: 'space.join_request' } })).toBe(1)

    // A post in the private space (by the moderator).
    const p = await as<{ id: string }>(mod, posts.POST, req('/api/vip/posts', { body: { body: uniq('Members-only notes'), spaceId: privId, poll: { options: ['A', 'B'] } } }))
    expect(p.status).toBe(201)
    // A non-member can't post there either.
    expect((await as(ben, posts.POST, req('/api/vip/posts', { body: { body: uniq('let me in'), spaceId: privId } }))).status).toBe(403)

    // Pending ann and outsider ben: not in feeds, thread, saved, comments, reactions, polls, reports.
    for (const u of [ann, ben]) {
      const v = await viewerOf(u)
      expect((await listFeed({ viewer: v })).posts.map((x) => x.id)).not.toContain(p.data.id)
      expect((await listFeed({ viewer: v, space: privSlug })).posts).toHaveLength(0)
      expect(await getPostView(v, p.data.id)).toBeNull()
      expect((await as(u, post.GET, req(`/api/vip/posts/${p.data.id}`), { id: p.data.id })).status).toBe(404)
      expect((await as(u, comments.POST, req(`/api/vip/posts/${p.data.id}/comments`, { body: { body: uniq('hi') } }), { id: p.data.id })).status).toBe(404)
      expect((await as(u, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))).status).toBe(404)
      expect((await as(u, pollApi.POST, req(`/api/vip/posts/${p.data.id}/poll`, { body: { optionId: null } }), { id: p.data.id })).status).toBe(404)
      expect((await as(u, reports.POST, req('/api/vip/reports', { body: { postId: p.data.id, reason: 'x', category: 'SPAM' } }))).status).toBe(404)
    }
    await prisma.vipBookmark.create({ data: { userId: ben.id, postId: p.data.id } })
    expect((await listBookmarks({ viewer: await viewerOf(ben) })).posts.map((x) => x.id)).not.toContain(p.data.id)

    // Approved → everything opens up for ann.
    expect((await act(mod, privSlug, 'approve', ann.id)).data.status).toBe('ACTIVE')
    expect(await prisma.vipNotification.count({ where: { userId: ann.id, type: 'space.request_approved' } })).toBe(1)
    expect(await getPostView(await viewerOf(ann), p.data.id)).not.toBeNull()
    expect((await as(ann, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))).status).toBe(200)

    // The moderator removes ben's request and then ann; a moderator can't remove another moderator.
    await act(ben, privSlug, 'join')
    expect((await act(mod, privSlug, 'decline', ben.id)).data.status).toBeNull()
    expect((await act(ann, privSlug, 'remove', mod.id)).status).toBe(403)
    expect((await act(mod, privSlug, 'remove', ann.id)).data.status).toBeNull()
    expect(await getPostView(await viewerOf(ann), p.data.id)).toBeNull()
  })

  it('moderators hide posts in their own space only; never team posts', async () => {
    const inSpace = await prisma.vipPost.create({ data: { authorId: ben.id, body: uniq('ben in private'), spaceId: privId } })
    const elsewhere = await prisma.vipPost.create({ data: { authorId: ben.id, body: uniq('ben in general') } })
    const team = await prisma.vipPost.create({ data: { authorId: admin.id, body: uniq('team in private'), spaceId: privId } })
    const hide = (u: U, postId: string) => as(u, spaceModerate.POST, req('/api/vip/spaces/moderate', { body: { postId, action: 'hide' } }))
    expect((await hide(ann, inSpace.id)).status).toBe(403)
    expect((await hide(mod, elsewhere.id)).status).toBe(404)
    expect((await hide(mod, team.id)).status).toBe(403)
    expect((await hide(mod, inSpace.id)).status).toBe(200)
    expect((await prisma.vipPost.findUniqueOrThrow({ where: { id: inSpace.id } })).hiddenAt).not.toBeNull()
    expect(await prisma.auditLog.count({ where: { userId: mod.id, action: 'vip.moderation.hide_post', metadata: { contains: inSpace.id } } })).toBe(1)
  })

  it('the space page lists members, and pending requests only for moderators', async () => {
    await act(ben, privSlug, 'join')
    const asMod = await as<{ members: unknown[]; pending: Array<{ userId: string }>; canModerate: boolean }>(mod, spaceApi.GET, req(`/api/vip/spaces/${privSlug}`), { slug: privSlug })
    expect(asMod.data.canModerate).toBe(true)
    expect(asMod.data.pending.map((p) => p.userId)).toContain(ben.id)
    const asBen = await as<{ pending: unknown[]; canModerate: boolean }>(ben, spaceApi.GET, req(`/api/vip/spaces/${privSlug}`), { slug: privSlug })
    expect(asBen.data).toMatchObject({ pending: [], canModerate: false })
  })
})

// ─── Presence, mutuals, directory ───────────────────────────────────────────
// Unique per run: the directory returns at most 200 members, and the shared
// test database holds far more, so the directory checks search by this.
const DIR = `dir${Date.now().toString(36)}`

describe('presence, mutuals and the directory', () => {
  let a: U, b: U, c: U, hidden: U
  beforeAll(async () => {
    a = await makeUser({ tag: `${DIR}-a`, tier: 'CLUB' })
    b = await makeUser({ tag: `${DIR}-b`, tier: 'PLUS' })
    c = await makeUser({ tag: `${DIR}-c`, tier: 'PREMIUM' })
    hidden = await makeUser({ tag: `${DIR}-hidden`, tier: 'CLUB' })
  })

  it('presence is written at most every 5 minutes and labelled', async () => {
    await touchPresence(b.id)
    const first = (await prisma.vipProfile.findUniqueOrThrow({ where: { userId: b.id } })).lastActiveAt!
    await touchPresence(b.id)
    expect((await prisma.vipProfile.findUniqueOrThrow({ where: { userId: b.id } })).lastActiveAt!.getTime()).toBe(first.getTime())
    expect(presenceOf(new Date(), false)).toBe('now')
    expect(presenceOf(new Date(Date.now() - 3 * 3600e3), false)).toBe('today')
    expect(presenceOf(new Date(Date.now() - 3 * 86400e3), false)).toBe('week')
    expect(presenceOf(new Date(), true)).toBeNull()
  })

  it('profiles show presence (unless hidden either side) and mutual followers', async () => {
    await touchPresence(hidden.id)
    await as(hidden, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { hideActivity: true } }))
    expect((await loadProfile(await viewerOf(a), b.id))!.presence).toBe('now')
    expect((await loadProfile(await viewerOf(a), hidden.id))!.presence).toBeNull()
    // Hiding your own activity hides others' from you.
    expect((await loadProfile(await viewerOf(hidden), b.id))!.presence).toBeNull()

    // a follows c; c follows b → b's profile shows "Followed by c" to a.
    await prisma.vipFollow.createMany({ data: [{ followerId: a.id, followingId: c.id }, { followerId: c.id, followingId: b.id }] })
    const m = (await loadProfile(await viewerOf(a), b.id))!.mutuals
    expect(m.total).toBe(1)
    expect(m.people[0].id).toBe(c.id)
    // Blocked members never appear as mutuals.
    await as(a, block.POST, req(`/api/vip/members/${c.id}/block`, { method: 'POST' }), { id: c.id })
    expect((await loadProfile(await viewerOf(a), b.id))!.mutuals.total).toBe(0)
    await as(a, block.DELETE, req(`/api/vip/members/${c.id}/block`, { method: 'DELETE' }), { id: c.id })
  })

  it('directory filters: level, active this week (not hidden), new this month; sort by activity', async () => {
    const premium = await listMembers(DIR, { tier: 'PREMIUM', take: 200 })
    expect(premium.map((m) => m.id)).toContain(c.id)
    expect(premium.map((m) => m.id)).not.toContain(a.id)
    const active = (await listMembers(DIR, { filter: 'active', take: 200 })).map((m) => m.id)
    expect(active).toContain(b.id)
    expect(active).not.toContain(hidden.id)
    expect(active).not.toContain(c.id)
    await prisma.membership.update({ where: { userId: a.id }, data: { paymentConfirmedAt: new Date(Date.now() - 60 * 86400e3), startedAt: new Date(Date.now() - 60 * 86400e3) } })
    const fresh = (await listMembers(DIR, { filter: 'new', take: 200 })).map((m) => m.id)
    expect(fresh).toContain(b.id)
    expect(fresh).not.toContain(a.id)
    const byActive = (await listMembers(DIR, { sort: 'active', take: 200, withPresence: true }))
    expect(byActive.findIndex((m) => m.id === b.id)).toBeLessThan(byActive.findIndex((m) => m.id === c.id))
    expect(byActive.find((m) => m.id === hidden.id)?.presence ?? null).toBeNull()
  })
})

// ─── Posts: history, scheduling, quotes, previews ───────────────────────────
describe('edit history, scheduled team posts, quotes and link previews', () => {
  let admin: U, ann: U, ben: U
  beforeAll(async () => {
    admin = await makeUser({ tag: 'ph-admin', role: 'ADMIN' })
    ann = await makeUser({ tag: 'ph-ann', tier: 'CLUB', username: `zz_ph_ann_${Date.now().toString(36)}` })
    ben = await makeUser({ tag: 'ph-ben', tier: 'CLUB', username: `zz_ph_ben_${Date.now().toString(36)}` })
  })

  it('every edit keeps the earlier text; anyone who can see the post can read it; blocked members get 404', async () => {
    const p = await as<{ id: string }>(ann, posts.POST, req('/api/vip/posts', { body: { body: uniq('First version') } }))
    const first = (await prisma.vipPost.findUniqueOrThrow({ where: { id: p.data.id } })).body
    await as(ann, post.PATCH, req(`/api/vip/posts/${p.data.id}`, { method: 'PATCH', body: { body: uniq('Second version') } }), { id: p.data.id })
    await as(ann, post.PATCH, req(`/api/vip/posts/${p.data.id}`, { method: 'PATCH', body: { body: uniq('Third version') } }), { id: p.data.id })
    const h = await as<{ current: { body: string }; earlier: Array<{ body: string }> }>(ben, historyApi.GET, req(`/api/vip/posts/${p.data.id}/history`), { id: p.data.id })
    expect(h.status).toBe(200)
    expect(h.data.current.body).toMatch(/^Third version/)
    expect(h.data.earlier).toHaveLength(2)
    expect(h.data.earlier[1].body).toBe(first)
    await as(ann, block.POST, req(`/api/vip/members/${ben.id}/block`, { method: 'POST' }), { id: ben.id })
    expect((await as(ben, historyApi.GET, req(`/api/vip/posts/${p.data.id}/history`), { id: p.data.id })).status).toBe(404)
    await as(ann, block.DELETE, req(`/api/vip/members/${ben.id}/block`, { method: 'DELETE' }), { id: ben.id })
  })

  it('scheduled team posts: team only, hidden from members until the time, mentions sent once when live', async () => {
    const at = new Date(Date.now() + 2 * 3600e3).toISOString()
    expect((await as(ann, posts.POST, req('/api/vip/posts', { body: { body: uniq('member schedule'), scheduledFor: at } }))).status).toBe(403)
    expect((await as(admin, posts.POST, req('/api/vip/posts', { body: { body: uniq('too soon'), scheduledFor: new Date().toISOString() } }))).status).toBe(400)
    const s = await as<{ id: string; scheduledFor: string }>(admin, posts.POST, req('/api/vip/posts', { body: { body: uniq(`Session news for @${ben.username}`), scheduledFor: at } }))
    expect(s.status).toBe(201)
    expect(s.data.scheduledFor).toBe(at)
    const bv = await viewerOf(ben)
    expect((await listFeed({ viewer: bv })).posts.map((x) => x.id)).not.toContain(s.data.id)
    expect(await getPostView(bv, s.data.id)).toBeNull()
    expect((await as(ben, comments.POST, req(`/api/vip/posts/${s.data.id}/comments`, { body: { body: uniq('early') } }), { id: s.data.id })).status).toBe(404)
    const av = await viewerOf(admin)
    const mine = (await listFeed({ viewer: av })).posts.find((x) => x.id === s.data.id)
    expect(mine?.scheduled).toBe(true)
    expect(await prisma.vipNotification.count({ where: { userId: ben.id, type: 'MENTION', postId: s.data.id } })).toBe(0)

    // Time passes: the post is live and the sweep sends the mention exactly once.
    await prisma.vipPost.update({ where: { id: s.data.id }, data: { createdAt: new Date(Date.now() - 1000), scheduledAt: new Date(Date.now() - 1000) } })
    expect((await listFeed({ viewer: bv })).posts.map((x) => x.id)).toContain(s.data.id)
    await Promise.all([publishScheduledPosts(), publishScheduledPosts()])
    await publishScheduledPosts()
    expect(await prisma.vipNotification.count({ where: { userId: ben.id, type: 'MENTION', postId: s.data.id } })).toBe(1)
  })

  it('quoted lines render as an escaped block quote', () => {
    const html = renderPostBody('> Ann: <script>x</script>\n\nagreed')
    expect(html).toContain('<blockquote')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
    expect(html).toMatch(/<\/blockquote>agreed$/)
  })

  it('link previews: URL and address guards, parsing, and cached previews on cards', async () => {
    expect(safeUrl('http://example.com')).toBeNull()
    expect(safeUrl('https://user:pw@example.com')).toBeNull()
    expect(safeUrl('https://127.0.0.1/')).toBeNull()
    expect(safeUrl('https://example.com:8443/')).toBeNull()
    expect(safeUrl('https://intranet/')).toBeNull()
    expect(safeUrl('https://example.com/a')).not.toBeNull()
    for (const ip of ['10.0.0.1', '172.20.1.1', '192.168.1.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
      expect(isPublicAddress(ip), ip).toBe(false)
    }
    expect(isPublicAddress('93.184.216.34')).toBe(true)
    expect(previewUrlOf('watch https://www.youtube.com/watch?v=x and read https://example.org/paper')).toBe('https://example.org/paper')
    expect(parsePreview('<title>Plain &amp; simple</title><meta name="description" content="Desc">')).toEqual({ title: 'Plain & simple', description: 'Desc', siteName: null })

    const url = `https://example.org/zz-${Date.now()}`
    await prisma.vipLinkPreview.create({ data: { url, status: 'OK', title: 'A study worth reading', description: 'Summary', siteName: 'Example' } })
    const p = await prisma.vipPost.create({ data: { authorId: ann.id, body: `Read this ${url}` } })
    const view = await getPostView(await viewerOf(ben), p.id)
    expect(view?.linkPreview).toMatchObject({ url, title: 'A study worth reading', host: 'example.org' })
  })
})

// ─── Typing, filters, insights ──────────────────────────────────────────────
describe('typing indicator, team word lists and insights', () => {
  let admin: U, ann: U, ben: U
  beforeAll(async () => {
    admin = await makeUser({ tag: 'tf-admin', role: 'ADMIN' })
    ann = await makeUser({ tag: 'tf-ann', tier: 'CLUB' })
    ben = await makeUser({ tag: 'tf-ben', tier: 'CLUB' })
  })

  it('typing shows to the other participant only, clears on send, and outsiders get 404', async () => {
    const conv = await as<{ id: string }>(ann, messages.POST, req('/api/vip/messages', { body: { recipientId: ben.id } }))
    expect((await as(ann, conversation.PATCH, req(`/api/vip/messages/${conv.data.id}`, { method: 'PATCH', body: { typing: true } }), { id: conv.data.id })).status).toBe(200)
    const bensView = await as<{ conversation: { typing: string[] } }>(ben, conversation.GET, req(`/api/vip/messages/${conv.data.id}`), { id: conv.data.id })
    expect(bensView.data.conversation.typing).toHaveLength(1)
    const annsView = await as<{ conversation: { typing: string[] } }>(ann, conversation.GET, req(`/api/vip/messages/${conv.data.id}`), { id: conv.data.id })
    expect(annsView.data.conversation.typing).toHaveLength(0)
    await as(ann, conversation.POST, req(`/api/vip/messages/${conv.data.id}`, { body: { body: uniq('hello') } }), { id: conv.data.id })
    const after = await as<{ conversation: { typing: string[] } }>(ben, conversation.GET, req(`/api/vip/messages/${conv.data.id}`), { id: conv.data.id })
    expect(after.data.conversation.typing).toHaveLength(0)
    expect((await as(admin, conversation.PATCH, req(`/api/vip/messages/${conv.data.id}`, { method: 'PATCH', body: { typing: true } }), { id: conv.data.id })).status).toBe(404)
  })

  it('the team’s block and review terms apply to member posts (whole words, de-obfuscated); validated; members get 401', async () => {
    expect((await as(admin, filtersApi.PUT, req('/api/admin/vip/filters', { method: 'PUT', body: { block: 'x', review: '' } }))).status).toBe(400)
    const saved = await as<{ block: string[]; review: string[] }>(admin, filtersApi.PUT, req('/api/admin/vip/filters', { method: 'PUT', body: { block: 'Zorblax\nzorblax\nglorp quazz', review: 'quuxly' } }))
    expect(saved.data).toEqual({ ok: true, block: ['zorblax', 'glorp quazz'], review: ['quuxly'] })
    const blocked = await as(ann, posts.POST, req('/api/vip/posts', { body: { body: uniq('my z0rblax story') } }))
    expect(blocked.status).toBe(422)
    expect(blocked.data.error).toMatch(/team has asked/)
    expect((await as(ann, posts.POST, req('/api/vip/posts', { body: { body: uniq('zorblaxes are fine as part of a word') } }))).status).toBe(201)
    const flagged = await as<{ id: string }>(ann, posts.POST, req('/api/vip/posts', { body: { body: uniq('quuxly speaking') } }))
    expect(flagged.status).toBe(201)
    expect(await prisma.vipReport.findFirst({ where: { postId: flagged.data.id, source: 'AUTO' }, select: { category: true } })).toEqual({ category: 'CUSTOM' })
    const t = await as<{ action: string; category: string }>(admin, filtersApi.POST, req('/api/admin/vip/filters', { body: { text: 'a GLORP   quazz here' } }))
    expect(t.data).toMatchObject({ action: 'block', category: 'CUSTOM' })
    expect((await as(ann, filtersApi.GET, req('/api/admin/vip/filters'))).status).toBe(401)
    // Built-in rules still apply; clearing the lists removes only the team's terms.
    await as(admin, filtersApi.PUT, req('/api/admin/vip/filters', { method: 'PUT', body: { block: '', review: '' } }))
    expect(scanContent('zorblax').action).toBe('allow')
    expect(scanContent('DM me for prices').action).toBe('block')
    setCustomTerms({ block: [], review: [] })
  })

  it('insights count activity in the window', async () => {
    const before = await communityInsights(7)
    await prisma.vipPost.create({ data: { authorId: ann.id, body: uniq('insight post') } })
    const after = await communityInsights(7)
    expect(after.posts).toBeGreaterThanOrEqual(before.posts + 1) // other files post concurrently
    expect(after.daily).toHaveLength(7)
    const sum = (x: typeof after) => x.daily.reduce((t, d) => t + d.posts, 0)
    expect(sum(after)).toBeGreaterThanOrEqual(sum(before) + 1)
  })
})
