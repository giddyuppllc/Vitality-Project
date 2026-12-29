import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import type { VipViewer } from './access'
import { getTeamLineSetting, teamLineOpen } from './levels'
import { adminIds, notify } from './notification-center'
import { vipUrl, globalUrl } from './links'

/**
 * Team line — the "direct line to the team" level perk (migration 021).
 *
 * A member at the Team line level (/admin/vip/levels; Premium Stacks by
 * default) opens a private thread with the Vitality team. Any admin answers
 * from /admin/vip/team-line; the member always sees "The Vitality team",
 * never which admin wrote. Members keep reading their old threads if their
 * level drops; only starting or replying needs the level.
 *
 * Notifications (lib/vip/notification-types.ts): `teamline.reply` to the
 * member and `admin.teamline_message` to the team — both new, so their
 * emails start OFF until the owner switches them on.
 */

export const SUBJECT_MAX = 120
export const BODY_MAX = 4000
export const OPEN_THREADS_MAX = 5

export type TeamThreadStatus = 'OPEN' | 'CLOSED'
export type TeamLineResult<T = unknown> = ({ ok: true } & T) | { ok: false; status: number; error: string }

export async function teamLineAccess(viewer: Pick<VipViewer, 'accessTier' | 'isAdmin'>) {
  const setting = await getTeamLineSetting()
  return { setting, open: teamLineOpen(setting, viewer.accessTier, viewer.isAdmin) }
}

const clean = (s: string) => s.replace(/\r\n/g, '\n').trim()

export interface TeamThreadRow {
  id: string
  subject: string
  status: TeamThreadStatus
  lastFrom: 'MEMBER' | 'TEAM'
  lastMessageAt: string
  unread: boolean
  preview: string
}

const preview = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > 140 ? `${t.slice(0, 140)}…` : t
}

/** The member's threads, newest activity first. */
export async function listMemberThreads(userId: string): Promise<TeamThreadRow[]> {
  const rows = await prisma.vipTeamThread.findMany({
    where: { userId },
    orderBy: { lastMessageAt: 'desc' },
    take: 100,
    include: { messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { body: true } } },
  })
  return rows.map((t) => ({
    id: t.id,
    subject: t.subject,
    status: t.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
    lastFrom: t.lastFrom === 'TEAM' ? 'TEAM' : 'MEMBER',
    lastMessageAt: t.lastMessageAt.toISOString(),
    unread: t.lastFrom === 'TEAM' && (!t.memberReadAt || t.memberReadAt < t.lastMessageAt),
    preview: preview(t.messages[0]?.body ?? ''),
  }))
}

/** Threads with a team reply the member has not opened. */
export async function memberUnreadCount(userId: string): Promise<number> {
  const rows = await prisma.vipTeamThread.findMany({ where: { userId, lastFrom: 'TEAM' }, select: { lastMessageAt: true, memberReadAt: true } })
  return rows.filter((r) => !r.memberReadAt || r.memberReadAt < r.lastMessageAt).length
}

export interface TeamMessageView {
  id: string
  fromTeam: boolean
  body: string
  createdAt: string
}

export interface TeamThreadView {
  id: string
  userId: string
  subject: string
  status: TeamThreadStatus
  createdAt: string
  closedAt: string | null
  messages: TeamMessageView[]
}

function toView(t: { id: string; userId: string; subject: string; status: string; createdAt: Date; closedAt: Date | null; messages: Array<{ id: string; fromTeam: boolean; body: string; createdAt: Date }> }): TeamThreadView {
  return {
    id: t.id,
    userId: t.userId,
    subject: t.subject,
    status: t.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
    createdAt: t.createdAt.toISOString(),
    closedAt: t.closedAt?.toISOString() ?? null,
    messages: t.messages.map((m) => ({ id: m.id, fromTeam: m.fromTeam, body: m.body, createdAt: m.createdAt.toISOString() })),
  }
}

const threadInclude = { messages: { orderBy: { createdAt: 'asc' as const }, select: { id: true, fromTeam: true, body: true, createdAt: true } } }

/** One of the member's own threads (null for anyone else's — 404, never 403). Opening it marks the team's replies read. */
export async function getMemberThread(userId: string, id: string, opts: { markRead?: boolean } = {}): Promise<TeamThreadView | null> {
  const t = await prisma.vipTeamThread.findUnique({ where: { id }, include: threadInclude })
  if (!t || t.userId !== userId) return null
  if (opts.markRead) await prisma.vipTeamThread.update({ where: { id }, data: { memberReadAt: new Date() } })
  return toView(t)
}

