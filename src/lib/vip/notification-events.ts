import type { VipEvent } from '@prisma/client'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { formatEventTime } from './emails'
import { eventIcs } from './events'
import { vipBaseUrl } from './email-prefs'
import { tierAllows } from './access'
import { globalUrl } from './links'
import { EVENT_KIND_LABEL, eventKind } from './classroom'
import { adminIds, markSeen, notify, notifyContext, sweepFloor, tally, unseen, type NotifyCtx } from './notification-center'

/**
 * Event notifications: announced, RSVP confirmed (+ .ics), waitlisted,
 * waitlist promoted, starting now (with the Join button), updated,
 * cancelled, replay available, follow-up, and the team's capacity alerts.
 *
 * Everything is derived from rows that already exist (RSVP createdAt /
 * promotedAt, event cancelledAt / recordingAddedAt), so the 15-minute sweep
 * is the safety net and the inline calls (RSVP API, admin events API) only
 * make it immediate. The join link itself never goes into an email or a
 * calendar file: the Join button opens /api/vip/events/:id/join, which checks
 * the member's level and sends them on.
 */

export interface SweepOpts {
  now: Date
  dryRun: boolean
  ctx: NotifyCtx
  tz: string
  report: Record<string, number>
}

export async function sweepOpts(opts: { now?: Date; dryRun?: boolean; report?: Record<string, number> } = {}): Promise<SweepOpts> {
  const ctx = await notifyContext()
  const row = await prisma.siteSetting.findUnique({ where: { key: 'vip.timeZone' } })
  return { now: opts.now ?? new Date(), dryRun: !!opts.dryRun, ctx, tz: row?.value?.trim() || 'America/New_York', report: opts.report ?? {} }
}

const LOOKBACK = 3 * 24 * 3600e3
const eventHref = (id: string) => `/events?event=${encodeURIComponent(id)}#event-${encodeURIComponent(id)}`
export const joinHref = (id: string) => `/api/vip/events/${encodeURIComponent(id)}/join`
const endOf = (e: Pick<VipEvent, 'startsAt' | 'endsAt'>) => e.endsAt ?? new Date(e.startsAt.getTime() + 60 * 60e3)

function gcalLink(e: Pick<VipEvent, 'id' | 'title' | 'startsAt' | 'endsAt'>): string {
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${f(e.startsAt)}/${f(endOf(e))}`,
    details: `Join from the Clubhouse: ${vipBaseUrl()}${eventHref(e.id)}`,
    location: 'The Vitality Project Clubhouse',
  })
  return `https://calendar.google.com/calendar/render?${q.toString()}`
}

const kindLabel = (e: Pick<VipEvent, 'kind'>) => EVENT_KIND_LABEL[eventKind(e.kind)]

// ─── RSVPs: confirmed / waitlisted / promoted ───────────────────────────────

export async function sweepRsvps(o: SweepOpts, filter: { eventId?: string; userId?: string } = {}) {
  const floor = await sweepFloor(o.now, LOOKBACK)
  const rows = await prisma.vipEventRsvp.findMany({
    where: {
      ...(filter.eventId ? { eventId: filter.eventId } : {}),
      ...(filter.userId ? { userId: filter.userId } : {}),
      OR: [{ createdAt: { gte: floor } }, { promotedAt: { gte: floor } }],
      event: { published: true, cancelledAt: null, startsAt: { gt: o.now } },
    },
    include: { event: true },
    take: 2000,
  })
  for (const r of rows) {
    const e = r.event
    const when = formatEventTime(e.startsAt, o.tz)
    if (r.promotedAt && r.promotedAt >= floor && r.status !== 'WAITLIST') {
      const res = await notify({
        type: 'event.waitlist_promoted',
        userId: r.userId,
        scope: r.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `A seat opened up: ${e.title}`, body: `You are now going — ${when}.`, href: eventHref(e.id) },
        attachments: [{ filename: 'session.ics', content: eventIcs(e, vipBaseUrl(), o.now), contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }],
        email: () => ({
          subject: `A seat opened up: ${e.title}`,
          heading: 'You have a seat.',
          paragraphs: [`A spot freed up and you have been moved off the waitlist for ${e.title}. You are now on the list.`],
          rows: [['When', when], ['Session', kindLabel(e)]],
          cta: { label: 'View the session', href: eventHref(e.id) },
          links: [{ label: 'Add to Google Calendar', href: gcalLink(e) }, { label: 'Download the calendar file', href: `/api/vip/events/${e.id}/ics` }],
          note: 'The calendar file is attached. Can’t make it any more? Un-RSVP on the Events page so the next member gets the seat.',
        }),
      })
      tally(o.report, 'event.waitlist_promoted', res)
      continue
    }
    if (r.createdAt < floor || r.promotedAt) continue
    if (r.status === 'WAITLIST') {
      const res = await notify({
        type: 'event.waitlisted',
        userId: r.userId,
        scope: r.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `You are on the waitlist: ${e.title}`, body: 'We will move you in automatically if a seat opens.', href: eventHref(e.id) },
        email: () => ({
          subject: `You are on the waitlist: ${e.title}`,
          heading: 'You are on the waitlist.',
          paragraphs: [`${e.title} is full right now. If a seat opens before it starts, you are moved in automatically and we let you know.`],
          rows: [['When', when]],
          cta: { label: 'View the session', href: eventHref(e.id) },
        }),
      })
      tally(o.report, 'event.waitlisted', res)
      continue
    }
    const res = await notify({
      type: 'event.rsvp_confirmed',
      userId: r.userId,
      scope: r.id,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `You are going: ${e.title}`, body: when, href: eventHref(e.id) },
      attachments: [{ filename: 'session.ics', content: eventIcs(e, vipBaseUrl(), o.now), contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }],
      email: () => ({
        subject: `You are going: ${e.title}`,
        heading: 'You are on the list.',
        paragraphs: [`Thanks for RSVPing to ${e.title}. We send a reminder a day before and an hour before, and the Join button appears on the session card 15 minutes before the start.`],
        rows: [['When', when], ['Session', kindLabel(e)]],
        cta: { label: 'View the session', href: eventHref(e.id) },
        links: [{ label: 'Add to Google Calendar', href: gcalLink(e) }, { label: 'Download the calendar file', href: `/api/vip/events/${e.id}/ics` }],
        note: 'The calendar file is attached to this email.',
      }),
    })
    tally(o.report, 'event.rsvp_confirmed', res)
  }
  await capacityAlerts(o, filter.eventId)
}

