import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { makeUser, params, req, setSession } from '../helpers'
import * as posts from '@/app/api/vip/posts/route'
import * as post from '@/app/api/vip/posts/[id]/route'
import * as comments from '@/app/api/vip/posts/[id]/comments/route'
import * as comment from '@/app/api/vip/comments/[id]/route'
import * as reactions from '@/app/api/vip/reactions/route'
import * as reports from '@/app/api/vip/reports/route'
import * as notifications from '@/app/api/vip/notifications/route'
import * as profileApi from '@/app/api/vip/profile/route'
import * as members from '@/app/api/vip/members/route'
import * as block from '@/app/api/vip/members/[id]/block/route'
import * as follow from '@/app/api/vip/members/[id]/follow/route'
import * as mute from '@/app/api/vip/members/[id]/mute/route'
import * as messages from '@/app/api/vip/messages/route'
import * as conversation from '@/app/api/vip/messages/[id]/route'
import * as vipModeration from '@/app/api/vip/moderation/route'
import * as adminModeration from '@/app/api/admin/vip/moderation/route'
import * as appeals from '@/app/api/vip/appeals/route'
import * as account from '@/app/api/vip/account/route'
import { scanContent, normaliseForScan } from '@/lib/community-compliance'
import { loadVipViewer } from '@/lib/vip/access'
import { runDigest } from '@/lib/vip/mailer'

type H = (r: NextRequest, c: { params: Promise<Record<string, unknown>> }) => Promise<Response>
const call = (fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) => (fn as H)(r, params(p))
type U = Awaited<ReturnType<typeof makeUser>>

let n = 0
const uniq = (s: string) => `${s} ${++n} ${Math.random().toString(36).slice(2, 7)}`

async function as<T = Record<string, unknown>>(u: U | null, fn: unknown, r: NextRequest, p: Record<string, unknown> = {}) {
  setSession(u)
  const res = await call(fn, r, p)
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T & { error?: string } }
}
const newPost = (u: U, body: string) => as<{ id: string }>(u, posts.POST, req('/api/vip/posts', { body: { body } }))
const newComment = (u: U, postId: string, body: string, parentId?: string) =>
  as<{ id: string }>(u, comments.POST, req(`/api/vip/posts/${postId}/comments`, { body: { body, parentId } }), { id: postId })
const feedIds = async (u: U, qs = '') => {
  const { data } = await as<{ pinned: { id: string }[]; posts: { id: string }[] }>(u, posts.GET, req(`/api/vip/posts${qs}`))
  return [...data.pinned, ...data.posts].map((p) => p.id)
}
const moderate = (admin: U, body: Record<string, unknown>) => as(admin, adminModeration.POST, req('/api/admin/vip/moderation', { body }))

beforeEach(() => {
  vi.mocked(sendEmail).mockClear()
})

