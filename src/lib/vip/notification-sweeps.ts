import { publishScheduledPosts } from './scheduled-posts'
import { createHash } from 'node:crypto'
import type { MembershipTier } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { tierLabelOf, type TierLabels } from '@/lib/membership-tiers'
import { getTierLabels } from '@/lib/tier-benefits'
import { DISCLAIMER_FULL } from '@/components/vip/peptides/research-disclaimer'
import { TIER_RANK, tierAllows } from './access'
import { money } from './emails'
import { globalUrl, GLOBAL_LINKS } from './links'
import { onboardingSteps } from './onboarding'
import { upcomingRewardExpiries, monthLabel, periodFor } from './rewards'
import { pointsExpiryFor } from './points-expiry'
import { EARNED_TYPES, EARN_REVERSAL_PREFIX, monthlyLeaderboard } from './badges'
import { zonedParts } from './time'
import { localDate, addDays } from './fitness/dates'
import { researchLibraryIndex, RESEARCH_LIBRARY_HREF } from './peptides'
import { adminIds, markSeen, notify, sweepFloor, tally, unseen } from './notification-center'
import { sweepEvents, sweepOpts, sweepRsvps, type SweepOpts } from './notification-events'

/**
 * Every scheduled clubhouse notification (cron /api/cron/vip-lifecycle,
 * every 15 minutes). Each sweep reads rows that already exist and calls
 * notify(); notify() claims a unique delivery key first, so any number of
 * runs (or a run overlapping an inline trigger) delivers each one once.
 *
 *   every run    member lifecycle, RSVPs, events, redemptions, badges,
 *                referrals, Academy, fitness challenges, new content
 *   daily        (from vip.digestHourUtc) renewals, overdue, perks, expiring
 *                credit/points, milestones, points today, first-week nudges,
 *                failed-send alert
 *   Mondays      weekly digest          Thursdays  Library what's new
 *   1st          leaderboard finish + monthly points statement
 */

const DAY = 24 * 3600e3
const LOOKBACK = 3 * DAY
const ymd = (d: Date) => d.toISOString().slice(0, 10)
const fmtDate = (d: Date, tz: string) => new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'long', day: 'numeric', year: 'numeric' }).format(d)
/** Tier key → its live display name (admin-editable). */
const levelNamer = (names: TierLabels) => (t: string) => tierLabelOf(names, t, t)
const pts = (n: number) => n.toLocaleString('en-US')

// ─── Member lifecycle (state diff) ──────────────────────────────────────────

const print = (hash: string | null) => (hash ? createHash('sha256').update(`vip-state:${hash}`).digest('hex').slice(0, 32) : null)