// ─── Team: near capacity / full ─────────────────────────────────────────────

async function capacityAlerts(o: SweepOpts, eventId?: string) {
  const events = await prisma.vipEvent.findMany({
    where: { ...(eventId ? { id: eventId } : {}), published: true, cancelledAt: null, capacity: { not: null }, startsAt: { gt: o.now } },
    select: { id: true, title: true, capacity: true, startsAt: true },
  })
  if (!events.length) return
  const admins = await adminIds()
  for (const e of events) {
    const going = await prisma.vipEventRsvp.count({ where: { eventId: e.id, OR: [{ status: 'GOING' }, { status: null }] } })
    const waiting = await prisma.vipEventRsvp.count({ where: { eventId: e.id, status: 'WAITLIST' } })
    const pct = Math.floor((going / (e.capacity ?? 1)) * 100)
    const level = pct >= 100 ? 100 : pct >= 80 ? 80 : 0
    if (!level) continue
    for (const adminId of admins) {
      const res = await notify({
        type: 'admin.event_capacity',
        userId: adminId,
        scope: `${e.id}:${level}`,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `${e.title} is ${level === 100 ? 'full' : `${pct}% full`}`, body: `${going} of ${e.capacity} seats taken${waiting ? `, ${waiting} waiting` : ''}.`, href: globalUrl('/admin/vip/events') },
        email: () => ({
          subject: `${e.title} is ${level === 100 ? 'full' : `${pct}% full`}`,
          heading: level === 100 ? 'A session is full.' : 'A session is filling up.',
          paragraphs: [`${e.title} (${formatEventTime(e.startsAt, o.tz)}) has ${going} of ${e.capacity} seats taken${waiting ? ` and ${waiting} on the waitlist` : ''}. Raising the capacity seats the waitlist automatically.`],
          cta: { label: 'Open events admin', href: globalUrl('/admin/vip/events') },
        }),
      })
      tally(o.report, 'admin.event_capacity', res)
    }
  }
}

// ─── Announced / starting now / cancelled / replay / follow-up ──────────────

async function audienceFor(minTier: VipEvent['minTier']) {
  const rows = await prisma.membership.findMany({ where: { status: 'ACTIVE', tier: { not: 'NONE' } }, select: { userId: true, tier: true } })
  return rows.filter((m) => tierAllows(m.tier, minTier)).map((m) => m.userId)
}

async function rsvpUserIds(eventId: string, going: 'going' | 'all') {
  const rows = await prisma.vipEventRsvp.findMany({
    where: { eventId, ...(going === 'going' ? { OR: [{ status: 'GOING' }, { status: null }] } : {}) },
    select: { userId: true },
  })
  return rows.map((r) => r.userId)
}

