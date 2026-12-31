import { prisma } from '@/lib/prisma'
import { formatEventTime } from '@/lib/vip/emails'
import { globalUrl, vipUrl } from '@/lib/vip/links'
import { adminIds, notify } from '@/lib/vip/notification-center'
import { bookingIcs } from './ics'

/**
 * Coaching notices (lib/vip/notification-types.ts, area Fitness / Team alerts).
 * Every type is new, so its email starts OFF until the owner switches it on at
 * /admin/vip/notifications; in-app lines are on. The meeting link never goes
 * into an email or calendar file — the member opens it from the call's page.
 */

export type BookingNotice = 'booked' | 'rescheduled' | 'confirmed' | 'cancelled' | 'notes'

export const bookingHref = (id: string) => `/coaching/${encodeURIComponent(id)}`
const adminHref = (id: string) => globalUrl(`/admin/vip/coaching/bookings/${encodeURIComponent(id)}`)

async function tz(): Promise<string> {
  const row = await prisma.siteSetting.findUnique({ where: { key: 'vip.timeZone' } })
  return row?.value?.trim() || 'America/New_York'
}

async function memberName(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, username: true, email: true, vipProfile: { select: { displayName: true } } } })
  return u?.vipProfile?.displayName || u?.name || u?.username || 'A member'
}

export async function notifyBooking(kind: BookingNotice, bookingId: string, opts: { byTeam?: boolean } = {}): Promise<void> {
  const b = await prisma.vipCoachingBooking.findUnique({ where: { id: bookingId } })
  if (!b) return
  const coach = await prisma.vipCoachingCoach.findUnique({ where: { id: b.coachId } })
  const coachName = coach?.name ?? 'your coach'
  const zone = await tz()
  const when = formatEventTime(b.startsAt, zone)
  const href = bookingHref(b.id)
  const ics = () => [{ filename: 'coaching-call.ics', content: bookingIcs(b, coachName, vipUrl(href)), contentType: `text/calendar; charset=utf-8; method=${b.status === 'CANCELLED' ? 'CANCEL' : 'PUBLISH'}` }]
  const icsLink = { label: 'Download the calendar file', href: `/api/vip/coaching/bookings/${b.id}/ics` }

  if (kind === 'booked' || kind === 'rescheduled') {
    const pending = b.status === 'PENDING'
    const title = kind === 'rescheduled' ? `Call moved: ${when}` : pending ? `Call requested: ${when}` : `Coaching call booked: ${when}`
    await notify({
      type: 'coaching.booked',
      userId: b.userId,
      scope: b.id,
      inApp: { title, body: pending ? `With ${coachName}. The team confirms it shortly.` : `With ${coachName}.`, href },
      attachments: pending ? undefined : ics(),
      email: () => ({
        subject: kind === 'rescheduled' ? `Your coaching call moved to ${when}` : pending ? `Coaching call requested: ${when}` : `Coaching call booked: ${when}`,
        heading: kind === 'rescheduled' ? 'Your call has a new time.' : pending ? 'Your call request is in.' : opts.byTeam ? 'The team booked a call for you.' : 'Your call is booked.',
        paragraphs: [
          pending
            ? `You asked for a coaching call with ${coachName}. The team confirms it shortly and we let you know.`
            : `Your coaching call with ${coachName} is on the calendar. The meeting link is on the call's page in the Clubhouse.`,
        ],
        rows: [['When', when], ['Coach', coachName]],
        cta: { label: 'Open the call', href: vipUrl(href) },
        links: pending ? undefined : [icsLink],
        note: pending ? undefined : 'The calendar file is attached to this email.',
      }),
    })
    if (!opts.byTeam) await alertTeam(b.id, `${kind === 'rescheduled' ? 'Call moved' : pending ? 'Call request' : 'New coaching call'}: ${when}`, `${await memberName(b.userId)} with ${coachName}.`, `${kind}:${b.id}`)
    return
  }

  if (kind === 'confirmed') {
    await notify({
      type: 'coaching.confirmed',
      userId: b.userId,
      scope: b.id,
      inApp: { title: `Call confirmed: ${when}`, body: `With ${coachName}.`, href },
      attachments: ics(),
      email: () => ({
        subject: `Coaching call confirmed: ${when}`,
        heading: 'Your call is confirmed.',
        paragraphs: [`Your coaching call with ${coachName} is confirmed. The meeting link is on the call's page in the Clubhouse.`],
        rows: [['When', when], ['Coach', coachName]],
        cta: { label: 'Open the call', href: vipUrl(href) },
        links: [icsLink],
        note: 'The calendar file is attached to this email.',
      }),
    })
    return
  }

  if (kind === 'cancelled') {
    const byMember = b.cancelledBy === 'MEMBER'
    // A reschedule cancels the old call — the "moved" notice covers it.
    if (byMember && b.cancelReason === 'Moved to a new time') return
    await notify({
      type: 'coaching.cancelled',
      userId: b.userId,
      scope: b.id,
      inApp: { title: `Call cancelled: ${when}`, body: byMember ? 'You cancelled this call.' : b.cancelReason || 'The team cancelled this call.', href },
      attachments: ics(),
      email: () => ({
        subject: `Coaching call cancelled: ${when}`,
        heading: byMember ? 'Your call is cancelled.' : 'The team cancelled your call.',
        paragraphs: [
          byMember
            ? `Your coaching call with ${coachName} is cancelled and no longer counts toward your month. Book another time from the Clubhouse whenever you like.`
            : `Your coaching call with ${coachName} was cancelled by the team${b.cancelReason ? `: ${b.cancelReason}` : '.'} It does not count toward your month. Book another time from the Clubhouse.`,
        ],
        rows: [['Was', when]],
        cta: { label: 'Book another time', href: vipUrl('/coaching') },
      }),
    })
    if (byMember) await alertTeam(b.id, `Call cancelled: ${when}`, `${await memberName(b.userId)} cancelled their call with ${coachName}.`, `cancel:${b.id}`)
    return
  }

  if (kind === 'notes') {
    await notify({
      type: 'coaching.notes',
      userId: b.userId,
      scope: `${b.id}:${b.updatedAt.getTime()}`,
      inApp: { title: 'Notes from your coaching call', body: `${coachName} added notes for your call on ${when}.`, href },
      email: () => ({
        subject: 'Notes from your coaching call',
        heading: 'Your coach left notes.',
        paragraphs: [`${coachName} added notes for your call on ${when}. Read them in the Clubhouse.`],
        cta: { label: 'Read the notes', href: vipUrl(href) },
      }),
    })
  }
}

