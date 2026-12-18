import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createElement } from 'react'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'
import { NOTIFICATION_TYPES, toggleKey } from '@/lib/vip/notification-types'
import { emailEnabled, getNotificationToggles, notify, unseen, markSeen } from '@/lib/vip/notification-center'
import { notifyEventUpdated, sweepEvents, sweepOpts, sweepRsvps } from '@/lib/vip/notification-events'
import {
  runVipLifecycle,
  sweepAcademy,
  sweepFitness,
  sweepLibraryWhatsNew,
  sweepMemberStates,
  sweepMembershipDaily,
  sweepOnboarding,
  sweepPointsDaily,
  sweepRewards,
} from '@/lib/vip/notification-sweeps'
import { notifyNewDevice } from '@/lib/vip/notification-hooks'
import { runDigest, sendClubhouseWelcome } from '@/lib/vip/mailer'
import { signPrefToken } from '@/lib/vip/email-prefs'
import { JoinNow, joinPhase } from '@/components/vip/join-now'
import * as rsvpApi from '@/app/api/vip/events/[id]/rsvp/route'
import * as adminEvents from '@/app/api/admin/vip/events/route'
import * as adminNotifications from '@/app/api/admin/vip/notifications/route'
import * as prefsApi from '@/app/api/vip/email-prefs/route'
import { GET as lifecycleGET } from '@/app/api/cron/vip-lifecycle/route'
import { makeUser, params, req, setSession } from '../helpers'

/**
 * The notification centre (docs/NOTIFICATIONS_VIP.md). sendEmail is mocked in
 * test/setup.ts — nothing is ever sent from tests.
 */
const sent = () => vi.mocked(sendEmail).mock.calls.map((c) => c[0])
const sentTo = (email: string) => sent().filter((c) => c.to === email)
const inApp = (userId: string, type: string) => prisma.vipNotification.findMany({ where: { userId, type } })
const enable = async (key: string, channel: 'email' | 'inapp' = 'email', on = true) =>
  prisma.siteSetting.upsert({ where: { key: toggleKey(key, channel) }, update: { value: on ? '1' : '0' }, create: { key: toggleKey(key, channel), value: on ? '1' : '0' } })

beforeEach(async () => {
  vi.mocked(sendEmail).mockClear()
  await prisma.siteSetting.deleteMany({ where: { key: { startsWith: 'vip.notify.' } } })
  // Activity counts from an hour ago (the go-live watermark).
  await prisma.siteSetting.create({ data: { key: 'vip.notify.since', value: new Date(Date.now() - 3600e3).toISOString() } })
})

describe('registry + docs', () => {
  it('has unique keys, a doc row for every type, and new emails start off for review', () => {
    const keys = NOTIFICATION_TYPES.map((t) => t.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.length).toBeGreaterThanOrEqual(50)
    const doc = readFileSync(path.resolve(__dirname, '../../docs/NOTIFICATIONS_VIP.md'), 'utf8')
    for (const k of keys) expect(doc, k).toContain(`\`${k}\``)
    for (const t of NOTIFICATION_TYPES) {
      if (t.status === 'new' && t.email) expect(t.defaultEmail, t.key).toBe(false)
      if (t.status === 'existing' && t.email) expect(t.defaultEmail, t.key).toBe(true)
      if (!t.transactional) expect(t.pref, t.key).not.toBeNull()
    }
  })
})