async function alertTeam(thread: { id: string; subject: string }, memberName: string, isNew: boolean) {
  const href = globalUrl(`/admin/vip/team-line/${thread.id}`)
  const admins = await adminIds()
  const at = Date.now()
  for (const adminId of admins) {
    await notify({
      type: 'admin.teamline_message',
      userId: adminId,
      // One alert per member message.
      scope: `${thread.id}:${at}`,
      inApp: { title: `${isNew ? 'New on the Team line' : 'Team line reply'}: ${thread.subject}`, body: `From ${memberName}.`, href },
      email: () => ({
        subject: `${isNew ? 'New on the Team line' : 'Team line reply'}: ${thread.subject}`,
        heading: isNew ? 'A member wrote to the team.' : 'A member replied on the Team line.',
        paragraphs: [`${memberName} wrote on “${thread.subject}”. Answer from the Team line inbox.`],
        cta: { label: 'Open the Team line', href },
      }),
    })
  }
}

/** A member starts a thread. */
export async function startThread(viewer: VipViewer, subjectRaw: string, bodyRaw: string): Promise<TeamLineResult<{ id: string }>> {
  const { open } = await teamLineAccess(viewer)
  if (!open) return { ok: false, status: 403, error: 'The Team line opens at a higher membership level.' }
  const subject = clean(subjectRaw).replace(/\s+/g, ' ')
  const body = clean(bodyRaw)
  if (subject.length < 3 || subject.length > SUBJECT_MAX) return { ok: false, status: 400, error: `Give it a short subject (3–${SUBJECT_MAX} characters).` }
  if (body.length < 10 || body.length > BODY_MAX) return { ok: false, status: 400, error: `Write a sentence or two (10–${BODY_MAX} characters).` }
  const openCount = await prisma.vipTeamThread.count({ where: { userId: viewer.userId, status: 'OPEN' } })
  if (openCount >= OPEN_THREADS_MAX) return { ok: false, status: 409, error: `You have ${OPEN_THREADS_MAX} open conversations. Reply in one of them, or wait for the team to close one.` }
  const now = new Date()
  const t = await prisma.vipTeamThread.create({
    data: { userId: viewer.userId, subject, lastFrom: 'MEMBER', lastMessageAt: now, memberReadAt: now, messages: { create: { authorId: viewer.userId, fromTeam: false, body, createdAt: now } } },
    select: { id: true, subject: true },
  })
  void alertTeam(t, viewer.displayName, true).catch((err) => console.error('[vip/team-line] alert failed:', err))
  return { ok: true, id: t.id }
}

/** A member replies in their own thread (a closed thread reopens). */
export async function memberReply(viewer: VipViewer, id: string, bodyRaw: string): Promise<TeamLineResult> {
  const t = await prisma.vipTeamThread.findUnique({ where: { id }, select: { id: true, userId: true, subject: true } })
  if (!t || t.userId !== viewer.userId) return { ok: false, status: 404, error: 'Not found' }
  const { open } = await teamLineAccess(viewer)
  if (!open) return { ok: false, status: 403, error: 'The Team line opens at a higher membership level.' }
  const body = clean(bodyRaw)
  if (body.length < 1 || body.length > BODY_MAX) return { ok: false, status: 400, error: `Keep it under ${BODY_MAX} characters.` }
  const now = new Date()
  await prisma.$transaction([
    prisma.vipTeamMessage.create({ data: { threadId: id, authorId: viewer.userId, fromTeam: false, body, createdAt: now } }),
    prisma.vipTeamThread.update({ where: { id }, data: { lastFrom: 'MEMBER', lastMessageAt: now, memberReadAt: now, status: 'OPEN', closedAt: null } }),
  ])
  void alertTeam(t, viewer.displayName, false).catch((err) => console.error('[vip/team-line] alert failed:', err))
  return { ok: true }
}

// ─── The team (admin) ───────────────────────────────────────────────────────

export type InboxFilter = 'waiting' | 'open' | 'closed' | 'all'

export interface InboxRow extends TeamThreadRow {
  member: { id: string; displayName: string; email: string; tier: string }
  messageCount: number
}