async function alertTeam(bookingId: string, title: string, body: string, scope: string) {
  const href = adminHref(bookingId)
  for (const adminId of await adminIds()) {
    await notify({
      type: 'admin.coaching_booking',
      userId: adminId,
      scope,
      inApp: { title, body, href },
      email: () => ({ subject: title, heading: title, paragraphs: [body], cta: { label: 'Open the booking', href } }),
    })
  }
}

export async function notifyIntake(intakeId: string, isNew: boolean): Promise<void> {
  const i = await prisma.vipCoachingIntake.findUnique({ where: { id: intakeId } })
  if (!i) return
  const name = await memberName(i.userId)
  const href = globalUrl(`/admin/vip/coaching/intakes/${encodeURIComponent(i.id)}`)
  const title = isNew ? `New training intake: ${name}` : `Training intake updated: ${name}`
  for (const adminId of await adminIds()) {
    await notify({
      type: 'admin.training_intake',
      userId: adminId,
      scope: `${i.id}:${i.updatedAt.getTime()}`,
      inApp: { title, body: `${i.daysPerWeek} days a week · ${i.experience}`, href },
      email: () => ({ subject: title, heading: title, paragraphs: [`${name} sent a training intake for a custom program.`], cta: { label: 'Open the intake', href } }),
    })
  }
}

export async function notifyPlanReady(userId: string, program: { id: string; slug: string; title: string }): Promise<void> {
  const href = `/fitness/programs/${encodeURIComponent(program.slug)}`
  await notify({
    type: 'training.plan_ready',
    userId,
    scope: program.id,
    inApp: { title: `Your training program is ready: ${program.title}`, body: 'Built by the coaching team for you.', href },
    email: () => ({
      subject: `Your training program is ready: ${program.title}`,
      heading: 'Your custom program is ready.',
      paragraphs: [`The coaching team built ${program.title} for you. Open it in the Clubhouse and start it whenever you are ready.`],
      cta: { label: 'Open my program', href: vipUrl(href) },
    }),
  })
}