describe('notify(): toggles, idempotency, preferences', () => {
  it('in-app once per scope; a re-run is a duplicate', async () => {
    const u = await makeUser({ tag: 'nt-once', tier: 'CLUB' })
    const args = { type: 'badge.earned', userId: u.id, scope: 'b1', inApp: { title: 'New badge: ZZ' } }
    expect((await notify(args)).inApp).toBe('sent')
    expect((await notify(args)).inApp).toBe('duplicate')
    expect(await inApp(u.id, 'badge.earned')).toHaveLength(1)
  })

  it('new emails are off until the admin switches them on (admin API), then send exactly once', async () => {
    const u = await makeUser({ tag: 'nt-toggle', tier: 'PLUS' })
    const email = () => ({ subject: 'ZZ badge', heading: 'h', paragraphs: ['p'] })
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'x', email })).email).toBe('disabled')
    const admin = await makeUser({ tag: 'nt-admin', role: 'ADMIN' })
    setSession({ ...admin, role: 'ADMIN' })
    const put = await adminNotifications.PUT(req('/api/admin/vip/notifications', { method: 'PUT', body: { changes: [{ key: 'badge.earned', channel: 'email', on: true }] } }))
    expect(put.status).toBe(200)
    expect(await emailEnabled('badge.earned')).toBe(true)
    const bad = await adminNotifications.PUT(req('/api/admin/vip/notifications', { method: 'PUT', body: { changes: [{ key: 'nope.nope', channel: 'email', on: true }] } }))
    expect(bad.status).toBe(400)
    const list = await (await adminNotifications.GET()).json()
    expect(list.types.find((t: { key: string }) => t.key === 'badge.earned').on.email).toBe(true)
    setSession(null)
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'y', email })).email).toBe('sent')
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'y', email })).email).toBe('duplicate')
    expect(sentTo(u.email)).toHaveLength(1)
  })

  it('in-app switch off writes no row', async () => {
    const u = await makeUser({ tag: 'nt-inapp-off', tier: 'CLUB' })
    await enable('badge.earned', 'inapp', false)
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'z', inApp: { title: 'x' } })).inApp).toBe('disabled')
    expect(await inApp(u.id, 'badge.earned')).toHaveLength(0)
  })

  it('optional emails honour the member group + store opt-out and carry one-click unsubscribe; transactional ones do not', async () => {
    const u = await makeUser({ tag: 'nt-prefs', tier: 'CLUB' })
    await enable('badge.earned')
    await enable('reward.redeemed')
    const email = () => ({ subject: 'ZZ', heading: 'h', paragraphs: ['p'] })
    await prisma.vipProfile.upsert({ where: { userId: u.id }, update: { emailRewards: false }, create: { userId: u.id, emailRewards: false } })
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'p1', email })).email).toBe('opted_out')
    expect((await notify({ type: 'reward.redeemed', userId: u.id, scope: 'p1', email })).email).toBe('sent') // transactional
    const tx = sentTo(u.email)[0]
    expect(tx.headers?.['List-Unsubscribe']).toBeUndefined()

    await prisma.vipProfile.update({ where: { userId: u.id }, data: { emailRewards: true } })
    await prisma.communicationPreference.create({ data: { userId: u.id, marketingEmail: false } })
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'p2', email })).email).toBe('opted_out')
    await prisma.communicationPreference.update({ where: { userId: u.id }, data: { marketingEmail: true } })
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'p3', email })).email).toBe('sent')
    const m = sentTo(u.email).find((x) => x.subject === 'ZZ' && x.headers?.['List-Unsubscribe'])!
    expect(m.headers!['List-Unsubscribe']).toMatch(/^<https:\/\/vitalityproject\.vip\/api\/vip\/email-prefs\?u=.+&k=rewards&t=.+>$/)
    expect(m.headers!['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    expect(m.html).toContain('Turn off this kind of email')
  })

  it('RFC 8058 one-click POST turns the group off; a forged token or missing body does nothing', async () => {
    const u = await makeUser({ tag: 'nt-oneclick', tier: 'CLUB' })
    const url = (k: string, t: string) => `/api/vip/email-prefs?u=${u.id}&k=${k}&t=${t}`
    const form = { 'content-type': 'application/x-www-form-urlencoded' }
    expect((await prefsApi.POST(req(url('fitness', 'forged'), { body: 'List-Unsubscribe=One-Click', headers: form }))).status).toBe(403)
    expect((await prefsApi.POST(req(url('fitness', signPrefToken(u.id, 'fitness')), { method: 'POST', body: 'x=1', headers: form }))).status).toBe(403)
    expect((await prefsApi.POST(req(url('fitness', signPrefToken(u.id, 'fitness')), { body: 'List-Unsubscribe=One-Click', headers: form }))).status).toBe(200)
    expect(await prisma.vipProfile.findUniqueOrThrow({ where: { userId: u.id } })).toMatchObject({ emailFitness: false, emailEvents: true })
    await prefsApi.POST(req(url('all', signPrefToken(u.id, 'all')), { body: 'List-Unsubscribe=One-Click', headers: form }))
    expect(await prisma.vipProfile.findUniqueOrThrow({ where: { userId: u.id } })).toMatchObject({ emailWeekly: false, emailLearning: false, emailTips: false, emailDigest: false })
  })

  it('members toggle the new groups; non-members are not notified', async () => {
    const u = await makeUser({ tag: 'nt-groups', tier: 'PLUS' })
    setSession(u)
    const r = await prefsApi.PATCH(req('/api/vip/email-prefs', { method: 'PATCH', body: { emailWeekly: false } }))
    expect((await r.json()).prefs).toMatchObject({ emailWeekly: false, emailLearning: true, emailDigest: true })
    setSession(null)
    const outsider = await makeUser({ tag: 'nt-outsider' })
    expect(await notify({ type: 'badge.earned', userId: outsider.id, scope: 'o', inApp: { title: 'x' } })).toEqual({ email: 'ineligible', inApp: 'ineligible' })
  })

  it('held while the clubhouse domain has no DNS: the claim is released and a later run sends', async () => {
    const live = (globalThis as unknown as { __vipDomainLive: { value: boolean } }).__vipDomainLive
    const u = await makeUser({ tag: 'nt-held', tier: 'CLUB' })
    await enable('badge.earned')
    const args = { type: 'badge.earned', userId: u.id, scope: 'h', email: () => ({ subject: 'ZZ held', heading: 'h', paragraphs: ['p'] }) }
    try {
      live.value = false
      expect((await notify(args)).email).toBe('held')
    } finally {
      live.value = true
    }
    expect((await notify(args)).email).toBe('sent')
  })

  it('failed sends are recorded for the team', async () => {
    const u = await makeUser({ tag: 'nt-fail', tier: 'CLUB' })
    await enable('badge.earned')
    vi.mocked(sendEmail).mockResolvedValueOnce({ success: false, error: 'domain not verified' })
    expect((await notify({ type: 'badge.earned', userId: u.id, scope: 'f', email: () => ({ subject: 'ZZ f', heading: 'h', paragraphs: ['p'] }) })).email).toBe('failed')
    const row = await prisma.vipNotificationDelivery.findFirstOrThrow({ where: { userId: u.id, type: 'badge.earned', channel: 'EMAIL' } })
    expect(row).toMatchObject({ status: 'FAILED', detail: 'domain not verified' })
  })
})