export async function listInbox(filter: InboxFilter = 'waiting', take = 200): Promise<InboxRow[]> {
  const where =
    filter === 'waiting' ? { status: 'OPEN', lastFrom: 'MEMBER' } : filter === 'open' ? { status: 'OPEN' } : filter === 'closed' ? { status: 'CLOSED' } : {}
  const rows = await prisma.vipTeamThread.findMany({
    where,
    orderBy: { lastMessageAt: filter === 'waiting' ? 'asc' : 'desc' },
    take,
    include: { messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { body: true } }, _count: { select: { messages: true } } },
  })
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
    select: { id: true, email: true, name: true, username: true, membership: { select: { tier: true, status: true } }, vipProfile: { select: { displayName: true } } },
  })
  const by = new Map(users.map((u) => [u.id, u]))
  return rows.map((t) => {
    const u = by.get(t.userId)
    return {
      id: t.id,
      subject: t.subject,
      status: t.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
      lastFrom: t.lastFrom === 'TEAM' ? 'TEAM' : 'MEMBER',
      lastMessageAt: t.lastMessageAt.toISOString(),
      unread: t.lastFrom === 'MEMBER' && (!t.teamReadAt || t.teamReadAt < t.lastMessageAt),
      preview: preview(t.messages[0]?.body ?? ''),
      messageCount: t._count.messages,
      member: {
        id: t.userId,
        displayName: u?.vipProfile?.displayName || u?.name || u?.username || 'Member',
        email: u?.email ?? '',
        tier: u?.membership?.status === 'ACTIVE' ? u.membership.tier : 'NONE',
      },
    }
  })
}

export async function waitingCount(): Promise<number> {
  return prisma.vipTeamThread.count({ where: { status: 'OPEN', lastFrom: 'MEMBER' } })
}

/** Admin view of one thread (with which admin wrote each team message); opening it marks it read for the team. */
export async function getThreadForTeam(id: string, opts: { markRead?: boolean } = {}) {
  const t = await prisma.vipTeamThread.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'asc' }, select: { id: true, fromTeam: true, body: true, createdAt: true, authorId: true } } },
  })
  if (!t) return null
  if (opts.markRead) await prisma.vipTeamThread.update({ where: { id }, data: { teamReadAt: new Date() } })
  const ids = [...new Set([t.userId, ...t.messages.map((m) => m.authorId)])]
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, email: true, name: true, username: true, membership: { select: { tier: true, status: true } }, vipProfile: { select: { displayName: true } } },
  })
  const by = new Map(users.map((u) => [u.id, u]))
  const nameOf = (uid: string) => {
    const u = by.get(uid)
    return u?.vipProfile?.displayName || u?.name || u?.username || u?.email || 'Unknown'
  }
  const member = by.get(t.userId)
  return {
    ...toView(t),
    member: {
      id: t.userId,
      displayName: nameOf(t.userId),
      email: member?.email ?? '',
      tier: member?.membership?.status === 'ACTIVE' ? member.membership.tier : 'NONE',
    },
    authors: Object.fromEntries(t.messages.map((m) => [m.id, nameOf(m.authorId)])) as Record<string, string>,
  }
}

/** The team answers. Audit-logged; the member is notified. */
export async function teamReply(adminId: string, id: string, bodyRaw: string): Promise<TeamLineResult> {
  const t = await prisma.vipTeamThread.findUnique({ where: { id }, select: { id: true, userId: true, subject: true } })
  if (!t) return { ok: false, status: 404, error: 'Not found' }
  const body = clean(bodyRaw)
  if (body.length < 1 || body.length > BODY_MAX) return { ok: false, status: 400, error: `Keep it under ${BODY_MAX} characters.` }
  const now = new Date()
  const [msg] = await prisma.$transaction([
    prisma.vipTeamMessage.create({ data: { threadId: id, authorId: adminId, fromTeam: true, body, createdAt: now }, select: { id: true } }),
    prisma.vipTeamThread.update({ where: { id }, data: { lastFrom: 'TEAM', lastMessageAt: now, teamReadAt: now } }),
  ])
  await logAudit({ userId: adminId, action: 'vip.teamline.reply', entityType: 'VipTeamThread', entityId: id, metadata: { messageId: msg.id, memberUserId: t.userId } })
  const href = `/team-line/${id}`
  await notify({
    type: 'teamline.reply',
    userId: t.userId,
    scope: msg.id,
    inApp: { title: `The team replied: ${t.subject}`, body: preview(body), href },
    email: () => ({
      subject: `The Vitality team replied: ${t.subject}`,
      heading: 'The team replied on your Team line.',
      paragraphs: [`There is a new reply on “${t.subject}”. Read it and answer in the Clubhouse.`],
      cta: { label: 'Open the conversation', href: vipUrl(href) },
    }),
  })
  return { ok: true }
}

export async function setThreadStatus(adminId: string, id: string, status: TeamThreadStatus): Promise<TeamLineResult> {
  const t = await prisma.vipTeamThread.findUnique({ where: { id }, select: { id: true, status: true } })
  if (!t) return { ok: false, status: 404, error: 'Not found' }
  if (t.status !== status) {
    await prisma.vipTeamThread.update({ where: { id }, data: { status, closedAt: status === 'CLOSED' ? new Date() : null } })
    await logAudit({ userId: adminId, action: status === 'CLOSED' ? 'vip.teamline.close' : 'vip.teamline.reopen', entityType: 'VipTeamThread', entityId: id })
  }
  return { ok: true }
}