// ─── The compliance filter ───────────────────────────────────────────────────
describe('content compliance filter (lib/community-compliance.ts)', () => {
  it('blocks marketplace, off-platform contact and use instructions; flags borderline; allows ordinary talk', () => {
    const block = (t: string) => expect(scanContent(t).action, t).toBe('block')
    const review = (t: string) => expect(scanContent(t).action, t).toBe('review')
    const allow = (t: string) => expect(scanContent(t).action, t).toBe('allow')
    block('DM me for prices')
    block('Selling my extra kit, $80 each shipped')
    block('venmo me and I will send it')
    block('use my code VITAL10 for 20% off')
    block('add me on telegram')
    block('details at t.me/somechannel')
    block('I run 250mcg twice a day')
    block('5 mg daily before bed works for me')
    block('how much should I take?')
    block('d o s e') // spaced-out letters
    block('what d0se do you use') // leetspeak
    review('I read that it cures cancer')
    review('magnesium 400 mg')
    review('anyone use whatsapp groups?')
    allow('Slept 8 hours and hit a new squat PR')
    allow('Pinned my first PR on the board today')
    allow('My $20 credit landed this month')
    allow('New paper on sleep and recovery — worth a read')
  })

  it('normalises obfuscation without touching numbers next to units', () => {
    expect(normaliseForScan('v.e.n.m.o')).toBe('venmo')
    expect(normaliseForScan('5 mg')).toBe('5 mg')
  })

  describe('applied to every member surface', () => {
    let ann: U, ben: U, admin: U
    beforeAll(async () => {
      ann = await makeUser({ tag: 'cf-ann', tier: 'PLUS', username: 'zz_cf_ann' })
      ben = await makeUser({ tag: 'cf-ben', tier: 'CLUB', username: 'zz_cf_ben' })
      admin = await makeUser({ tag: 'cf-admin', role: 'ADMIN' })
    })

    it('posts: block → 422 with the notice, nothing saved; review → published + AUTO flag in the queue', async () => {
      const before = await prisma.vipPost.count({ where: { authorId: ann.id } })
      const r = await newPost(ann, uniq('Selling extras, DM me for prices'))
      expect(r.status).toBe(422)
      expect(r.data.error).toMatch(/isn’t a marketplace/)
      expect(await prisma.vipPost.count({ where: { authorId: ann.id } })).toBe(before)

      const ok = await newPost(ann, uniq('Saw a claim it cures diabetes — skeptical, anyone read the study?'))
      expect(ok.status).toBe(201)
      const flag = await prisma.vipReport.findFirst({ where: { postId: ok.data.id, source: 'AUTO' } })
      expect(flag?.category).toBe('MEDICAL_CLAIM')
      expect(flag?.status).toBe('OPEN')
    })

    it('post edits, comments, comment edits, DMs, group names and profiles are filtered too', async () => {
      const p = await newPost(ann, uniq('Morning walk done'))
      expect((await as(ann, post.PATCH, req(`/api/vip/posts/${p.data.id}`, { method: 'PATCH', body: { body: 'now with 250mcg daily' } }), { id: p.data.id })).status).toBe(422)
      expect((await newComment(ben, p.data.id, 'hit me up for a price list')).status).toBe(422)
      const c = await newComment(ben, p.data.id, uniq('Nice work'))
      expect(c.status).toBe(201)
      expect((await as(ben, comment.PATCH, req(`/api/vip/comments/${c.data.id}`, { method: 'PATCH', body: { body: 'message me on telegram' } }), { id: c.data.id })).status).toBe(422)

      const conv = await as<{ id: string }>(ann, messages.POST, req('/api/vip/messages', { body: { recipientId: ben.id } }))
      const dm = await as(ann, conversation.POST, req(`/api/vip/messages/${conv.data.id}`, { body: { body: 'cash app me $50 each' } }), { id: conv.data.id })
      expect(dm.status).toBe(422)
      // DMs are never auto-flagged (no machine-opened conversations).
      expect((await as(ann, conversation.POST, req(`/api/vip/messages/${conv.data.id}`, { body: { body: `magnesium 400 mg? (${++n})` } }  /* no random suffix: letters like 'bid'/'tid' would read as dosing */), { id: conv.data.id })).status).toBe(201)
      expect(await prisma.vipReport.count({ where: { conversationId: conv.data.id } })).toBe(0)

      expect((await as(ann, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { bio: 'Wholesale pricing, DM for prices' } }))).status).toBe(422)
      expect((await as(ann, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { location: 'wa.me/123456' } }))).status).toBe(422)
      expect((await as(ann, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { bio: 'Early riser. Strength and sleep nerd.' } }))).status).toBe(200)
    })

    it('team posts are not filtered (the team writes announcements)', async () => {
      expect((await newPost(admin, uniq('Reminder: discount code season is over — no codes in posts please'))).status).toBe(201)
    })

    it('mention and hashtag caps (anti-spam)', async () => {
      const mentions = Array.from({ length: 11 }, (_, i) => `@zz_spam_${i}`).join(' ')
      expect((await newPost(ann, uniq(mentions))).status).toBe(422)
      const tags = Array.from({ length: 11 }, (_, i) => `#tag${i}x`).join(' ')
      expect((await newPost(ann, uniq(tags))).status).toBe(422)
    })
  })
})