export async function sweepMemberStates(o: SweepOpts) {
  const levelName = levelNamer(await getTierLabels())
  const since = await sweepFloor(o.now, 365 * DAY * 100) // = the go-live watermark
  const rows = await prisma.membership.findMany({
    select: {
      userId: true,
      tier: true,
      status: true,
      renewsAt: true,
      createdAt: true,
      paymentConfirmedAt: true,
      cancelledAt: true,
      freePeptideCreditsThisPeriod: true,
      freePeptidesUsedThisPeriod: true,
      user: { select: { email: true, name: true, passwordHash: true } },
    },
  })
  const states = new Map((await prisma.vipMemberState.findMany()).map((s) => [s.userId, s]))
  const admins = await adminIds()
  for (const m of rows) {
    const st = states.get(m.userId)
    const pw = print(m.user.passwordHash)
    const save = async () => {
      if (o.dryRun) return
      const data = { tier: m.tier, status: m.status, renewsAt: m.renewsAt, email: m.user.email, passwordPrint: pw }
      await prisma.vipMemberState.upsert({ where: { userId: m.userId }, update: data, create: { userId: m.userId, ...data } })
    }
    const today = ymd(o.now)
    const newMember = async () => {
      for (const adminId of admins) {
        const res = await notify({
          type: 'admin.new_member',
          userId: adminId,
          scope: m.userId,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: `New member: ${m.user.name || m.user.email}`, body: `${levelName(m.tier)} membership is active.`, href: globalUrl('/admin/vip/members') },
          email: () => ({
            subject: `New member: ${m.user.name || m.user.email} (${levelName(m.tier)})`,
            heading: 'A new member joined.',
            paragraphs: [`${m.user.name || m.user.email} is now an active ${levelName(m.tier)} member. Their welcome email goes out automatically.`],
            cta: { label: 'Open Clubhouse members', href: globalUrl('/admin/vip/members') },
          }),
        })
        tally(o.report, 'admin.new_member', res)
      }
    }
    if (!st) {
      const joined = m.paymentConfirmedAt ?? m.createdAt
      if (m.status === 'ACTIVE' && m.tier !== 'NONE' && joined >= since) await newMember()
      await save()
      continue
    }

    const wasActive = st.status === 'ACTIVE'
    const isActive = m.status === 'ACTIVE' && m.tier !== 'NONE'
    if (!wasActive && isActive) {
      if (st.status === 'PENDING_PAYMENT' || st.tier === 'NONE') await newMember()
      else {
        const res = await notify({
          type: 'membership.reactivated',
          userId: m.userId,
          scope: `${st.status}:${today}`,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: 'Welcome back to the Clubhouse', body: `Your ${levelName(m.tier)} membership is active again.`, href: '/dashboard' },
          email: () => ({
            subject: 'Welcome back to the Clubhouse',
            heading: 'Good to have you back.',
            paragraphs: [`Your ${levelName(m.tier)} membership is active again, and everything is where you left it — your points, courses and progress.`],
            cta: { label: 'Open the Clubhouse', href: '/dashboard' },
          }),
        })
        tally(o.report, 'membership.reactivated', res)
      }
    }
    if (wasActive && (m.status === 'PAST_DUE' || m.status === 'PAUSED')) {
      const res = await notify({
        type: 'membership.lapsed',
        userId: m.userId,
        scope: `${m.status}:${m.renewsAt ? ymd(m.renewsAt) : today}`,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: 'Your Clubhouse access is paused', body: 'Settle the renewal to pick up where you left off.', href: GLOBAL_LINKS.manageMembership() },
        email: () => ({
          subject: 'Your Clubhouse access is paused',
          heading: 'Your membership is paused.',
          paragraphs: [
            'Your renewal payment has not come through, so member benefits and the Clubhouse are paused for now.',
            'Nothing is lost: your points, courses and progress are kept, and paying the open invoice switches everything back on straight away.',
          ],
          cta: { label: 'Manage your membership', href: GLOBAL_LINKS.manageMembership() },
        }),
      })
      tally(o.report, 'membership.lapsed', res)
    }
    if (st.status !== 'CANCELLED' && m.status === 'CANCELLED') {
      const res = await notify({
        type: 'membership.cancelled',
        userId: m.userId,
        scope: m.cancelledAt ? ymd(m.cancelledAt) : today,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: 'Your membership has been cancelled', body: 'You are welcome back any time.', href: GLOBAL_LINKS.manageMembership() },
        email: () => ({
          subject: 'Your membership has been cancelled',
          heading: 'Your membership is cancelled.',
          paragraphs: [
            'We have cancelled your Vitality membership, and the Clubhouse closes with it.',
            'Your points and course progress are kept on your account. If you rejoin, the Clubhouse opens again with everything in place.',
          ],
          cta: { label: 'Rejoin any time', href: GLOBAL_LINKS.join() },
          note: 'Did not ask for this? Reply to this email and the team will look into it.',
        }),
      })
      tally(o.report, 'membership.cancelled', res)
    }
    if (wasActive && isActive && st.tier !== m.tier && st.tier !== 'NONE') {
      const up = TIER_RANK[m.tier] > TIER_RANK[st.tier as MembershipTier]
      const type = up ? 'membership.tier_upgraded' : 'membership.tier_downgraded'
      const res = await notify({
        type,
        userId: m.userId,
        scope: `${st.tier}:${m.tier}:${today}`,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: up ? `You are now ${levelName(m.tier)}` : `Your membership is now ${levelName(m.tier)}`, body: up ? 'New courses, sessions and a bigger monthly credit are open to you.' : 'Your Clubhouse access now follows this level.', href: '/dashboard' },
        email: () => ({
          subject: up ? `You are now ${levelName(m.tier)}` : `Your membership is now ${levelName(m.tier)}`,
          heading: up ? `Welcome to ${levelName(m.tier)}.` : 'Your membership level changed.',
          paragraphs: [
            up
              ? `Your membership moved up from ${levelName(st.tier)} to ${levelName(m.tier)}. Courses, live sessions and rewards for your new level are open now.`
              : `Your membership moved from ${levelName(st.tier)} to ${levelName(m.tier)}. Courses and sessions above this level close, and your progress is kept if you move back up.`,
          ],
          cta: { label: 'Open the Clubhouse', href: '/dashboard' },
        }),
      })
      tally(o.report, type, res)
    }
    if (isActive && wasActive && st.renewsAt && m.renewsAt && m.renewsAt > st.renewsAt && m.freePeptideCreditsThisPeriod > m.freePeptidesUsedThisPeriod) {
      const res = await notify({
        type: 'membership.monthly_perk',
        userId: m.userId,
        scope: ymd(m.renewsAt),
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: 'Your monthly member perk is ready', body: 'It applies at vitalityproject.global checkout this cycle.', href: GLOBAL_LINKS.manageMembership() },
        email: () => ({
          subject: 'Your monthly member perk is ready',
          heading: 'Your monthly perk is ready.',
          paragraphs: [`Your renewal is confirmed and this cycle’s ${levelName(m.tier)} member perk is waiting at vitalityproject.global. It resets when the next cycle starts.`],
          cta: { label: 'See your membership', href: GLOBAL_LINKS.manageMembership() },
        }),
      })
      tally(o.report, 'membership.monthly_perk', res)
    }
    if (st.passwordPrint && pw && st.passwordPrint !== pw) {
      const res = await notify({
        type: 'security.password_changed',
        userId: m.userId,
        scope: pw,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: 'Your password was changed', body: 'If this was not you, reset it now.', href: GLOBAL_LINKS.resetPassword() },
        email: () => ({
          subject: 'Your Vitality password was changed',
          heading: 'Your password was changed.',
          paragraphs: ['The password for your Vitality account (the Clubhouse and vitalityproject.global) was just changed.', 'If you made this change, there is nothing else to do. If you did not, reset your password now and reply to this email.'],
          cta: { label: 'Reset your password', href: GLOBAL_LINKS.resetPassword() },
        }),
      })
      tally(o.report, 'security.password_changed', res)
    }
    if (st.email && st.email.toLowerCase() !== m.user.email.toLowerCase()) {
      const oldAddress = st.email
      const res = await notify({
        type: 'security.email_changed',
        userId: m.userId,
        scope: createHash('sha256').update(m.user.email.toLowerCase()).digest('hex').slice(0, 24),
        emailTo: oldAddress,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: 'Your sign-in email was changed', body: 'Sign in with the new address from now on.', href: '/settings' },
        email: () => ({
          subject: 'Your Vitality sign-in email was changed',
          heading: 'Your sign-in email was changed.',
          paragraphs: [
            'The sign-in email on your Vitality account was changed, so this address will not receive account emails any more.',
            'If you made this change, there is nothing else to do. If you did not, reply to this email straight away so the team can secure your account.',
          ],
        }),
      })
      tally(o.report, 'security.email_changed', res)
    }
    await save()
  }
}

// ─── Daily: renewals, overdue, perks, credit ────────────────────────────────