describe('existing emails honour their switches', () => {
  it('welcome: switched off → not sent and not claimed; on → sent once with an in-app line', async () => {
    const u = await makeUser({ tag: 'nt-welcome', tier: 'CLUB' })
    await enable('membership.welcome', 'email', false)
    expect(await sendClubhouseWelcome(u.id)).toBe('disabled')
    expect(sentTo(u.email)).toHaveLength(0)
    await enable('membership.welcome', 'email', true)
    expect(await sendClubhouseWelcome(u.id)).toBe('sent')
    expect(await inApp(u.id, 'membership.welcome')).toHaveLength(1)
  })

  it('the daily reply digest ignores system notifications', async () => {
    const u = await makeUser({ tag: 'nt-digest', tier: 'CLUB' })
    await notify({ type: 'badge.earned', userId: u.id, scope: 'd', inApp: { title: 'New badge' } })
    const r = await runDigest(new Date(Date.UTC(2030, 0, 1, 23)), true)
    expect(r.wouldSend).not.toContain(u.id)
  })
})

async function makeEvent(over: Partial<Parameters<typeof prisma.vipEvent.create>[0]['data']> = {}) {
  return prisma.vipEvent.create({
    data: { title: `ZZ session ${Math.random().toString(36).slice(2, 7)}`, startsAt: new Date(Date.now() + 3 * 86400e3), published: true, minTier: 'CLUB', ...over },
  })
}