// ─── Authorization ───────────────────────────────────────────────────────────
describe('authorization on every social mutation', () => {
  let ann: U, ben: U, admin: U
  beforeAll(async () => {
    ann = await makeUser({ tag: 'az-ann', tier: 'PLUS' })
    ben = await makeUser({ tag: 'az-ben', tier: 'CLUB' })
    admin = await makeUser({ tag: 'az-admin', role: 'ADMIN' })
  })

  it('only the author edits or deletes a comment; edits are marked', async () => {
    const p = await newPost(ann, uniq('Comment auth'))
    const c = await newComment(ann, p.data.id, uniq('mine'))
    expect((await as(ben, comment.PATCH, req(`/api/vip/comments/${c.data.id}`, { method: 'PATCH', body: { body: 'hijack' } }), { id: c.data.id })).status).toBe(403)
    expect((await as(ben, comment.DELETE, req(`/api/vip/comments/${c.data.id}`, { method: 'DELETE' }), { id: c.data.id })).status).toBe(403)
    expect((await as(ann, comment.PATCH, req(`/api/vip/comments/${c.data.id}`, { method: 'PATCH', body: { body: uniq('fixed typo') } }), { id: c.data.id })).status).toBe(200)
    const row = await prisma.vipComment.findUniqueOrThrow({ where: { id: c.data.id } })
    expect(row.editedAt).not.toBeNull()
    expect(row.body).toMatch(/fixed typo/)
  })

  it('deleting a comment never deletes other members’ replies', async () => {
    const p = await newPost(ann, uniq('Thread'))
    const top = await newComment(ann, p.data.id, uniq('top'))
    const reply = await newComment(ben, p.data.id, uniq('reply'), top.data.id)
    expect((await as(ann, comment.DELETE, req(`/api/vip/comments/${top.data.id}`, { method: 'DELETE' }), { id: top.data.id })).status).toBe(200)
    expect(await prisma.vipComment.count({ where: { id: reply.data.id } })).toBe(1)
    expect((await prisma.vipComment.findUniqueOrThrow({ where: { id: top.data.id } })).deletedAt).not.toBeNull()
    const thread = await as<{ comments: { id: string; deleted: boolean; body: string; replies: { id: string }[] }[] }>(ben, post.GET, req(`/api/vip/posts/${p.data.id}`), { id: p.data.id })
    const t = thread.data.comments.find((x) => x.id === top.data.id)!
    expect(t.deleted).toBe(true)
    expect(t.body).toBe('')
    expect(t.replies.map((r) => r.id)).toEqual([reply.data.id])
    // A comment with no replies and no reports is deleted outright.
    const lone = await newComment(ann, p.data.id, uniq('lone'))
    await as(ann, comment.DELETE, req(`/api/vip/comments/${lone.data.id}`, { method: 'DELETE' }), { id: lone.data.id })
    expect(await prisma.vipComment.count({ where: { id: lone.data.id } })).toBe(0)
  })

  it('deleting a reported post keeps it (hidden) for the team instead of erasing the report', async () => {
    const p = await newPost(ann, uniq('About to be reported'))
    expect((await as(ben, reports.POST, req('/api/vip/reports', { body: { postId: p.data.id, category: 'SPAM' } }))).status).toBe(201)
    expect((await as(ann, post.DELETE, req(`/api/vip/posts/${p.data.id}`, { method: 'DELETE' }), { id: p.data.id })).status).toBe(200)
    const row = await prisma.vipPost.findUnique({ where: { id: p.data.id } })
    expect(row?.hiddenAt).not.toBeNull()
    expect(await prisma.vipReport.count({ where: { postId: p.data.id, status: 'OPEN' } })).toBe(1)
    expect(await feedIds(ben)).not.toContain(p.data.id)
  })

  it('members can’t report their own content or themselves', async () => {
    const p = await newPost(ann, uniq('own'))
    expect((await as(ann, reports.POST, req('/api/vip/reports', { body: { postId: p.data.id, reason: 'self' } }))).status).toBe(400)
    expect((await as(ann, reports.POST, req('/api/vip/reports', { body: { userId: ann.id, reason: 'self' } }))).status).toBe(400)
  })

  it('the in-clubhouse moderator menu answers 404 to members and works for the team', async () => {
    const p = await newPost(ann, uniq('to remove'))
    const member = await as(ben, vipModeration.POST, req('/api/vip/moderation', { body: { action: 'remove_post', postId: p.data.id, notice: 'nope' } }))
    expect(member.status).toBe(404)
    expect((await prisma.vipPost.findUniqueOrThrow({ where: { id: p.data.id } })).hiddenAt).toBeNull()
    const team = await as(admin, vipModeration.POST, req('/api/vip/moderation', { body: { action: 'remove_post', postId: p.data.id, notice: 'Off-topic for this space.' } }))
    expect(team.status).toBe(200)
    expect((await prisma.vipPost.findUniqueOrThrow({ where: { id: p.data.id } })).hiddenAt).not.toBeNull()
  })
})