export async function sweepMembershipDaily(o: SweepOpts) {
  const levelName = levelNamer(await getTierLabels())
  const soon = new Date(o.now.getTime() + 3 * DAY)
  const active = await prisma.membership.findMany({
    where: { status: 'ACTIVE', tier: { not: 'NONE' }, renewsAt: { not: null } },
    select: { userId: true, tier: true, renewsAt: true, freePeptideCreditsThisPeriod: true, freePeptidesUsedThisPeriod: true },
  })
  for (const m of active) {
    const r = m.renewsAt!
    const date = fmtDate(r, o.tz)
    if (r > o.now && r <= soon) {
      const res = await notify({
        type: 'membership.renewal_upcoming',
        userId: m.userId,
        scope: ymd(r),
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Your membership renews on ${date}`, body: 'Your invoice comes from vitalityproject.global.', href: GLOBAL_LINKS.manageMembership() },
        email: () => ({
          subject: `Your membership renews on ${date}`,
          heading: 'Your renewal is coming up.',
          paragraphs: [`Your ${levelName(m.tier)} membership renews on ${date}. The invoice comes from vitalityproject.global with the Zelle details.`],
          cta: { label: 'Manage your membership', href: GLOBAL_LINKS.manageMembership() },
        }),
      })
      tally(o.report, 'membership.renewal_upcoming', res)
    }
    if (r < o.now && r > new Date(o.now.getTime() - 14 * DAY)) {
      const res = await notify({
        type: 'membership.payment_overdue',
        userId: m.userId,
        scope: ymd(r),
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: 'Your renewal payment is overdue', body: 'Pay the open invoice to keep the Clubhouse open.', href: GLOBAL_LINKS.manageMembership() },
        email: () => ({
          subject: 'Your renewal payment is overdue',
          heading: 'Your renewal is overdue.',
          paragraphs: [`Your membership was due to renew on ${date} and the payment has not arrived yet. Pay the open invoice to keep member benefits and the Clubhouse open.`],
          cta: { label: 'Manage your membership', href: GLOBAL_LINKS.manageMembership() },
        }),
      })
      tally(o.report, 'membership.payment_overdue', res)
    }
    if (r > o.now && r <= new Date(o.now.getTime() + 5 * DAY) && m.freePeptideCreditsThisPeriod > m.freePeptidesUsedThisPeriod) {
      const res = await notify({
        type: 'membership.perk_expiring',
        userId: m.userId,
        scope: ymd(r),
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Your monthly perk resets on ${date}`, body: 'Use it at vitalityproject.global before then.', href: GLOBAL_LINKS.shop() },
        email: () => ({
          subject: `Your monthly perk resets on ${date}`,
          heading: 'Your monthly perk is still waiting.',
          paragraphs: [`This cycle’s member perk has not been used yet. It resets on ${date}, when your next cycle starts.`],
          cta: { label: 'Visit vitalityproject.global', href: GLOBAL_LINKS.shop() },
        }),
      })
      tally(o.report, 'membership.perk_expiring', res)
    }
  }

  // Reward credit expiring within 14 days.
  const holders = await prisma.vipRewardGrant.findMany({ distinct: ['userId'], select: { userId: true } })
  for (const { userId } of holders) {
    const lots = (await upcomingRewardExpiries(userId)).filter((l) => l.expiresAt > o.now && l.expiresAt <= new Date(o.now.getTime() + 14 * DAY))
    if (!lots.length) continue
    const cents = lots.reduce((n, l) => n + l.cents, 0)
    const first = lots[0].expiresAt
    const res = await notify({
      type: 'membership.credit_expiring',
      userId,
      scope: ymd(first),
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `${money(cents)} of credit expires on ${fmtDate(first, o.tz)}`, body: 'Spend it at vitalityproject.global checkout.', href: GLOBAL_LINKS.shop() },
      email: () => ({
        subject: `${money(cents)} of credit expires on ${fmtDate(first, o.tz)}`,
        heading: 'Some of your credit is about to expire.',
        paragraphs: [`${money(cents)} of your monthly reward credit expires on ${fmtDate(first, o.tz)}. It applies at vitalityproject.global checkout, on top of member pricing.`],
        cta: { label: 'Use it at vitalityproject.global', href: GLOBAL_LINKS.shop() },
      }),
    })
    tally(o.report, 'membership.credit_expiring', res)
  }
}

// ─── Daily: points ──────────────────────────────────────────────────────────

const MILESTONES = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000]

async function earnedBetween(accountId: string, from: Date | null, to: Date): Promise<number> {
  const createdAt = { ...(from ? { gte: from } : {}), lt: to }
  const [earned, reversed] = await Promise.all([
    prisma.loyaltyTransaction.aggregate({ where: { accountId, createdAt, type: { in: EARNED_TYPES }, points: { gt: 0 } }, _sum: { points: true } }),
    prisma.loyaltyTransaction.aggregate({ where: { accountId, createdAt, type: 'REVERSAL', idempotencyKey: { startsWith: EARN_REVERSAL_PREFIX } }, _sum: { points: true } }),
  ])
  return (earned._sum.points ?? 0) + (reversed._sum.points ?? 0)
}

export async function sweepPointsDaily(o: SweepOpts) {
  const floor = await sweepFloor(o.now, 2 * DAY)
  const dayAgo = new Date(o.now.getTime() - DAY)
  const accounts = await prisma.loyaltyAccount.findMany({
    where: { user: { OR: [{ role: 'ADMIN' }, { membership: { status: 'ACTIVE', tier: { not: 'NONE' } } }] } },
    select: { id: true, userId: true, points: true },
  })
  const today = localDate(o.now, o.tz)
  for (const a of accounts) {
    // Points earned in the last day — one line, never one per award.
    const day = await earnedBetween(a.id, dayAgo > floor ? dayAgo : floor, o.now)
    if (day > 0) {
      const res = await notify({
        type: 'points.earned_daily',
        userId: a.userId,
        scope: today,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `You earned ${pts(day)} points today`, body: `Balance: ${pts(a.points)} points.`, href: '/rewards' },
        email: () => ({
          subject: `You earned ${pts(day)} points today`,
          heading: `+${pts(day)} points today.`,
          paragraphs: ['Lessons, workouts, check-ins, sessions and purchases all add up. Every line is in your rewards history.'],
          rows: [['Balance', `${pts(a.points)} points`]],
          cta: { label: 'See your rewards', href: '/rewards' },
        }),
      })
      tally(o.report, 'points.earned_daily', res)
    }

    // Milestones crossed since the floor.
    const before = await earnedBetween(a.id, null, floor)
    const recent = await earnedBetween(a.id, floor, o.now)
    const crossed = MILESTONES.filter((m) => before < m && before + recent >= m)
    if (crossed.length) {
      const m = crossed[crossed.length - 1]
      const res = await notify({
        type: 'points.milestone',
        userId: a.userId,
        scope: String(m),
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `You passed ${pts(m)} points`, body: 'A milestone worth marking.', href: '/rewards' },
        email: () => ({
          subject: `You passed ${pts(m)} points`,
          heading: `${pts(m)} points earned.`,
          paragraphs: [`You have now earned more than ${pts(m)} points in the Clubhouse. Points spend on rewards, trainings and store credit.`],
          cta: { label: 'Browse rewards', href: '/rewards/catalog' },
        }),
      })
      tally(o.report, 'points.milestone', res)
    }

    // Balance expiring after inactivity (30 and 7 days before).
    if (a.points > 0) {
      const exp = await pointsExpiryFor(a.userId)
      if (exp && exp.expiresAt > o.now) {
        const days = (exp.expiresAt.getTime() - o.now.getTime()) / DAY
        const bucket = days <= 7 ? '7' : days <= 30 ? '30' : null
        if (bucket) {
          const date = fmtDate(exp.expiresAt, o.tz)
          const res = await notify({
            type: 'points.expiring',
            userId: a.userId,
            scope: `${bucket}:${ymd(exp.expiresAt)}`,
            ctx: o.ctx,
            dryRun: o.dryRun,
            inApp: { title: `${pts(exp.points)} points expire on ${date}`, body: 'Any points activity keeps them.', href: '/rewards' },
            email: () => ({
              subject: `${pts(exp.points)} points expire on ${date}`,
              heading: 'Your points are about to expire.',
              paragraphs: [
                `Your balance of ${pts(exp.points)} points expires on ${date} after ${exp.months} months without points activity.`,
                'Earning or spending anything — a lesson, a check-in, a reward — keeps the whole balance.',
              ],
              cta: { label: 'Spend or earn now', href: '/rewards' },
            }),
          })
          tally(o.report, 'points.expiring', res)
        }
      }
    }
  }
}