describe('events', () => {
  it('RSVP via the API → confirmation once (in-app + email with the .ics and calendar links); waitlist when full', async () => {
    await enable('event.rsvp_confirmed')
    await enable('event.waitlisted')
    const e = await makeEvent({ capacity: 1, joinUrl: 'https://meet.example.invalid/zz' })
    const a = await makeUser({ tag: 'nt-rsvp-a', tier: 'CLUB' })
    const b = await makeUser({ tag: 'nt-rsvp-b', tier: 'CLUB' })
    setSession(a)
    expect((await rsvpApi.POST(req(`/api/vip/events/${e.id}/rsvp`, { method: 'POST' }), params({ id: e.id }))).status).toBe(200)
    setSession(b)
    await rsvpApi.POST(req(`/api/vip/events/${e.id}/rsvp`, { method: 'POST' }), params({ id: e.id }))
    setSession(null)
    const o = await sweepOpts()
    await sweepRsvps(o, { eventId: e.id })
    await sweepRsvps(o, { eventId: e.id }) // a cron re-run sends nothing new
    await vi.waitFor(() => expect(sentTo(a.email).filter((m) => m.subject.startsWith('You are going'))).toHaveLength(1))
    const conf = sentTo(a.email).find((m) => m.subject.startsWith('You are going'))!
    expect(conf.attachments?.[0].filename).toBe('session.ics')
    expect(conf.attachments?.[0].content).toContain('BEGIN:VEVENT')
    expect(conf.attachments?.[0].content).not.toContain('meet.example.invalid') // the call link never leaves the clubhouse
    expect(conf.html).toContain('calendar.google.com')
    expect(conf.html).not.toContain('meet.example.invalid')
    expect(await inApp(a.id, 'event.rsvp_confirmed')).toHaveLength(1)
    await vi.waitFor(() => expect(sentTo(b.email).filter((m) => m.subject.startsWith('You are on the waitlist'))).toHaveLength(1))

    // a leaves → b is promoted → "a seat opened up"
    await enable('event.waitlist_promoted')
    setSession(a)
    await rsvpApi.DELETE(req(`/api/vip/events/${e.id}/rsvp`, { method: 'DELETE' }), params({ id: e.id }))
    setSession(null)
    await sweepRsvps(await sweepOpts(), { eventId: e.id })
    await vi.waitFor(() => expect(sentTo(b.email).filter((m) => m.subject.startsWith('A seat opened up'))).toHaveLength(1))
    expect(sentTo(b.email).filter((m) => m.subject.startsWith('You are going'))).toHaveLength(0)
  })

  it('admin changes the time or join link → "updated" to RSVPs; cancel → "cancelled" once', async () => {
    await enable('event.updated')
    await enable('event.cancelled')
    const admin = await makeUser({ tag: 'nt-ev-admin', role: 'ADMIN' })
    const m = await makeUser({ tag: 'nt-ev-member', tier: 'CLUB' })
    const e = await makeEvent()
    await prisma.vipEventRsvp.create({ data: { eventId: e.id, userId: m.id, status: 'GOING', createdAt: new Date(Date.now() - 5 * 86400e3) } })
    setSession({ ...admin, role: 'ADMIN' })
    const base = { op: 'upsert', id: e.id, title: e.title, minTier: 'CLUB', published: true }
    const later = new Date(e.startsAt.getTime() + 3600e3).toISOString()
    expect((await adminEvents.POST(req('/api/admin/vip/events', { body: { ...base, startsAt: later } }))).status).toBe(200)
    expect(sentTo(m.email).filter((x) => x.subject.startsWith('Updated:'))).toHaveLength(1)
    // Same save again: nothing changed → nothing sent
    await adminEvents.POST(req('/api/admin/vip/events', { body: { ...base, startsAt: later } }))
    expect(sentTo(m.email).filter((x) => x.subject.startsWith('Updated:'))).toHaveLength(1)
    // Join link added
    await adminEvents.POST(req('/api/admin/vip/events', { body: { ...base, startsAt: later, joinUrl: 'https://meet.example.invalid/new' } }))
    const upd = sentTo(m.email).filter((x) => x.subject.startsWith('Updated:'))
    expect(upd).toHaveLength(2)
    expect(upd[1].html).not.toContain('meet.example.invalid')
    expect(await inApp(m.id, 'event.updated')).toHaveLength(2)

    await adminEvents.POST(req('/api/admin/vip/events', { body: { op: 'cancel', id: e.id } }))
    await sweepEvents(await sweepOpts(), { eventId: e.id })
    setSession(null)
    expect(sentTo(m.email).filter((x) => x.subject.startsWith('Cancelled:'))).toHaveLength(1)
    // notifyEventUpdated never fires for a cancelled session
    const fresh = await prisma.vipEvent.findUniqueOrThrow({ where: { id: e.id } })
    expect(await notifyEventUpdated({ ...fresh, cancelledAt: null }, { ...fresh, startsAt: new Date(fresh.startsAt.getTime() + 1) })).toBe(0)
  })

  it('starting now (with the Join button), replay, follow-up and the team capacity alert — once each', async () => {
    for (const k of ['event.starting_now', 'event.replay_available', 'event.follow_up', 'admin.event_capacity']) await enable(k)
    const admin = await makeUser({ tag: 'nt-cap-admin', role: 'ADMIN' })
    const m = await makeUser({ tag: 'nt-live', tier: 'CLUB' })
    const now = new Date()
    const live = await makeEvent({ startsAt: new Date(now.getTime() + 5 * 60e3), joinUrl: 'https://meet.example.invalid/live', capacity: 1 })
    await prisma.vipEventRsvp.create({ data: { eventId: live.id, userId: m.id, status: 'GOING' } })
    const o = await sweepOpts({ now })
    await sweepEvents(o, { eventId: live.id })
    await sweepEvents(o, { eventId: live.id })
    const ln = sentTo(m.email).filter((x) => x.subject.startsWith('Live now'))
    expect(ln).toHaveLength(1)
    expect(ln[0].html).toContain(`/api/vip/events/${live.id}/join`)
    expect(ln[0].html).not.toContain('meet.example.invalid')
    await sweepRsvps(o, { eventId: live.id })
    expect(sentTo(admin.email).filter((x) => x.subject.includes('is full'))).toHaveLength(1)

    // the session ended after go-live (follow-ups never go out for sessions before it)
    await prisma.siteSetting.update({ where: { key: 'vip.notify.since' }, data: { value: new Date(now.getTime() - 6 * 3600e3).toISOString() } })
    const past = await makeEvent({ startsAt: new Date(now.getTime() - 4 * 3600e3), endsAt: new Date(now.getTime() - 3 * 3600e3) })
    await prisma.vipEventRsvp.create({ data: { eventId: past.id, userId: m.id, status: 'GOING' } })
    await prisma.vipEvent.update({ where: { id: past.id }, data: { recordingUrl: 'https://video.example.invalid/r', recordingAddedAt: now } })
    await sweepEvents(o, { eventId: past.id })
    await sweepEvents(o, { eventId: past.id })
    expect(sentTo(m.email).filter((x) => x.subject.startsWith('The replay is up'))).toHaveLength(1)
    expect(sentTo(m.email).filter((x) => x.subject.startsWith('Thanks for joining'))).toHaveLength(1)
  })

  it('new sessions are announced once to members whose level can attend (first sweep only records what exists)', async () => {
    await enable('event.announced')
    const club = await makeUser({ tag: 'nt-ann-club', tier: 'CLUB' })
    const prem = await makeUser({ tag: 'nt-ann-prem', tier: 'PREMIUM' })
    await unseen('event', []) // baseline (no-op if another test already made one)
    const e = await makeEvent({ minTier: 'PREMIUM' })
    const o = await sweepOpts()
    await sweepEvents(o)
    await sweepEvents(o)
    expect(sentTo(prem.email).filter((x) => x.subject === `New session: ${e.title}`)).toHaveLength(1)
    expect(sentTo(club.email).filter((x) => x.subject === `New session: ${e.title}`)).toHaveLength(0)
  })
})