// ─── Blocks everywhere ───────────────────────────────────────────────────────
describe('blocks are enforced on likes, replies, reports, notifications and profile grids', () => {
  let ann: U, ben: U, cat: U
  let annPost: string, annComment: string
  beforeAll(async () => {
    ann = await makeUser({ tag: 'bl-ann', tier: 'PLUS', username: 'zz_bl_ann' })
    ben = await makeUser({ tag: 'bl-ben', tier: 'CLUB', username: 'zz_bl_ben' })
    cat = await makeUser({ tag: 'bl-cat', tier: 'CLUB' })
    annPost = (await newPost(ann, uniq('ann before the block'))).data.id
    // A comment by ann on cat's post (so ben can reach it through cat's thread)
    const catPost = (await newPost(cat, uniq('cat thread'))).data.id
    annComment = (await newComment(ann, catPost, uniq('ann comment'))).data.id
    // ben likes something before the block → a notification from ben exists
    await as(ben, reactions.POST, req('/api/vip/reactions', { body: { postId: annPost } }))
    expect((await as(ann, block.POST, req(`/api/vip/members/${ben.id}/block`, { method: 'POST' }), { id: ben.id })).status).toBe(200)
  })

  it('a blocked member can’t like the other’s posts or comments', async () => {
    expect((await as(ben, reactions.POST, req('/api/vip/reactions', { body: { postId: annPost } }))).status).toBe(404)
    expect((await as(ben, reactions.POST, req('/api/vip/reactions', { body: { commentId: annComment } }))).status).toBe(404)
  })

  it('a blocked member can’t reply under the other’s comment', async () => {
    const catPost = (await prisma.vipComment.findUniqueOrThrow({ where: { id: annComment } })).postId
    expect((await newComment(ben, catPost, uniq('sneaky reply'), annComment)).status).toBe(400)
  })

  it('a blocked member can’t report (or even confirm) the other’s content', async () => {
    expect((await as(ben, reports.POST, req('/api/vip/reports', { body: { postId: annPost, reason: 'probe' } }))).status).toBe(404)
  })

  it('the notifications API leaves out anyone blocked either way', async () => {
    const { data } = await as<{ items: { actorId: string | null }[] }>(ann, notifications.GET, req('/api/vip/notifications'))
    expect(data.items.some((i) => i.actorId === ben.id)).toBe(false)
  })

  it('?author= on the posts API returns nothing for a blocked member', async () => {
    expect(await feedIds(ben, `?author=${ann.id}`)).toEqual([])
  })
})

describe('profile privacy on the posts API', () => {
  it('?author= follows a followers-only profile', async () => {
    const priv = await makeUser({ tag: 'pv-priv', tier: 'PLUS' })
    const fan = await makeUser({ tag: 'pv-fan', tier: 'CLUB' })
    const stranger = await makeUser({ tag: 'pv-str', tier: 'CLUB' })
    const p = await newPost(priv, uniq('private grid'))
    await as(priv, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { profileVisibility: 'FOLLOWERS' } }))
    await as(fan, follow.POST, req(`/api/vip/members/${priv.id}/follow`, { method: 'POST' }), { id: priv.id })
    expect(await feedIds(stranger, `?author=${priv.id}`)).toEqual([])
    expect(await feedIds(fan, `?author=${priv.id}`)).toContain(p.data.id)
  })
})