// ─── Monthly (the 1st): leaderboard finish + statement ──────────────────────

export async function sweepMonthly(o: SweepOpts) {
  const prev = new Date(Date.UTC(o.now.getUTCFullYear(), o.now.getUTCMonth() - 1, 15))
  const period = periodFor(prev)
  const label = monthLabel(period)
  const board = await monthlyLeaderboard({ period, limit: 10 })
  for (const row of board) {
    const res = await notify({
      type: 'points.leaderboard',
      userId: row.userId,
      scope: period,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `You finished #${row.rank} for ${label}`, body: `${pts(row.points)} points earned.`, href: '/rewards/leaderboard' },
      email: () => ({
        subject: `You finished #${row.rank} for ${label}`,
        heading: `#${row.rank} on the ${label} leaderboard.`,
        paragraphs: [`You earned ${pts(row.points)} points in ${label} — one of the ten most active members in the Clubhouse.`],
        cta: { label: 'See the leaderboard', href: '/rewards/leaderboard' },
        note: 'Prefer not to be listed? Switch it off on the Rewards page.',
      }),
    })
    tally(o.report, 'points.leaderboard', res)
  }

  const start = new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth(), 1))
  const end = new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1))
  const active = await prisma.loyaltyTransaction.groupBy({ by: ['accountId'], where: { createdAt: { gte: start, lt: end } } })
  for (const { accountId } of active) {
    const acct = await prisma.loyaltyAccount.findUnique({ where: { id: accountId }, select: { userId: true, points: true } })
    if (!acct) continue
    const lines = await prisma.loyaltyTransaction.findMany({ where: { accountId, createdAt: { gte: start, lt: end } }, select: { points: true } })
    const earned = lines.filter((l) => l.points > 0).reduce((n, l) => n + l.points, 0)
    const spent = -lines.filter((l) => l.points < 0).reduce((n, l) => n + l.points, 0)
    const res = await notify({
      type: 'points.statement',
      userId: acct.userId,
      scope: period,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `Your ${label} points statement`, body: `+${pts(earned)} in, −${pts(spent)} out.`, href: '/rewards' },
      email: () => ({
        subject: `Your ${label} points statement`,
        heading: `${label} in points.`,
        paragraphs: ['Here is how your points moved last month. Every line is in your rewards history.'],
        rows: [['Points in', `+${pts(earned)}`], ['Points out', `−${pts(spent)}`], ['Balance today', pts(acct.points)]],
        cta: { label: 'See the full history', href: '/rewards' },
      }),
    })
    tally(o.report, 'points.statement', res)
  }
}

// ─── Redemptions, badges, referrals ─────────────────────────────────────────

const KIND_NEEDS_TEAM = new Set(['PRODUCT', 'MERCH', 'EXPERIENCE'])