describe('the Join button (events page)', () => {
  it('shows "Join now" to RSVP’d members from 15 minutes before the start until the end; never invents a link', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const start = (min: number) => new Date(Date.now() + min * 60e3).toISOString()
    const html = (p: { startsAt: string; endsAt?: string | null; going: boolean; hasLink: boolean }) =>
      renderToStaticMarkup(createElement(JoinNow, { eventId: 'ev1', endsAt: null, ...p }))
    expect(joinPhase(start(30), null)).toBe('early')
    expect(joinPhase(start(10), null)).toBe('live')
    expect(joinPhase(start(-60), null)).toBe('live')
    expect(joinPhase(start(-200), null)).toBe('ended')
    expect(joinPhase(start(-60), start(-5))).toBe('ended')

    const liveGoing = html({ startsAt: start(10), going: true, hasLink: true })
    expect(liveGoing).toContain('Join now')
    expect(liveGoing).toContain('/api/vip/events/ev1/join')
    const liveNotGoing = html({ startsAt: start(10), going: false, hasLink: true })
    expect(liveNotGoing).not.toContain('Join now')
    expect(liveNotGoing).toContain('Join link')
    expect(html({ startsAt: start(120), going: true, hasLink: true })).toContain('opens 15 minutes before')
    expect(html({ startsAt: start(60), going: true, hasLink: false })).toContain('not posted yet')
    expect(html({ startsAt: start(60), going: false, hasLink: false })).toBe('')
    expect(html({ startsAt: start(-300), going: true, hasLink: true })).toBe('')
  })

  it('the events page wires it in and the admin list shows which sessions lack a link', () => {
    const page = readFileSync(path.resolve(__dirname, '../../src/app/vip/(club)/events/page.tsx'), 'utf8')
    expect(page).toContain('<JoinNow')
    const admin = readFileSync(path.resolve(__dirname, '../../src/app/admin/vip/events/page.tsx'), 'utf8')
    expect(admin).toContain('no join link yet')
  })
})