// ─── Mute ────────────────────────────────────────────────────────────────────
describe('mute', () => {
  it('hides the muted member from feeds (not the thread or their profile) and silences their notifications', async () => {
    const ann = await makeUser({ tag: 'mu-ann', tier: 'PLUS', username: 'zz_mu_ann' })
    const ben = await makeUser({ tag: 'mu-ben', tier: 'CLUB' })
    const p = await newPost(ben, uniq('ben loud post'))
    expect((await as(ann, mute.POST, req(`/api/vip/members/${ben.id}/mute`, { method: 'POST' }), { id: ben.id })).status).toBe(200)
    expect(await feedIds(ann)).not.toContain(p.data.id)
    expect(await feedIds(ann, `?author=${ben.id}`)).toContain(p.data.id)
    expect((await as(ann, post.GET, req(`/api/vip/posts/${p.data.id}`), { id: p.data.id })).status).toBe(200)

    const mine = await newPost(ann, uniq('ann post'))
    await newComment(ben, mine.data.id, uniq('ben comment @zz_mu_ann'))
    await as(ben, reactions.POST, req('/api/vip/reactions', { body: { postId: mine.data.id } }))
    expect(await prisma.vipNotification.count({ where: { userId: ann.id, actorId: ben.id } })).toBe(0)

    expect((await as(ann, mute.DELETE, req(`/api/vip/members/${ben.id}/mute`, { method: 'DELETE' }), { id: ben.id })).status).toBe(200)
    expect(await feedIds(ann)).toContain(p.data.id)
    expect((await as(ann, mute.POST, req(`/api/vip/members/${ann.id}/mute`, { method: 'POST' }), { id: ann.id })).status).toBe(400)
  })
})

// ─── Social notifications ────────────────────────────────────────────────────
describe('social notifications', () => {
  let ann: U, ben: U, cat: U
  beforeAll(async () => {
    ann = await makeUser({ tag: 'sn-ann', tier: 'PLUS' })
    ben = await makeUser({ tag: 'sn-ben', tier: 'CLUB' })
    cat = await makeUser({ tag: 'sn-cat', tier: 'CLUB' })
  })

  it('likes are batched: one unread LIKE per post, latest liker on top; never for your own post', async () => {
    const p = await newPost(ann, uniq('likeable'))
    await as(ben, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))
    await as(cat, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))
    // unlike + like again doesn't add another line
    await as(ben, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))
    await as(ben, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))
    await as(ann, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))
    const rows = await prisma.vipNotification.findMany({ where: { userId: ann.id, type: 'LIKE', postId: p.data.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0].actorId).toBe(ben.id)
  })

  it('comment likes notify the comment author', async () => {
    const p = await newPost(ann, uniq('comment likes'))
    const c = await newComment(ben, p.data.id, uniq('a good comment'))
    await as(cat, reactions.POST, req('/api/vip/reactions', { body: { commentId: c.data.id } }))
    expect(await prisma.vipNotification.count({ where: { userId: ben.id, type: 'LIKE', commentId: c.data.id } })).toBe(1)
  })

  it('a member who switches a type off stops getting it (others still arrive)', async () => {
    expect((await as(ann, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { notifyOff: ['LIKE', 'FOLLOW'] } }))).status).toBe(200)
    const p = await newPost(ann, uniq('quiet likes'))
    await as(cat, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))
    await as(cat, follow.POST, req(`/api/vip/members/${ann.id}/follow`, { method: 'POST' }), { id: ann.id })
    await newComment(cat, p.data.id, uniq('still a comment'))
    expect(await prisma.vipNotification.count({ where: { userId: ann.id, type: 'LIKE', postId: p.data.id } })).toBe(0)
    expect(await prisma.vipNotification.count({ where: { userId: ann.id, type: 'FOLLOW', actorId: cat.id } })).toBe(0)
    expect(await prisma.vipNotification.count({ where: { userId: ann.id, type: 'COMMENT', postId: p.data.id } })).toBe(1)
    expect((await as(ann, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { notifyOff: ['NOPE'] } }))).status).toBe(400)
    await as(ann, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { notifyOff: [] } }))
  })

  it('the daily digest email never includes likes or account notices', async () => {
    await prisma.siteSetting.upsert({ where: { key: 'vip.digestHourUtc' }, update: { value: '0' }, create: { key: 'vip.digestHourUtc', value: '0' } })
    try {
      const dee = await makeUser({ tag: 'sn-dee', tier: 'CLUB' })
      const p = await newPost(dee, uniq('digest likes'))
      await as(ben, reactions.POST, req('/api/vip/reactions', { body: { postId: p.data.id } }))
      await prisma.vipNotification.create({ data: { userId: dee.id, type: 'REPORT_UPDATE' } })
      expect((await runDigest(new Date(), true)).wouldSend).not.toContain(dee.id)
      await newComment(ben, p.data.id, uniq('a comment for the digest'))
      expect((await runDigest(new Date(), true)).wouldSend).toContain(dee.id)
    } finally {
      await prisma.siteSetting.deleteMany({ where: { key: 'vip.digestHourUtc' } })
    }
  })
})