export async function sweepRewards(o: SweepOpts, filter: { userId?: string } = {}) {
  const floor = await sweepFloor(o.now, LOOKBACK)
  const who = filter.userId ? { userId: filter.userId } : {}
  const reds = await prisma.vipRedemption.findMany({
    where: { ...who, OR: [{ createdAt: { gte: floor } }, { approvedAt: { gte: floor } }, { fulfilledAt: { gte: floor } }, { cancelledAt: { gte: floor } }] },
  })
  const admins = reds.some((r) => r.createdAt >= floor && KIND_NEEDS_TEAM.has(r.kind)) ? await adminIds() : []
  for (const r of reds) {
    const title = r.optionLabel ? `${r.title} (${r.optionLabel})` : r.title
    const instant = !!r.fulfilledAt && r.fulfilledAt.getTime() - r.createdAt.getTime() < 60_000
    if (r.createdAt >= floor) {
      const res = await notify({
        type: 'reward.redeemed',
        userId: r.userId,
        scope: r.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Redeemed: ${title}`, body: `${pts(r.pointsSpent)} points${instant ? ' — it is already in your account.' : ' — the team will be in touch.'}`, href: '/rewards/redemptions' },
        email: () => ({
          subject: `Redeemed: ${title}`,
          heading: 'Reward redeemed.',
          paragraphs: [instant ? `${title} is already in your account.` : `Your request for ${title} is in the team’s queue. We will let you know when it is approved and on its way.`],
          rows: [['Points spent', pts(r.pointsSpent)]],
          cta: { label: 'See your rewards', href: '/rewards/redemptions' },
        }),
      })
      tally(o.report, 'reward.redeemed', res)
      if (KIND_NEEDS_TEAM.has(r.kind) && r.status === 'REQUESTED') {
        for (const adminId of admins) {
          const ar = await notify({
            type: 'admin.redemption_requested',
            userId: adminId,
            scope: r.id,
            ctx: o.ctx,
            dryRun: o.dryRun,
            inApp: { title: `Reward request: ${title}`, body: `${pts(r.pointsSpent)} points — waiting in the queue.`, href: globalUrl('/admin/vip/rewards/redemptions') },
            email: () => ({
              subject: `Reward request: ${title}`,
              heading: 'A reward request is waiting.',
              paragraphs: [`A member redeemed ${title} for ${pts(r.pointsSpent)} points. Approve, fulfil or cancel it from the queue.`],
              cta: { label: 'Open the queue', href: globalUrl('/admin/vip/rewards/redemptions') },
            }),
          })
          tally(o.report, 'admin.redemption_requested', ar)
        }
      }
    }
    if (r.approvedAt && r.approvedAt >= floor && !r.fulfilledAt && r.status !== 'CANCELLED') {
      const res = await notify({
        type: 'reward.approved',
        userId: r.userId,
        scope: r.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Approved: ${title}`, body: 'The team is preparing it.', href: '/rewards/redemptions' },
        email: () => ({
          subject: `Approved: ${title}`,
          heading: 'Your reward is approved.',
          paragraphs: [`The team approved ${title} and is getting it ready. We will let you know when it is on its way.`],
          cta: { label: 'See your rewards', href: '/rewards/redemptions' },
        }),
      })
      tally(o.report, 'reward.approved', res)
    }
    if (r.fulfilledAt && r.fulfilledAt >= floor && !instant && r.status === 'FULFILLED') {
      const res = await notify({
        type: 'reward.fulfilled',
        userId: r.userId,
        scope: r.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `On its way: ${title}`, body: r.trackingNumber ? `Tracking: ${r.trackingNumber}` : 'Marked fulfilled by the team.', href: '/rewards/redemptions' },
        email: () => ({
          subject: `On its way: ${title}`,
          heading: 'Your reward is fulfilled.',
          paragraphs: [`The team has fulfilled ${title}.${r.trackingNumber ? ' Tracking is below.' : ''}`],
          ...(r.trackingNumber ? { rows: [['Tracking', r.trackingNumber]] as Array<[string, string]> } : {}),
          cta: { label: 'See your rewards', href: '/rewards/redemptions' },
        }),
      })
      tally(o.report, 'reward.fulfilled', res)
    }
    if (r.cancelledAt && r.cancelledAt >= floor && r.status === 'CANCELLED') {
      const res = await notify({
        type: 'reward.cancelled',
        userId: r.userId,
        scope: r.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `Cancelled: ${title}`, body: `${pts(r.pointsSpent)} points are back in your balance.`, href: '/rewards/redemptions' },
        email: () => ({
          subject: `Cancelled: ${title} — points returned`,
          heading: 'Reward cancelled, points returned.',
          paragraphs: [`${title} was cancelled${r.cancelledBy === 'member' ? ' at your request' : ' by the team'}, and the ${pts(r.pointsSpent)} points are back in your balance.`],
          cta: { label: 'Browse rewards', href: '/rewards/catalog' },
        }),
      })
      tally(o.report, 'reward.cancelled', res)
    }
  }

  const badges = await prisma.vipUserBadge.findMany({ where: { ...who, awardedAt: { gte: floor } } })
  for (const b of badges) {
    const res = await notify({
      type: 'badge.earned',
      userId: b.userId,
      scope: b.badgeKey,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `New badge: ${b.label}`, body: 'It shows on your rewards page.', href: '/rewards' },
      email: () => ({
        subject: `New badge: ${b.label}`,
        heading: 'You earned a badge.',
        paragraphs: [`${b.label} is now on your Clubhouse rewards page.`],
        cta: { label: 'See your badges', href: '/rewards' },
      }),
    })
    tally(o.report, 'badge.earned', res)
  }

  if (filter.userId) return
  const refs = await prisma.vipReferral.findMany({ where: { OR: [{ createdAt: { gte: floor } }, { awardedAt: { gte: floor } }] } })
  const joinedRefs = await prisma.vipReferral.findMany({ where: { referredUserId: { in: (await prisma.membership.findMany({ where: { paymentConfirmedAt: { gte: floor } }, select: { userId: true } })).map((m) => m.userId) } } })
  for (const ref of refs) {
    if (ref.createdAt >= floor) {
      const res = await notify({
        type: 'referral.signed_up',
        userId: ref.referrerUserId,
        scope: ref.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: 'Someone joined with your invite link', body: 'You earn referral points when their first payment is confirmed.', href: '/rewards' },
        email: () => ({
          subject: 'Someone joined with your invite link',
          heading: 'Your invite worked.',
          paragraphs: ['Someone just signed up for a membership with your invite link. When their first payment is confirmed, your referral points land automatically.'],
          cta: { label: 'See your rewards', href: '/rewards' },
        }),
      })
      tally(o.report, 'referral.signed_up', res)
    }
    if (ref.awardedAt && ref.awardedAt >= floor) {
      const txn = ref.awardTxnId ? await prisma.loyaltyTransaction.findUnique({ where: { id: ref.awardTxnId }, select: { points: true } }) : null
      const n = txn?.points ?? 0
      const res = await notify({
        type: 'referral.reward_earned',
        userId: ref.referrerUserId,
        scope: ref.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `You earned ${pts(n)} referral points`, body: 'Thanks for bringing someone in.', href: '/rewards' },
        email: () => ({
          subject: `You earned ${pts(n)} referral points`,
          heading: `+${pts(n)} points.`,
          paragraphs: ['The member you referred has paid their first invoice, so your referral points are in your balance. Thank you for growing the Clubhouse.'],
          cta: { label: 'See your rewards', href: '/rewards' },
        }),
      })
      tally(o.report, 'referral.reward_earned', res)
    }
  }
  for (const ref of joinedRefs) {
    const res = await notify({
      type: 'referral.joined',
      userId: ref.referrerUserId,
      scope: ref.id,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: 'Your referral is now a member', body: 'Say hello in Introductions.', href: '/feed?space=introductions' },
      email: () => ({
        subject: 'Your referral is now a member',
        heading: 'They are in.',
        paragraphs: ['The person you invited is now an active member of the Clubhouse. Look out for them in Introductions.'],
        cta: { label: 'Open Introductions', href: '/feed?space=introductions' },
      }),
    })
    tally(o.report, 'referral.joined', res)
  }
}

// ─── Academy ────────────────────────────────────────────────────────────────