describe('member lifecycle (state diff)', () => {
  it('baseline silently; then upgrade, lapse, reactivate, cancel, password and email changes notify once', async () => {
    for (const k of ['membership.tier_upgraded', 'membership.lapsed', 'membership.reactivated', 'membership.cancelled', 'security.password_changed', 'security.email_changed']) await enable(k)
    const u = await makeUser({ tag: 'nt-life', tier: 'CLUB' })
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: 'hash-one' } })
    const o = await sweepOpts()
    await sweepMemberStates(o)
    expect(sentTo(u.email)).toHaveLength(0)

    await prisma.membership.update({ where: { userId: u.id }, data: { tier: 'PREMIUM' } })
    await sweepMemberStates(o)
    await sweepMemberStates(o)
    expect(sentTo(u.email).filter((x) => x.subject.startsWith('You are now'))).toHaveLength(1)

    await prisma.membership.update({ where: { userId: u.id }, data: { status: 'PAST_DUE' } })
    await sweepMemberStates(o)
    expect(sentTo(u.email).filter((x) => x.subject === 'Your Clubhouse access is paused')).toHaveLength(1)
    await prisma.membership.update({ where: { userId: u.id }, data: { status: 'ACTIVE' } })
    await sweepMemberStates(o)
    expect(sentTo(u.email).filter((x) => x.subject === 'Welcome back to the Clubhouse')).toHaveLength(1)

    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: 'hash-two' } })
    await sweepMemberStates(o)
    expect(sentTo(u.email).filter((x) => x.subject === 'Your Vitality password was changed')).toHaveLength(1)
    const state = await prisma.vipMemberState.findUniqueOrThrow({ where: { userId: u.id } })
    expect(state.passwordPrint).not.toContain('hash')

    const oldEmail = u.email
    const newEmail = oldEmail.replace('zz-', 'zz-new-')
    await prisma.user.update({ where: { id: u.id }, data: { email: newEmail } })
    await sweepMemberStates(o)
    expect(sentTo(oldEmail).filter((x) => x.subject === 'Your Vitality sign-in email was changed')).toHaveLength(1)

    await prisma.membership.update({ where: { userId: u.id }, data: { status: 'CANCELLED' } })
    await sweepMemberStates(o)
    await sweepMemberStates(o)
    expect(sentTo(newEmail).filter((x) => x.subject === 'Your membership has been cancelled')).toHaveLength(1)
  })

  it('team alert for a new member (pending → active)', async () => {
    await enable('admin.new_member')
    const admin = await makeUser({ tag: 'nt-nm-admin', role: 'ADMIN' })
    const u = await makeUser({ tag: 'nt-nm', tier: 'PLUS', status: 'PENDING_PAYMENT' })
    const o = await sweepOpts()
    await sweepMemberStates(o)
    await prisma.membership.update({ where: { userId: u.id }, data: { status: 'ACTIVE', paymentConfirmedAt: new Date() } })
    await sweepMemberStates(o)
    await sweepMemberStates(o)
    expect(sentTo(admin.email).filter((x) => x.subject.startsWith('New member:') && x.subject.includes(u.name!))).toHaveLength(1)
  })

  it('renewal upcoming and overdue: in-app by default, once per cycle', async () => {
    const u = await makeUser({ tag: 'nt-renew', tier: 'CLUB' })
    await prisma.membership.update({ where: { userId: u.id }, data: { renewsAt: new Date(Date.now() + 2 * 86400e3) } })
    const o = await sweepOpts()
    await sweepMembershipDaily(o)
    await sweepMembershipDaily(o)
    expect(await inApp(u.id, 'membership.renewal_upcoming')).toHaveLength(1)
    expect(sentTo(u.email)).toHaveLength(0) // .global already emails the invoice; email off by default
  })

  it('first-week nudges go only while the checklist is unfinished', async () => {
    await enable('membership.onboarding_day3')
    const u = await makeUser({ tag: 'nt-nudge', tier: 'CLUB' })
    const now = new Date()
    await prisma.siteSetting.update({ where: { key: 'vip.notify.since' }, data: { value: new Date(now.getTime() - 10 * 86400e3).toISOString() } })
    await prisma.vipProfile.create({ data: { userId: u.id, welcomeEmailAt: new Date(now.getTime() - 3.5 * 86400e3) } })
    await sweepOnboarding(await sweepOpts({ now }))
    await sweepOnboarding(await sweepOpts({ now }))
    const n = sentTo(u.email).filter((x) => x.subject === 'Two minutes that make the Clubhouse yours')
    expect(n).toHaveLength(1)
    expect(n[0].html).toContain('Say hello in Introductions')
  })
})