// ─── Moderation workflow ─────────────────────────────────────────────────────
describe('moderation: notices, warnings, timed suspensions, bans, appeals, reporter updates', () => {
  let admin: U, ann: U, ben: U
  beforeAll(async () => {
    admin = await makeUser({ tag: 'md-admin', role: 'ADMIN' })
    ann = await makeUser({ tag: 'md-ann', tier: 'PLUS' })
    ben = await makeUser({ tag: 'md-ben', tier: 'CLUB' })
  })

  it('remove_post: hidden, the author gets a notice (in-app + email), open reports close and reporters hear back', async () => {
    const p = await newPost(ann, uniq('will be removed'))
    await as(ben, reports.POST, req('/api/vip/reports', { body: { postId: p.data.id, category: 'SELLING' } }))
    const report = await prisma.vipReport.findFirstOrThrow({ where: { postId: p.data.id, reporterId: ben.id } })
    expect(report.category).toBe('SELLING')
    expect((await moderate(admin, { action: 'remove_post', postId: p.data.id, notice: 'Posts can’t include prices.', reportId: report.id })).status).toBe(200)
    expect((await prisma.vipPost.findUniqueOrThrow({ where: { id: p.data.id } })).hiddenAt).not.toBeNull()
    const notice = await prisma.vipModerationAction.findFirstOrThrow({ where: { userId: ann.id, action: 'REMOVE_POST', postId: p.data.id } })
    expect(notice.reason).toBe('Posts can’t include prices.')
    expect(notice.excerpt).toMatch(/will be removed/)
    expect(await prisma.vipNotification.count({ where: { userId: ann.id, type: 'MODERATION' } })).toBeGreaterThan(0)
    const mail = vi.mocked(sendEmail).mock.calls.map((c) => c[0])
    expect(mail.some((m) => m.to === ann.email && /removed/.test(m.subject))).toBe(true)
    expect((await prisma.vipReport.findUniqueOrThrow({ where: { id: report.id } })).status).toBe('RESOLVED')
    expect(await prisma.vipNotification.count({ where: { userId: ben.id, type: 'REPORT_UPDATE' } })).toBe(1)
    // a member-facing removal needs words for the member
    expect((await moderate(admin, { action: 'remove_post', postId: p.data.id, notice: '' })).status).toBe(400)
  })

  it('warn_member records a notice the member can read and appeal once', async () => {
    expect((await moderate(admin, { action: 'warn_member', userId: ben.id, notice: 'Please keep it kind.' })).status).toBe(200)
    const { data } = await as<{ notices: { id: string; action: string; appealable: boolean }[] }>(ben, appeals.GET, req('/api/vip/appeals'))
    const warn = data.notices.find((x) => x.action === 'WARN')!
    expect(warn.appealable).toBe(true)
    // someone else can't appeal it
    expect((await as(ann, appeals.POST, req('/api/vip/appeals', { body: { actionId: warn.id, text: 'not mine but trying' } }))).status).toBe(404)
    expect((await as(ben, appeals.POST, req('/api/vip/appeals', { body: { actionId: warn.id, text: 'I was quoting someone else.' } }))).status).toBe(201)
    expect((await as(ben, appeals.POST, req('/api/vip/appeals', { body: { actionId: warn.id, text: 'Appealing a second time.' } }))).status).toBe(409)
    expect((await moderate(admin, { action: 'resolve_appeal', actionId: warn.id, decision: 'UPHELD', response: 'The warning stands.' })).status).toBe(200)
    expect((await prisma.vipModerationAction.findUniqueOrThrow({ where: { id: warn.id } })).appealStatus).toBe('UPHELD')
  })

  it('a timed suspension pauses the community and lifts itself when it ends', async () => {
    const cat = await makeUser({ tag: 'md-cat', tier: 'CLUB' })
    expect((await moderate(admin, { action: 'suspend_member', userId: cat.id, days: 3, notice: 'Three days off.' })).status).toBe(200)
    const v = await loadVipViewer(cat.id)
    expect(v?.suspended).toBe(true)
    expect(v?.suspendedUntil?.getTime()).toBeGreaterThan(Date.now() + 2 * 86400e3)
    expect((await newPost(cat, uniq('while suspended'))).status).toBe(403)
    // A suspended member can still read the notice and appeal (member gate).
    expect((await as(cat, appeals.GET, req('/api/vip/appeals'))).status).toBe(200)

    await prisma.vipProfile.update({ where: { userId: cat.id }, data: { suspendedUntil: new Date(Date.now() - 1000) } })
    const after = await loadVipViewer(cat.id)
    expect(after?.suspended).toBe(false)
    expect(await prisma.vipModerationAction.count({ where: { userId: cat.id, action: 'LIFT' } })).toBe(1)
    expect((await newPost(cat, uniq('back again'))).status).toBe(201)
  })

  it('ban hides everything, keeps membership benefits, and an accepted appeal restores it all', async () => {
    const dan = await makeUser({ tag: 'md-dan', tier: 'PREMIUM' })
    const p = await newPost(dan, uniq('dan post'))
    const c = await newComment(dan, p.data.id, uniq('dan comment'))
    expect((await moderate(admin, { action: 'ban_member', userId: dan.id, notice: 'Repeated selling after warnings.' })).status).toBe(200)
    expect(await feedIds(ann)).not.toContain(p.data.id)
    expect((await prisma.vipComment.findUniqueOrThrow({ where: { id: c.data.id } })).hiddenAt).not.toBeNull()
    const v = await loadVipViewer(dan.id)
    expect(v?.banned).toBe(true)
    expect(v?.isMember).toBe(true) // classroom/events/rewards stay

    const ban = await prisma.vipModerationAction.findFirstOrThrow({ where: { userId: dan.id, action: 'BAN' } })
    expect((await as(dan, appeals.POST, req('/api/vip/appeals', { body: { actionId: ban.id, text: 'That was a misunderstanding.' } }))).status).toBe(201)
    expect((await moderate(admin, { action: 'resolve_appeal', actionId: ban.id, decision: 'REVERSED', response: 'Agreed, restored.' })).status).toBe(200)
    expect((await loadVipViewer(dan.id))?.suspended).toBe(false)
    expect((await prisma.vipPost.findUniqueOrThrow({ where: { id: p.data.id } })).hiddenAt).toBeNull()
    expect((await prisma.vipComment.findUniqueOrThrow({ where: { id: c.data.id } })).hiddenAt).toBeNull()
    expect(await feedIds(ann)).toContain(p.data.id)
  })

  it('team accounts can’t be banned; every action is audit-logged', async () => {
    const other = await makeUser({ tag: 'md-admin2', role: 'ADMIN' })
    expect((await moderate(admin, { action: 'ban_member', userId: other.id, notice: 'test' })).status).toBe(400)
    expect(await prisma.auditLog.count({ where: { action: 'vip.moderation.warn_member', userId: admin.id } })).toBeGreaterThan(0)
  })

  it('reporting a member files a profile report the queue can act on', async () => {
    expect((await as(ann, reports.POST, req('/api/vip/reports', { body: { userId: ben.id, category: 'HARASSMENT' } }))).status).toBe(201)
    // one open profile report per reporter per member
    expect((await as<{ duplicate?: boolean }>(ann, reports.POST, req('/api/vip/reports', { body: { userId: ben.id, category: 'HARASSMENT' } }))).data.duplicate).toBe(true)
    // "Something else" needs words
    expect((await as(ann, reports.POST, req('/api/vip/reports', { body: { userId: ben.id, category: 'OTHER' } }))).status).toBe(400)
  })
})