export async function sweepEvents(o: SweepOpts, filter: { eventId?: string } = {}) {
  const floor = await sweepFloor(o.now, LOOKBACK)
  const only = filter.eventId ? { id: filter.eventId } : {}

  // New sessions (repeats of a monthly series are not re-announced).
  if (!filter.eventId) {
    const upcoming = await prisma.vipEvent.findMany({ where: { published: true, cancelledAt: null, startsAt: { gt: o.now } }, orderBy: { startsAt: 'asc' } })
    const firsts = upcoming.filter((e) => !e.seriesId || e.seriesId === e.id)
    const fresh = new Set(await unseen('event', firsts.map((e) => e.id)))
    for (const e of firsts.filter((x) => fresh.has(x.id))) {
      const when = formatEventTime(e.startsAt, o.tz)
      for (const userId of await audienceFor(e.minTier)) {
        const res = await notify({
          type: 'event.announced',
          userId,
          scope: e.id,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: `New session: ${e.title}`, body: when, href: eventHref(e.id) },
          email: () => ({
            subject: `New session: ${e.title}`,
            heading: e.title,
            paragraphs: [`A new ${kindLabel(e).toLowerCase()} is on the Clubhouse calendar.`, ...(e.description ? [e.description.split(/\n+/)[0].slice(0, 400)] : [])],
            rows: [['When', when], ...(e.capacity ? [['Seats', String(e.capacity)] as [string, string]] : [])],
            cta: { label: 'RSVP', href: eventHref(e.id) },
          }),
        })
        tally(o.report, 'event.announced', res)
      }
      if (!o.dryRun) await markSeen('event', [e.id])
    }
  }

  // Starting now (the 15 minutes either side of the start).
  const live = await prisma.vipEvent.findMany({
    where: { ...only, published: true, cancelledAt: null, startsAt: { gte: new Date(o.now.getTime() - 15 * 60e3), lte: new Date(o.now.getTime() + 15 * 60e3) } },
  })
  for (const e of live) {
    for (const userId of await rsvpUserIds(e.id, 'going')) {
      const res = await notify({
        type: 'event.starting_now',
        userId,
        scope: e.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Live now: ${e.title}`, body: e.joinUrl ? 'Tap to join.' : 'Open the session card for details.', href: e.joinUrl ? joinHref(e.id) : eventHref(e.id) },
        email: () => ({
          subject: `Live now: ${e.title}`,
          heading: `${e.title} is starting.`,
          paragraphs: [e.joinUrl ? 'Press Join to go straight in. You will be asked to sign in to the Clubhouse if you are not already.' : 'The session is starting. Open the session card in the Clubhouse for the details.'],
          rows: [['Started', formatEventTime(e.startsAt, o.tz)]],
          cta: e.joinUrl ? { label: 'Join now', href: joinHref(e.id) } : { label: 'Open the session', href: eventHref(e.id) },
        }),
      })
      tally(o.report, 'event.starting_now', res)
    }
  }

  // Cancelled while still upcoming.
  const cancelled = await prisma.vipEvent.findMany({ where: { ...only, cancelledAt: { gte: floor } } })
  for (const e of cancelled) {
    if (!e.cancelledAt || e.startsAt <= e.cancelledAt) continue
    for (const userId of await rsvpUserIds(e.id, 'all')) {
      const res = await notify({
        type: 'event.cancelled',
        userId,
        scope: e.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Cancelled: ${e.title}`, body: `This session (${formatEventTime(e.startsAt, o.tz)}) will not go ahead.`, href: '/events' },
        email: () => ({
          subject: `Cancelled: ${e.title}`,
          heading: 'This session is cancelled.',
          paragraphs: [`We are sorry — ${e.title}, planned for ${formatEventTime(e.startsAt, o.tz)}, will not go ahead. Your RSVP has nothing more to do; you can remove it from your calendar.`],
          cta: { label: 'See upcoming sessions', href: '/events' },
        }),
      })
      tally(o.report, 'event.cancelled', res)
    }
  }

  // Replay added.
  const replays = await prisma.vipEvent.findMany({ where: { ...only, recordingAddedAt: { gte: floor }, recordingUrl: { not: null }, published: true, cancelledAt: null } })
  for (const e of replays) {
    for (const userId of await rsvpUserIds(e.id, 'all')) {
      const res = await notify({
        type: 'event.replay_available',
        userId,
        scope: e.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Replay ready: ${e.title}`, body: 'Watch it any time from Events or the Library.', href: '/events' },
        email: () => ({
          subject: `The replay is up: ${e.title}`,
          heading: 'The replay is ready.',
          paragraphs: [`The recording of ${e.title} is in the Clubhouse — on the Events page under Recordings and in the Library.`],
          cta: { label: 'Watch the replay', href: '/events' },
          links: [{ label: 'All recordings in the Library', href: '/library?c=RECORDINGS' }],
        }),
      })
      tally(o.report, 'event.replay_available', res)
    }
  }

  // Follow-up 2–26 hours after the end.
  const ended = await prisma.vipEvent.findMany({
    where: { ...only, published: true, cancelledAt: null, startsAt: { gte: new Date(o.now.getTime() - 30 * 3600e3), lt: o.now } },
  })
  for (const e of ended) {
    const end = endOf(e).getTime()
    if (end < floor.getTime()) continue // ended before the notification centre went live
    if (o.now.getTime() < end + 2 * 3600e3 || o.now.getTime() > end + 26 * 3600e3) continue
    const next = await prisma.vipEvent.findFirst({ where: { published: true, cancelledAt: null, startsAt: { gt: o.now } }, orderBy: { startsAt: 'asc' } })
    for (const userId of await rsvpUserIds(e.id, 'going')) {
      const res = await notify({
        type: 'event.follow_up',
        userId,
        scope: e.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Thanks for joining ${e.title}`, body: next ? `Next up: ${next.title}.` : 'The replay goes to the Library when it is ready.', href: next ? eventHref(next.id) : '/events' },
        email: () => ({
          subject: `Thanks for joining ${e.title}`,
          heading: 'Thanks for being there.',
          paragraphs: [
            `We hope ${e.title} was worth your time. ${e.recordingUrl ? 'The replay is already in the Library.' : 'When the replay is ready it goes to the Library, and we let you know.'}`,
            'Questions that came up afterwards? Post them in Ask the Coaches and the team will pick them up.',
          ],
          ...(next ? { rows: [['Next session', `${next.title} — ${formatEventTime(next.startsAt, o.tz)}`]] as Array<[string, string]> } : {}),
          cta: next ? { label: 'RSVP to the next one', href: eventHref(next.id) } : { label: 'See upcoming sessions', href: '/events' },
        }),
      })
      tally(o.report, 'event.follow_up', res)
    }
  }
}