export async function sweepAcademy(o: SweepOpts) {
  const floor = await sweepFloor(o.now, LOOKBACK)
  const certs = await prisma.vipCertificate.findMany({ where: { issuedAt: { gte: floor } } })
  for (const c of certs) {
    const res = await notify({
      type: 'academy.course_completed',
      userId: c.userId,
      scope: c.courseId,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `Certificate earned: ${c.courseTitle}`, body: 'Well done — it is ready to view and share.', href: `/certificate/${c.code}` },
      email: () => ({
        subject: `Certificate earned: ${c.courseTitle}`,
        heading: 'Course complete.',
        paragraphs: [`You finished every lesson in ${c.courseTitle}. Your certificate is ready, and anyone can check it with its code.`],
        rows: [['Certificate code', c.code]],
        cta: { label: 'View your certificate', href: `/certificate/${c.code}` },
        links: [{ label: 'Find your next course', href: '/classroom' }],
      }),
    })
    tally(o.report, 'academy.course_completed', res)
  }

  const grants = await prisma.vipCourseGrant.findMany({ where: { createdAt: { gte: floor }, NOT: { source: 'purchase' } } })
  if (grants.length) {
    const courses = new Map((await prisma.vipCourse.findMany({ where: { id: { in: grants.map((g) => g.courseId) } }, select: { id: true, slug: true, title: true } })).map((c) => [c.id, c]))
    for (const g of grants) {
      const c = courses.get(g.courseId)
      if (!c) continue
      const res = await notify({
        type: 'academy.course_unlocked',
        userId: g.userId,
        scope: g.courseId,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `${c.title} is open`, body: 'It is in your Academy now.', href: `/classroom/${c.slug}` },
        email: () => ({
          subject: `${c.title} is open`,
          heading: 'A course just opened for you.',
          paragraphs: [`${c.title} is now in your Academy. Your progress saves as you go, and finishing it earns a certificate.`],
          cta: { label: 'Start the course', href: `/classroom/${c.slug}` },
        }),
      })
      tally(o.report, 'academy.course_unlocked', res)
    }
  }

  // Course started: the member's first completed lesson in a course.
  const recent = await prisma.vipLessonProgress.findMany({
    where: { completedAt: { gte: floor } },
    select: { userId: true, lesson: { select: { module: { select: { course: { select: { id: true, slug: true, title: true } } } } } } },
  })
  const pairs = new Map<string, { userId: string; course: { id: string; slug: string; title: string } }>()
  for (const r of recent) pairs.set(`${r.userId}:${r.lesson.module.course.id}`, { userId: r.userId, course: r.lesson.module.course })
  for (const { userId, course } of pairs.values()) {
    const earlier = await prisma.vipLessonProgress.count({ where: { userId, completedAt: { lt: floor }, lesson: { module: { courseId: course.id } } } })
    if (earlier > 0) continue
    const total = await prisma.vipLesson.count({ where: { published: true, module: { courseId: course.id } } })
    const res = await notify({
      type: 'academy.enrolled',
      userId,
      scope: course.id,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `You started ${course.title}`, body: `${total} lessons — pick up where you left off any time.`, href: `/classroom/${course.slug}` },
      email: () => ({
        subject: `You started ${course.title}`,
        heading: 'Good start.',
        paragraphs: [`You completed your first lesson in ${course.title}. The course has ${total} lessons; your place is saved, and finishing earns a certificate.`],
        cta: { label: 'Continue the course', href: `/classroom/${course.slug}` },
      }),
    })
    tally(o.report, 'academy.enrolled', res)
  }

  // New courses (members whose level opens them; purchase-only courses go to everyone as "available").
  const published = await prisma.vipCourse.findMany({ where: { published: true }, select: { id: true, slug: true, title: true, summary: true, minTier: true, purchaseOnly: true } })
  const freshCourses = new Set(await unseen('course', published.map((c) => c.id)))
  const memberships = freshCourses.size ? await prisma.membership.findMany({ where: { status: 'ACTIVE', tier: { not: 'NONE' } }, select: { userId: true, tier: true } }) : []
  for (const c of published.filter((x) => freshCourses.has(x.id))) {
    for (const m of memberships.filter((mm) => c.purchaseOnly || tierAllows(mm.tier, c.minTier))) {
      const res = await notify({
        type: 'academy.new_course',
        userId: m.userId,
        scope: c.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `New in the Academy: ${c.title}`, body: c.summary?.slice(0, 160) ?? null, href: `/classroom/${c.slug}` },
        email: () => ({
          subject: `New in the Academy: ${c.title}`,
          heading: c.title,
          paragraphs: ['A new course is in the Clubhouse Academy.', ...(c.summary ? [c.summary.slice(0, 400)] : [])],
          cta: { label: 'Open the course', href: `/classroom/${c.slug}` },
        }),
      })
      tally(o.report, 'academy.new_course', res)
    }
    if (!o.dryRun) await markSeen('course', [c.id])
  }

  // New lessons in courses members have started (lessons of brand-new courses are covered above).
  const lessons = await prisma.vipLesson.findMany({ where: { published: true, module: { course: { published: true } } }, select: { id: true, title: true, module: { select: { courseId: true, course: { select: { slug: true, title: true } } } } } })
  const freshLessons = await unseen('lesson', lessons.map((l) => l.id))
  const byId = new Map(lessons.map((l) => [l.id, l]))
  for (const id of freshLessons) {
    const l = byId.get(id)!
    if (freshCourses.has(l.module.courseId)) {
      if (!o.dryRun) await markSeen('lesson', [id])
      continue
    }
    const learners = await prisma.vipLessonProgress.findMany({ where: { lesson: { module: { courseId: l.module.courseId } } }, distinct: ['userId'], select: { userId: true } })
    for (const { userId } of learners) {
      const res = await notify({
        type: 'academy.new_lesson',
        userId,
        scope: l.id,
        ctx: o.ctx,
        dryRun: o.dryRun,
        inApp: { title: `New lesson in ${l.module.course.title}`, body: l.title, href: `/classroom/lessons/${l.id}` },
        email: () => ({
          subject: `New lesson in ${l.module.course.title}`,
          heading: l.title,
          paragraphs: [`A new lesson was added to ${l.module.course.title}, a course you have started.`],
          cta: { label: 'Open the lesson', href: `/classroom/lessons/${l.id}` },
        }),
      })
      tally(o.report, 'academy.new_lesson', res)
    }
    if (!o.dryRun) await markSeen('lesson', [id])
  }
}

// ─── Fitness challenges ─────────────────────────────────────────────────────

export async function sweepFitness(o: SweepOpts) {
  const floor = await sweepFloor(o.now, LOOKBACK)
  const today = localDate(o.now, o.tz)
  const challenges = await prisma.vipChallenge.findMany({ where: { published: true }, include: { participants: true } })
  const href = (slug: string) => `/fitness/challenges/${slug}`

  const fresh = new Set(await unseen('challenge', challenges.filter((c) => c.endDate >= today).map((c) => c.id)))
  const memberships = fresh.size ? await prisma.membership.findMany({ where: { status: 'ACTIVE', tier: { not: 'NONE' } }, select: { userId: true, tier: true } }) : []
  for (const c of challenges) {
    if (fresh.has(c.id)) {
      for (const m of memberships.filter((mm) => tierAllows(mm.tier, c.minTier))) {
        const res = await notify({
          type: 'fitness.challenge_announced',
          userId: m.userId,
          scope: c.id,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: `New challenge: ${c.title}`, body: `${c.startDate} to ${c.endDate}.`, href: href(c.slug) },
          email: () => ({
            subject: `New challenge: ${c.title}`,
            heading: c.title,
            paragraphs: ['A new fitness challenge is open to join.', ...(c.description ? [c.description.slice(0, 400)] : [])],
            rows: [['Runs', `${c.startDate} to ${c.endDate}`], ...(c.pointsReward ? [['Finish and earn', `${pts(c.pointsReward)} points`] as [string, string]] : [])],
            cta: { label: 'See the challenge', href: href(c.slug) },
          }),
        })
        tally(o.report, 'fitness.challenge_announced', res)
      }
      if (!o.dryRun) await markSeen('challenge', [c.id])
    }

    for (const p of c.participants) {
      if (c.startDate === today && p.joinedAt < o.now) {
        const res = await notify({
          type: 'fitness.challenge_started',
          userId: p.userId,
          scope: c.id,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: `${c.title} starts today`, body: `Runs until ${c.endDate}.`, href: href(c.slug) },
          email: () => ({
            subject: `${c.title} starts today`,
            heading: 'Your challenge starts today.',
            paragraphs: [`${c.title} runs from today until ${c.endDate}. Everything you log counts toward the goal.`],
            cta: { label: 'Open the challenge', href: href(c.slug) },
          }),
        })
        tally(o.report, 'fitness.challenge_started', res)
      }
      if (addDays(today, 2) === c.endDate && !p.completedAt) {
        const res = await notify({
          type: 'fitness.challenge_ending',
          userId: p.userId,
          scope: c.id,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: `2 days left: ${c.title}`, body: 'There is still time to reach the goal.', href: href(c.slug) },
          email: () => ({
            subject: `2 days left: ${c.title}`,
            heading: 'Two days to go.',
            paragraphs: [`${c.title} ends on ${c.endDate}. There is still time to reach the goal.`],
            cta: { label: 'See where you stand', href: href(c.slug) },
          }),
        })
        tally(o.report, 'fitness.challenge_ending', res)
      }
      if (p.completedAt && p.completedAt >= floor) {
        const res = await notify({
          type: 'fitness.challenge_goal',
          userId: p.userId,
          scope: c.id,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: `Goal reached: ${c.title}`, body: c.pointsReward ? `+${pts(c.pointsReward)} points.` : 'Nicely done.', href: href(c.slug) },
          email: () => ({
            subject: `Goal reached: ${c.title}`,
            heading: 'Goal reached.',
            paragraphs: [`You hit the goal for ${c.title}.${c.pointsReward ? ` ${pts(c.pointsReward)} points are in your balance.` : ''}`],
            cta: { label: 'See the leaderboard', href: href(c.slug) },
          }),
        })
        tally(o.report, 'fitness.challenge_goal', res)
      }
      if (addDays(c.endDate, 1) === today) {
        const total = c.participants.length
        const done = c.participants.filter((x) => x.completedAt).length
        const res = await notify({
          type: 'fitness.challenge_results',
          userId: p.userId,
          scope: c.id,
          ctx: o.ctx,
          dryRun: o.dryRun,
          inApp: { title: `Results: ${c.title}`, body: p.completedAt ? 'You reached the goal.' : `${done} of ${total} members reached the goal.`, href: href(c.slug) },
          email: () => ({
            subject: `Results: ${c.title}`,
            heading: `${c.title} is over.`,
            paragraphs: [p.completedAt ? 'You reached the goal — well done.' : 'The challenge has finished. Thanks for taking part.', `${done} of ${total} members reached the goal.`],
            cta: { label: 'See the final leaderboard', href: href(c.slug) },
          }),
        })
        tally(o.report, 'fitness.challenge_results', res)
      }
    }
  }
}