describe('rewards, points, academy, fitness, library', () => {
  it('redemption and badge → member notices; team alert for a request', async () => {
    for (const k of ['reward.redeemed', 'badge.earned', 'admin.redemption_requested']) await enable(k)
    const admin = await makeUser({ tag: 'nt-red-admin', role: 'ADMIN' })
    const u = await makeUser({ tag: 'nt-red', tier: 'CLUB' })
    const item = await prisma.vipRewardItem.create({ data: { slug: `zz-tee-${Date.now()}`, title: 'ZZ tee', kind: 'MERCH', pointsCost: 100, active: true } })
    await prisma.vipRedemption.create({ data: { userId: u.id, itemId: item.id, kind: 'MERCH', title: 'ZZ tee', pointsSpent: 100, idempotencyKey: `redeem:${u.id}:zz-${Date.now()}` } })
    await prisma.vipUserBadge.create({ data: { userId: u.id, badgeKey: 'zz.badge', label: 'ZZ Badge' } })
    const o = await sweepOpts()
    await sweepRewards(o, { userId: u.id })
    await sweepRewards(o, { userId: u.id })
    expect(sentTo(u.email).filter((x) => x.subject === 'Redeemed: ZZ tee')).toHaveLength(1)
    expect(sentTo(u.email).filter((x) => x.subject === 'New badge: ZZ Badge')).toHaveLength(1)
    expect(sentTo(admin.email).filter((x) => x.subject === 'Reward request: ZZ tee')).toHaveLength(1)
  })

  it('points earned today: one in-app line per day, not one per award', async () => {
    const u = await makeUser({ tag: 'nt-pts', tier: 'CLUB' })
    const acct = await prisma.loyaltyAccount.create({ data: { userId: u.id, points: 75 } })
    await prisma.loyaltyTransaction.createMany({
      data: [
        { accountId: acct.id, type: 'EARN_ENGAGEMENT', points: 50, description: 'zz' },
        { accountId: acct.id, type: 'EARN_ENGAGEMENT', points: 25, description: 'zz' },
      ],
    })
    // The sweep counts awards strictly before `now`; against the in-process
    // test database both can land in the same millisecond (a flake), so the
    // sweep runs a moment later.
    const o = await sweepOpts({ now: new Date(Date.now() + 1000) })
    await sweepPointsDaily(o)
    await sweepPointsDaily(o)
    const rows = await inApp(u.id, 'points.earned_daily')
    expect(rows).toHaveLength(1)
    expect(rows[0].title).toBe('You earned 75 points today')
  })

  it('certificate → course completed; new course → eligible members once', async () => {
    for (const k of ['academy.course_completed', 'academy.new_course']) await enable(k)
    const u = await makeUser({ tag: 'nt-acad', tier: 'PLUS' })
    const low = await makeUser({ tag: 'nt-acad-low', tier: 'CLUB' })
    await unseen('course', [])
    const c = await prisma.vipCourse.create({ data: { slug: `zz-c-${Date.now()}`, title: 'ZZ Course', minTier: 'PLUS', published: true } })
    await prisma.vipCertificate.create({ data: { userId: u.id, courseId: c.id, code: `VP-ZZ${Date.now()}`, recipientName: 'ZZ', courseTitle: 'ZZ Course' } })
    const o = await sweepOpts()
    await sweepAcademy(o)
    await sweepAcademy(o)
    expect(sentTo(u.email).filter((x) => x.subject === 'Certificate earned: ZZ Course')).toHaveLength(1)
    expect(sentTo(u.email).filter((x) => x.subject === 'New in the Academy: ZZ Course')).toHaveLength(1)
    expect(sentTo(low.email).filter((x) => x.subject === 'New in the Academy: ZZ Course')).toHaveLength(0)
  })

  it('fitness: challenge ending in two days → participants who have not finished', async () => {
    await enable('fitness.challenge_ending')
    const u = await makeUser({ tag: 'nt-fit', tier: 'CLUB' })
    const tz = (await prisma.siteSetting.findUnique({ where: { key: 'vip.timeZone' } }))?.value || 'America/New_York'
    const { localDate, addDays } = await import('@/lib/vip/fitness/dates')
    const today = localDate(new Date(), tz)
    const c = await prisma.vipChallenge.create({ data: { slug: `zz-ch-${Date.now()}`, title: 'ZZ Challenge', metric: 'WORKOUTS', target: 10, startDate: addDays(today, -5), endDate: addDays(today, 2), published: true } })
    await prisma.vipChallengeParticipant.create({ data: { challengeId: c.id, userId: u.id } })
    const o = await sweepOpts()
    await sweepFitness(o)
    await sweepFitness(o)
    expect(sentTo(u.email).filter((x) => x.subject === '2 days left: ZZ Challenge')).toHaveLength(1)
  })

  it('Library what’s new: first sweep records, then new items go out once', async () => {
    await enable('library.whats_new')
    const u = await makeUser({ tag: 'nt-lib', tier: 'CLUB' })
    const o = await sweepOpts()
    await sweepLibraryWhatsNew(o) // baseline (or already recorded by an earlier run)
    await prisma.vipResource.create({ data: { title: 'ZZ Guide', category: 'GUIDES', kind: 'LINK', url: 'https://example.invalid/g', published: true } })
    vi.mocked(sendEmail).mockClear()
    await sweepLibraryWhatsNew(o)
    await sweepLibraryWhatsNew(o)
    const m = sentTo(u.email).filter((x) => x.subject === 'New in the Library this week')
    expect(m).toHaveLength(1)
    expect(m[0].html).toContain('ZZ Guide')
  })

  it('seen watermarks: the first call is a baseline, later ids are new until marked', async () => {
    const kind = `zz-kind-${Date.now()}`
    expect(await unseen(kind, ['a'])).toEqual([])
    expect(await unseen(kind, ['a', 'b'])).toEqual(['b'])
    await markSeen(kind, ['b'])
    expect(await unseen(kind, ['a', 'b'])).toEqual([])
  })
})