// ─── Inline: the admin changed the time or the join link ────────────────────

type EventSnapshot = Pick<VipEvent, 'id' | 'title' | 'startsAt' | 'joinUrl' | 'published' | 'cancelledAt'>

export async function notifyEventUpdated(before: EventSnapshot, after: EventSnapshot, now = new Date()): Promise<number> {
  if (!before.published || !after.published || after.cancelledAt || after.startsAt <= now) return 0
  const timeChanged = before.startsAt.getTime() !== after.startsAt.getTime()
  const linkChanged = (before.joinUrl ?? '') !== (after.joinUrl ?? '')
  if (!timeChanged && !linkChanged) return 0
  const o = await sweepOpts({ now })
  const linkPrint = createHash('sha256').update(after.joinUrl ?? '').digest('hex').slice(0, 12)
  const scope = `${after.id}:${after.startsAt.getTime()}:${linkPrint}`
  const when = formatEventTime(after.startsAt, o.tz)
  const changes: Array<[string, string]> = []
  if (timeChanged) changes.push(['New time', when], ['Was', formatEventTime(before.startsAt, o.tz)])
  if (linkChanged) changes.push(['Join link', after.joinUrl ? (before.joinUrl ? 'Updated' : 'Added') : 'Removed for now'])
  let n = 0
  for (const userId of await rsvpUserIds(after.id, 'all')) {
    const res = await notify({
      type: 'event.updated',
      userId,
      scope,
      ctx: o.ctx,
      inApp: {
        title: `Updated: ${after.title}`,
        body: timeChanged ? `New time: ${when}.` : 'The join link changed — use the Join button in the Clubhouse.',
        href: eventHref(after.id),
      },
      email: () => ({
        subject: `Updated: ${after.title}`,
        heading: 'A session you RSVP’d to changed.',
        paragraphs: [
          timeChanged ? `${after.title} has moved. Your RSVP carries over and the reminders follow the new time.` : `The join link for ${after.title} changed. The Join button in the Clubhouse always opens the current one.`,
        ],
        rows: changes,
        cta: { label: 'View the session', href: eventHref(after.id) },
      }),
    })
    tally(o.report, 'event.updated', res)
    if (res.email === 'sent' || res.inApp === 'sent') n += 1
  }
  return n
}

/** Inline after an RSVP change: confirmations, promotions and capacity alerts for this event now. */
export async function notifyRsvpActivity(eventId: string): Promise<void> {
  try {
    const o = await sweepOpts()
    await sweepRsvps(o, { eventId })
  } catch (err) {
    console.error('[vip/notify] rsvp activity failed:', err)
  }
}

/** Inline after an admin cancel / recording change. */
export async function notifyEventActivity(eventId: string): Promise<void> {
  try {
    const o = await sweepOpts()
    await sweepEvents(o, { eventId })
  } catch (err) {
    console.error('[vip/notify] event activity failed:', err)
  }
}