// ─── Daily: first-week nudges ───────────────────────────────────────────────

const NUDGES: Array<{ type: string; from: number; to: number; subject: string; heading: string; lead: string }> = [
  { type: 'membership.onboarding_day1', from: 1, to: 3, subject: 'Your first day in the Clubhouse', heading: 'A good first day starts here.', lead: 'Here is what is still waiting on your Start here checklist.' },
  { type: 'membership.onboarding_day3', from: 3, to: 7, subject: 'Two minutes that make the Clubhouse yours', heading: 'Make the Clubhouse yours.', lead: 'A couple of quick steps make everything else easier to find.' },
  { type: 'membership.onboarding_day7', from: 7, to: 10, subject: 'One week in — here is what you have not opened yet', heading: 'One week in.', lead: 'These are the parts of the Clubhouse you have not opened yet.' },
]

export async function sweepOnboarding(o: SweepOpts) {
  const since = await notifySinceFloor(o.now)
  const rows = await prisma.vipProfile.findMany({
    where: { welcomeEmailAt: { gte: since }, user: { membership: { status: 'ACTIVE', tier: { not: 'NONE' } } } },
    select: { userId: true, welcomeEmailAt: true },
  })
  for (const r of rows) {
    const days = (o.now.getTime() - r.welcomeEmailAt!.getTime()) / DAY
    const n = NUDGES.find((x) => days >= x.from && days < x.to)
    if (!n) continue
    const ob = await prisma.vipOnboarding.findUnique({ where: { userId: r.userId }, select: { completedAt: true } })
    const todo = (await onboardingSteps(r.userId)).filter((s) => !s.done)
    if (!todo.length || ob?.completedAt) continue
    const res = await notify({
      type: n.type,
      userId: r.userId,
      scope: 'once',
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: n.heading, body: `${todo.length} step${todo.length > 1 ? 's' : ''} left on Start here.`, href: todo[0].href },
      email: () => ({
        subject: n.subject,
        heading: n.heading,
        paragraphs: [n.lead],
        items: todo.map((s) => ({ title: s.title, href: s.href })),
        itemsTitle: 'Still to do',
        cta: { label: 'Open the Clubhouse', href: '/dashboard' },
      }),
    })
    tally(o.report, n.type, res)
  }
}

async function notifySinceFloor(now: Date) {
  return sweepFloor(now, 365 * DAY * 100)
}

// ─── Daily: team alert for failed sends ─────────────────────────────────────

export async function sweepFailedEmails(o: SweepOpts) {
  const failed = await prisma.vipNotificationDelivery.findMany({
    where: { status: 'FAILED', channel: 'EMAIL', createdAt: { gte: new Date(o.now.getTime() - DAY) } },
    select: { type: true, detail: true },
  })
  if (!failed.length) return
  const byType = new Map<string, number>()
  for (const f of failed) byType.set(f.type, (byType.get(f.type) ?? 0) + 1)
  for (const adminId of await adminIds()) {
    const res = await notify({
      type: 'admin.failed_emails',
      userId: adminId,
      scope: ymd(o.now),
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: `${failed.length} Clubhouse email${failed.length > 1 ? 's' : ''} failed`, body: 'See the delivery log on the notifications admin page.', href: globalUrl('/admin/vip/notifications') },
      email: () => ({
        subject: `${failed.length} Clubhouse email${failed.length > 1 ? 's' : ''} failed`,
        heading: 'Some emails did not go out.',
        paragraphs: ['In the last 24 hours these Clubhouse emails were refused by the mail provider. The delivery log shows the reason for each.'],
        rows: [...byType.entries()].map(([t, n]) => [t, String(n)] as [string, string]),
        cta: { label: 'Open the delivery log', href: globalUrl('/admin/vip/notifications') },
      }),
    })
    tally(o.report, 'admin.failed_emails', res)
  }
}

// ─── Weekly: digest (Mondays) + Library what's new (Thursdays) ──────────────