// ─── Rate limits ─────────────────────────────────────────────────────────────
describe('rate limits', () => {
  it('editing is rate-limited per member', async () => {
    const eve = await makeUser({ tag: 'rl-eve', tier: 'CLUB' })
    const p = await newPost(eve, uniq('edit me'))
    const c = await newComment(eve, p.data.id, uniq('edit me too'))
    let last = 200
    for (let i = 0; i < 31; i++) {
      last = (await as(eve, comment.PATCH, req(`/api/vip/comments/${c.data.id}`, { method: 'PATCH', body: { body: uniq('edit') } }), { id: c.data.id })).status
    }
    expect(last).toBe(429)
  })

  it('appeals are rate-limited per member', async () => {
    const fay = await makeUser({ tag: 'rl-fay', tier: 'CLUB' })
    let last = 200
    for (let i = 0; i < 6; i++) {
      last = (await as(fay, appeals.POST, req('/api/vip/appeals', { body: { actionId: 'missing', text: 'please look again' } }))).status
    }
    expect(last).toBe(429)
  })
})

// ─── The member's own community profile ──────────────────────────────────────
describe('pause and delete my community data', () => {
  it('pause hides the member everywhere until they switch it back on', async () => {
    const gus = await makeUser({ tag: 'ac-gus', tier: 'CLUB', username: 'zz_ac_gus' })
    const hal = await makeUser({ tag: 'ac-hal', tier: 'CLUB' })
    const p = await newPost(gus, uniq('gus post'))
    expect((await as(gus, account.POST, req('/api/vip/account', { body: { action: 'pause' } }))).status).toBe(200)
    expect(await feedIds(hal)).not.toContain(p.data.id)
    const dir = await as<{ members: { id: string }[] }>(hal, members.GET, req('/api/vip/members?q=zz_ac_gus'))
    expect(dir.data.members.map((m) => m.id)).not.toContain(gus.id)
    expect((await as(hal, messages.POST, req('/api/vip/messages', { body: { recipientId: gus.id } }))).status).toBe(404)
    const own = await as(gus, posts.GET, req('/api/vip/posts'))
    expect(own.status).toBe(403)
    expect(own.data.error).toBe('profile_paused')
    expect((await as(gus, account.POST, req('/api/vip/account', { body: { action: 'resume' } }))).status).toBe(200)
    expect(await feedIds(hal)).toContain(p.data.id)
  })

  it('delete erases the member’s community data, keeps others’ replies, and needs the typed confirmation', async () => {
    const ivy = await makeUser({ tag: 'ac-ivy', tier: 'CLUB' })
    const jon = await makeUser({ tag: 'ac-jon', tier: 'CLUB' })
    const p = await newPost(ivy, uniq('ivy post'))
    const jp = await newPost(jon, uniq('jon post'))
    const ic = await newComment(ivy, jp.data.id, uniq('ivy comment'))
    const reply = await newComment(jon, jp.data.id, uniq('jon reply'), ic.data.id)
    await as(ivy, follow.POST, req(`/api/vip/members/${jon.id}/follow`, { method: 'POST' }), { id: jon.id })
    await as(ivy, reactions.POST, req('/api/vip/reactions', { body: { postId: jp.data.id } }))
    await as(ivy, profileApi.PATCH, req('/api/vip/profile', { method: 'PATCH', body: { bio: 'ivy bio', displayName: 'Ivy' } }))

    expect((await as(ivy, account.POST, req('/api/vip/account', { body: { action: 'delete', confirm: 'yes' } }))).status).toBe(400)
    expect((await as(ivy, account.POST, req('/api/vip/account', { body: { action: 'delete', confirm: 'DELETE' } }))).status).toBe(200)

    expect(await prisma.vipPost.count({ where: { id: p.data.id } })).toBe(0)
    expect(await prisma.vipFollow.count({ where: { followerId: ivy.id } })).toBe(0)
    expect(await prisma.vipReaction.count({ where: { userId: ivy.id } })).toBe(0)
    const kept = await prisma.vipComment.findUniqueOrThrow({ where: { id: ic.data.id } })
    expect(kept.body).toBe('')
    expect(kept.deletedAt).not.toBeNull()
    expect(await prisma.vipComment.count({ where: { id: reply.data.id } })).toBe(1)
    const prof = await prisma.vipProfile.findUniqueOrThrow({ where: { userId: ivy.id } })
    expect(prof.bio).toBeNull()
    expect(prof.displayName).toBeNull()
    expect(prof.deactivatedAt).not.toBeNull()
    // Membership untouched.
    expect((await loadVipViewer(ivy.id))?.isMember).toBe(true)
  })

  it('a suspended member can’t erase the record the team is acting on', async () => {
    const kim = await makeUser({ tag: 'ac-kim', tier: 'CLUB', suspended: true })
    expect((await as(kim, account.POST, req('/api/vip/account', { body: { action: 'delete', confirm: 'DELETE' } }))).status).toBe(403)
    expect((await as(kim, account.POST, req('/api/vip/account', { body: { action: 'pause' } }))).status).toBe(403)
  })
})