describe('security + cron', () => {
  it('new-device sign-in: first device recorded silently, a new one notified once', async () => {
    await enable('security.new_device')
    const u = await makeUser({ tag: 'nt-dev', tier: 'CLUB' })
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15'
    const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36'
    expect(await notifyNewDevice(u.id, mac)).toBe('known')
    expect(await notifyNewDevice(u.id, mac)).toBe('known')
    expect(await notifyNewDevice(u.id, win)).toBe('notified')
    expect(await notifyNewDevice(u.id, win)).toBe('known')
    const m = sentTo(u.email).filter((x) => x.subject === 'New sign-in to your Clubhouse account')
    expect(m).toHaveLength(1)
    expect(m[0].html).toContain('Chrome on Windows')
  })

  it('cron: refuses without the secret in production; dry run writes and sends nothing', async () => {
    const env = process.env as Record<string, string | undefined>
    env.CRON_SECRET = 'zz-cron'
    try {
      expect((await lifecycleGET(req('/api/cron/vip-lifecycle'))).status).toBe(403)
      for (const t of NOTIFICATION_TYPES) if (t.email) await enable(t.key)
      await new Promise((r) => setTimeout(r, 300)) // let earlier inline triggers settle
      const deliveries = () => prisma.vipNotificationDelivery.count({ where: { channel: { in: ['EMAIL', 'INAPP'] } } })
      const before = await deliveries()
      const res = await lifecycleGET(req('/api/cron/vip-lifecycle?dryRun=1&only=members,rsvps,events,rewards,academy,fitness', { headers: { authorization: 'Bearer zz-cron' } }))
      expect(res.status).toBe(200)
      expect(sent()).toHaveLength(0)
      // a dry run may record "seen" baselines, never a delivery
      expect(await deliveries()).toBe(before)
    } finally {
      delete env.CRON_SECRET
    }
  })

  it('a full run reports what ran and is idempotent', async () => {
    const r1 = await runVipLifecycle({ only: ['members', 'rsvps', 'events', 'rewards', 'academy', 'fitness'] })
    await new Promise((r) => setTimeout(r, 300))
    const count = await prisma.vipNotificationDelivery.count()
    const r2 = await runVipLifecycle({ only: ['members', 'rsvps', 'events', 'rewards', 'academy', 'fitness'] })
    expect(r1.ran).toEqual(r2.ran)
    expect(r1.ran.every((x) => !x.endsWith(':failed'))).toBe(true)
    expect(await prisma.vipNotificationDelivery.count()).toBe(count)
  })

  it('every type has a working switch pair in the toggle map', async () => {
    const t = await getNotificationToggles()
    expect(t.size).toBe(NOTIFICATION_TYPES.length)
  })
})