export async function sweepWeeklyDigest(o: SweepOpts) {
  const week = localDate(o.now, o.tz)
  const weekAgo = new Date(o.now.getTime() - 7 * DAY)
  const nextWeek = new Date(o.now.getTime() + 7 * DAY)
  const [events, newCourses, members] = await Promise.all([
    prisma.vipEvent.findMany({ where: { published: true, cancelledAt: null, startsAt: { gt: o.now, lte: nextWeek } }, orderBy: { startsAt: 'asc' }, take: 6 }),
    prisma.vipCourse.findMany({ where: { published: true, createdAt: { gte: weekAgo } }, select: { slug: true, title: true, minTier: true }, take: 5 }),
    prisma.membership.findMany({ where: { status: 'ACTIVE', tier: { not: 'NONE' } }, select: { userId: true, tier: true } }),
  ])
  for (const m of members) {
    const acct = await prisma.loyaltyAccount.findUnique({ where: { userId: m.userId }, select: { id: true, points: true } })
    const earned = acct ? await earnedBetween(acct.id, weekAgo, o.now) : 0
    const unread = await prisma.vipNotification.count({ where: { userId: m.userId, readAt: null } })
    const mine = events.filter((e) => tierAllows(m.tier, e.minTier))
    const courses = newCourses.filter((c) => tierAllows(m.tier, c.minTier))
    if (!mine.length && !earned && !unread && !courses.length) continue
    const items = [
      ...mine.map((e) => ({ title: e.title, detail: zonedLabel(e.startsAt, o.tz), href: `/events?event=${e.id}#event-${e.id}` })),
      ...courses.map((c) => ({ title: `New course: ${c.title}`, href: `/classroom/${c.slug}` })),
    ]
    const res = await notify({
      type: 'digest.weekly',
      userId: m.userId,
      scope: week,
      ctx: o.ctx,
      dryRun: o.dryRun,
      email: () => ({
        subject: 'Your week in the Clubhouse',
        heading: 'Your week in the Clubhouse.',
        paragraphs: ['A quick look at what is coming up and what you might have missed.'],
        rows: [
          ['Points this week', `+${pts(earned)}`],
          ['Balance', `${pts(acct?.points ?? 0)} points`],
          ['Unread notifications', String(unread)],
        ],
        items,
        itemsTitle: items.length ? 'This week' : undefined,
        cta: { label: 'Open the Clubhouse', href: '/dashboard' },
      }),
    })
    tally(o.report, 'digest.weekly', res)
  }
}

function zonedLabel(d: Date, tz: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d)
}

export async function sweepLibraryWhatsNew(o: SweepOpts) {
  const [resources, articles] = await Promise.all([
    prisma.vipResource.findMany({ where: { published: true }, select: { id: true, title: true, summary: true, minTier: true, category: true } }),
    prisma.vipArticle.findMany({ where: { published: true }, select: { id: true, slug: true, title: true, summary: true, minTier: true } }),
  ])
  const entries = researchLibraryIndex()
  const [newRes, newArt, newEntries] = [
    new Set(await unseen('resource', resources.map((r) => r.id))),
    new Set(await unseen('article', articles.map((a) => a.id))),
    new Set(await unseen('research-entry', entries.map((e) => e.slug))),
  ]
  if (!newRes.size && !newArt.size && !newEntries.size) return
  const week = localDate(o.now, o.tz)
  const members = await prisma.membership.findMany({ where: { status: 'ACTIVE', tier: { not: 'NONE' } }, select: { userId: true, tier: true } })
  for (const m of members) {
    const items = [
      ...resources.filter((r) => newRes.has(r.id) && tierAllows(m.tier, r.minTier)).map((r) => ({ title: r.title, detail: r.summary?.slice(0, 160), href: '/library' })),
      ...articles.filter((a) => newArt.has(a.id) && tierAllows(m.tier, a.minTier)).map((a) => ({ title: a.title, detail: a.summary?.slice(0, 160), href: `/fitness/lifestyle/${a.slug}` })),
      ...entries.filter((e) => newEntries.has(e.slug)).map((e) => ({ title: e.name, detail: e.summary, href: e.href })),
    ]
    if (!items.length) continue
    const research = entries.some((e) => newEntries.has(e.slug))
    const res = await notify({
      type: 'library.whats_new',
      userId: m.userId,
      scope: week,
      ctx: o.ctx,
      dryRun: o.dryRun,
      inApp: { title: 'New in the Library this week', body: `${items.length} new item${items.length > 1 ? 's' : ''} to read.`, href: research ? RESEARCH_LIBRARY_HREF : '/library' },
      email: () => ({
        subject: 'New in the Library this week',
        heading: 'New in the Library.',
        paragraphs: ['Here is what was added to the Clubhouse Library and research library this week.'],
        items: items.slice(0, 12),
        cta: { label: 'Open the Library', href: '/library' },
        ...(research ? { links: [{ label: 'Open the research library', href: RESEARCH_LIBRARY_HREF }], disclaimer: DISCLAIMER_FULL } : {}),
      }),
    })
    tally(o.report, 'library.whats_new', res)
  }
  if (!o.dryRun) {
    await markSeen('resource', [...newRes])
    await markSeen('article', [...newArt])
    await markSeen('research-entry', [...newEntries])
  }
}

// ─── The cron entry point ───────────────────────────────────────────────────

export type LifecycleRun = {
  ok: true
  dryRun: boolean
  at: string
  ran: string[]
  counts: Record<string, number>
}

/**
 * Everything, in order. Daily / weekly / monthly parts run on every call
 * after the daily hour and are idempotent per day / week / month, so a missed
 * or repeated cron run is harmless.
 */
export async function runVipLifecycle(opts: { now?: Date; dryRun?: boolean; only?: string[] } = {}): Promise<LifecycleRun> {
  const o = await sweepOpts({ now: opts.now, dryRun: opts.dryRun })
  const hourRow = await prisma.siteSetting.findUnique({ where: { key: 'vip.digestHourUtc' } })
  const hour = Math.min(23, Number.parseInt(hourRow?.value ?? '13', 10) || 13)
  const daily = o.now.getUTCHours() >= hour
  const local = zonedParts(o.now, o.tz)
  const parts: Array<[string, boolean, (x: SweepOpts) => Promise<unknown>]> = [
    ['members', true, sweepMemberStates],
    ['scheduled-posts', true, (x) => publishScheduledPosts(x.now)],
    ['rsvps', true, (x) => sweepRsvps(x)],
    ['events', true, (x) => sweepEvents(x)],
    ['rewards', true, (x) => sweepRewards(x)],
    ['academy', true, sweepAcademy],
    ['fitness', true, sweepFitness],
    ['membership-daily', daily, sweepMembershipDaily],
    ['points-daily', daily, sweepPointsDaily],
    ['onboarding', daily, sweepOnboarding],
    ['failed-emails', daily, sweepFailedEmails],
    ['weekly-digest', daily && local.weekday === 1, sweepWeeklyDigest],
    ['library-whats-new', daily && local.weekday === 4, sweepLibraryWhatsNew],
    ['monthly', daily && o.now.getUTCDate() === 1, sweepMonthly],
  ]
  const ran: string[] = []
  for (const [name, due, fn] of parts) {
    if (opts.only ? !opts.only.includes(name) : !due) continue
    try {
      await fn(o)
      ran.push(name)
    } catch (err) {
      console.error(`[vip/lifecycle] ${name} failed:`, err)
      ran.push(`${name}:failed`)
    }
  }
  return { ok: true, dryRun: o.dryRun, at: o.now.toISOString(), ran, counts: o.report }
}
