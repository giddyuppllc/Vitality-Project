import type { EmailKind } from './email-prefs'

/**
 * THE registry of automated clubhouse notifications (system notifications —
 * the social ones: comments, replies, mentions, follows and messages live in
 * lib/vip/notify.ts and the daily digest).
 *
 * Every row is one notification type. It drives:
 *   • the admin review page /admin/vip/notifications (one email switch and
 *     one in-app switch per type, stored in site_settings as
 *     `vip.notify.<key>.email` / `vip.notify.<key>.inapp`);
 *   • the member's email groups (`pref`), the one-click opt-out link and the
 *     List-Unsubscribe header on every non-transactional email;
 *   • docs/NOTIFICATIONS_VIP.md (test/vip/notifications.test.ts checks every
 *     key appears there).
 *
 * `defaultEmail` is false for every NEW email so the owner reviews it before
 * it goes out; the emails that already existed keep sending (default true).
 */

export type NotifyArea = 'Membership' | 'Events' | 'Points & rewards' | 'Referrals' | 'Academy' | 'Fitness' | 'Library' | 'Weekly' | 'Account & security' | 'Team alerts' | 'Community'

/** member = active membership (or admin); account = anyone with a membership record; admin = staff. */
export type NotifyAudience = 'member' | 'account' | 'admin'

export interface NotificationType {
  key: string
  area: NotifyArea
  label: string
  trigger: string
  recipient: string
  /** Channels the type can use at all. */
  email: boolean
  inApp: boolean
  defaultEmail: boolean
  defaultInApp: boolean
  /** Transactional emails ignore the member's email groups (they answer something the member did, or concern their account). */
  transactional: boolean
  /** The member's email group (null for transactional). */
  pref: Exclude<EmailKind, 'all'> | null
  audience: NotifyAudience
  /** Example subject line (the real one fills in names and dates). */
  subject: string
  status: 'existing' | 'new'
  /** Where it is produced. */
  source: string
}

type Row = Omit<NotificationType, 'email' | 'inApp' | 'defaultEmail' | 'defaultInApp' | 'status'> & {
  channels: 'both' | 'email' | 'inapp'
  existing?: boolean
  /** Override the default for this type's email (existing emails default on). */
  emailOn?: boolean
  inAppOn?: boolean
}

const T = (r: Row): NotificationType => {
  const { channels, existing, emailOn, inAppOn, ...rest } = r
  const email = channels !== 'inapp'
  const inApp = channels !== 'email'
  return {
    ...rest,
    email,
    inApp,
    defaultEmail: email && (emailOn ?? !!existing),
    defaultInApp: inApp && (inAppOn ?? true),
    status: existing ? 'existing' : 'new',
  }
}

const CRON = 'cron vip-lifecycle'

export const NOTIFICATION_TYPES: NotificationType[] = [
  // ─── Membership ──────────────────────────────────────────────────────────
  T({ key: 'membership.welcome', area: 'Membership', label: 'Welcome to the Clubhouse', trigger: 'First membership activation (mark-paid) or first Clubhouse visit', recipient: 'Member', channels: 'both', existing: true, transactional: true, pref: null, audience: 'member', subject: 'Welcome to the Clubhouse, {first name}', source: 'lib/vip/mailer.ts sendClubhouseWelcome' }),
  T({ key: 'membership.onboarding_day1', area: 'Membership', label: 'First-week nudge — day 1', trigger: '1 day after joining while the Start here checklist is unfinished', recipient: 'Member', channels: 'both', transactional: false, pref: 'tips', audience: 'member', subject: 'Your first day in the Clubhouse', source: CRON }),
  T({ key: 'membership.onboarding_day3', area: 'Membership', label: 'First-week nudge — day 3', trigger: '3 days after joining while the checklist is unfinished', recipient: 'Member', channels: 'both', transactional: false, pref: 'tips', audience: 'member', subject: 'Two minutes that make the Clubhouse yours', source: CRON }),
  T({ key: 'membership.onboarding_day7', area: 'Membership', label: 'First-week nudge — day 7', trigger: '7 days after joining while the checklist is unfinished', recipient: 'Member', channels: 'both', transactional: false, pref: 'tips', audience: 'member', subject: 'One week in — here is what you have not opened yet', source: CRON }),
  T({ key: 'membership.tier_upgraded', area: 'Membership', label: 'Membership level raised', trigger: 'Active membership moves to a higher level', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'You are now {level}', source: CRON }),
  T({ key: 'membership.tier_downgraded', area: 'Membership', label: 'Membership level lowered', trigger: 'Active membership moves to a lower level', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Your membership is now {level}', source: CRON }),
  T({ key: 'membership.renewal_upcoming', area: 'Membership', label: 'Renewal coming up', trigger: 'Renewal date within 3 days (vitalityproject.global already emails the invoice — in-app only by default)', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Your membership renews on {date}', source: CRON }),
  T({ key: 'membership.payment_overdue', area: 'Membership', label: 'Renewal payment overdue', trigger: 'Renewal date passed and still unpaid (vitalityproject.global already emails the overdue notice — in-app only by default)', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'account', subject: 'Your renewal payment is overdue', source: CRON }),
  T({ key: 'membership.lapsed', area: 'Membership', label: 'Membership paused (unpaid)', trigger: 'Status moves from active to past due or paused', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'account', subject: 'Your Clubhouse access is paused', source: CRON }),
  T({ key: 'membership.cancelled', area: 'Membership', label: 'Membership cancelled', trigger: 'Status moves to cancelled', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'account', subject: 'Your membership has been cancelled', source: CRON }),
  T({ key: 'membership.reactivated', area: 'Membership', label: 'Welcome back', trigger: 'Status returns to active after past due, paused or cancelled', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Welcome back to the Clubhouse', source: CRON }),
  T({ key: 'membership.monthly_credit', area: 'Membership', label: 'Monthly store credit landed', trigger: 'Monthly reward credit deposited on the 1st', recipient: 'Member', channels: 'both', existing: true, transactional: false, pref: 'rewards', audience: 'member', subject: 'Your {amount} Clubhouse credit just landed', source: 'lib/vip/rewards.ts runMemberRewards' }),
  T({ key: 'membership.monthly_perk', area: 'Membership', label: 'Monthly member perk ready', trigger: 'A paid billing cycle starts and the level includes a monthly perk item', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'Your monthly member perk is ready', source: CRON }),
  T({ key: 'membership.credit_expiring', area: 'Membership', label: 'Store credit expiring', trigger: 'Monthly reward credit expires within 14 days', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: '{amount} of credit expires on {date}', source: CRON }),
  T({ key: 'membership.perk_expiring', area: 'Membership', label: 'Monthly perk unused', trigger: 'The cycle ends within 5 days and the monthly perk is unused', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'Your monthly perk resets on {date}', source: CRON }),

  // ─── Events ──────────────────────────────────────────────────────────────
  T({ key: 'event.announced', area: 'Events', label: 'New live session announced', trigger: 'A session is published (members whose level can attend)', recipient: 'Eligible members', channels: 'both', transactional: false, pref: 'events', audience: 'member', subject: 'New session: {title}', source: CRON }),
  T({ key: 'event.rsvp_confirmed', area: 'Events', label: 'RSVP confirmed (+ calendar file)', trigger: 'Member RSVPs and gets a seat', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'You are going: {title}', source: 'RSVP API + ' + CRON }),
  T({ key: 'event.waitlisted', area: 'Events', label: 'Added to the waitlist', trigger: 'Member RSVPs to a full session', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'You are on the waitlist: {title}', source: 'RSVP API + ' + CRON }),
  T({ key: 'event.waitlist_promoted', area: 'Events', label: 'Waitlist — you got a seat', trigger: 'A seat frees up and the member is moved off the waitlist', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'A seat opened up: {title}', source: 'RSVP API + ' + CRON }),
  T({ key: 'event.reminder_24h', area: 'Events', label: 'Reminder — a day before', trigger: '24 hours before a session the member RSVP’d to', recipient: 'Member (going)', channels: 'both', existing: true, transactional: false, pref: 'events', audience: 'member', subject: 'Tomorrow: {title}', source: 'lib/vip/mailer.ts runEventReminders' }),
  T({ key: 'event.reminder_1h', area: 'Events', label: 'Reminder — an hour before', trigger: '1 hour before a session the member RSVP’d to', recipient: 'Member (going)', channels: 'both', existing: true, transactional: false, pref: 'events', audience: 'member', subject: 'Starting in an hour: {title}', source: 'lib/vip/mailer.ts runEventReminders' }),
  T({ key: 'event.starting_now', area: 'Events', label: 'Starting now (with Join button)', trigger: 'The session start time (within 15 minutes)', recipient: 'Member (going)', channels: 'both', transactional: false, pref: 'events', audience: 'member', subject: 'Live now: {title}', source: CRON }),
  T({ key: 'event.updated', area: 'Events', label: 'Session time or link changed', trigger: 'Admin changes the start time or the join link of an upcoming session', recipient: 'Members going or waitlisted', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Updated: {title}', source: 'admin events API' }),
  T({ key: 'event.cancelled', area: 'Events', label: 'Session cancelled', trigger: 'Admin cancels an upcoming session', recipient: 'Members going or waitlisted', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Cancelled: {title}', source: 'admin events API + ' + CRON }),
  T({ key: 'event.replay_available', area: 'Events', label: 'Replay available', trigger: 'Admin adds a replay link to a past session', recipient: 'Members who RSVP’d', channels: 'both', transactional: false, pref: 'events', audience: 'member', subject: 'The replay is up: {title}', source: CRON }),
  T({ key: 'event.follow_up', area: 'Events', label: 'Thanks for coming', trigger: 'A few hours after a session ends', recipient: 'Members who were going', channels: 'both', transactional: false, pref: 'events', audience: 'member', subject: 'Thanks for joining {title}', source: CRON }),

  // ─── Points & rewards ────────────────────────────────────────────────────
  T({ key: 'points.earned_daily', area: 'Points & rewards', label: 'Points earned today (batched)', trigger: 'Once a day when the member earned points (one line, never one per award)', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'You earned {points} points today', source: CRON }),
  T({ key: 'points.expiring', area: 'Points & rewards', label: 'Points expiring', trigger: '30 days and 7 days before an inactive balance expires', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: '{points} points expire on {date}', source: CRON }),
  T({ key: 'points.milestone', area: 'Points & rewards', label: 'Points milestone', trigger: 'Lifetime points pass 1,000 / 5,000 / 10,000 / 25,000 / 50,000 / 100,000', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'You passed {n} points', source: CRON }),
  T({ key: 'points.leaderboard', area: 'Points & rewards', label: 'Monthly leaderboard finish', trigger: 'On the 1st, members who finished in last month’s top 10', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'You finished #{rank} for {month}', source: CRON }),
  T({ key: 'points.statement', area: 'Points & rewards', label: 'Monthly points statement', trigger: 'On the 1st, for members with points activity last month', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'Your {month} points statement', source: CRON }),
  T({ key: 'reward.redeemed', area: 'Points & rewards', label: 'Reward redeemed', trigger: 'Member redeems a catalog reward', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Redeemed: {reward}', source: 'redeem API + ' + CRON }),
  T({ key: 'reward.approved', area: 'Points & rewards', label: 'Reward request approved', trigger: 'Admin approves a reward request', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Approved: {reward}', source: CRON }),
  T({ key: 'reward.fulfilled', area: 'Points & rewards', label: 'Reward fulfilled', trigger: 'Admin marks a reward fulfilled (with tracking when shipped)', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'On its way: {reward}', source: CRON }),
  T({ key: 'reward.cancelled', area: 'Points & rewards', label: 'Reward cancelled, points returned', trigger: 'A reward request is cancelled (by the team or the member)', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Cancelled: {reward} — points returned', source: CRON }),
  T({ key: 'badge.earned', area: 'Points & rewards', label: 'Badge earned', trigger: 'Any badge is awarded (rewards, fitness or community)', recipient: 'Member', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'New badge: {badge}', source: CRON }),
  T({ key: 'partner.announced', area: 'Points & rewards', label: 'New participating partner', trigger: 'Admin announces a partner from /admin/vip/partners (members on the chosen levels; email only when the admin ticks it)', recipient: 'Members on the chosen levels', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'New partner: {partner}', source: 'POST /api/admin/vip/partners/network (lib/vip/partner-network.ts)' }),

  // ─── Referrals ───────────────────────────────────────────────────────────
  T({ key: 'referral.signed_up', area: 'Referrals', label: 'Someone used your invite link', trigger: 'A person signs up for a membership with the member’s link', recipient: 'Referrer', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'Someone joined with your invite link', source: CRON }),
  T({ key: 'referral.joined', area: 'Referrals', label: 'Your referral joined', trigger: 'The referred person’s first membership payment is confirmed', recipient: 'Referrer', channels: 'both', transactional: false, pref: 'rewards', audience: 'member', subject: 'Your referral is now a member', source: CRON }),
  T({ key: 'referral.reward_earned', area: 'Referrals', label: 'Referral points earned', trigger: 'The referral award is paid', recipient: 'Referrer', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'You earned {points} referral points', source: CRON }),
  T({ key: 'referral.invite', area: 'Referrals', label: 'Member emails a friend their invite link', trigger: 'A member enters a friend’s address on Rewards → Invite a friend (one invite per address per 30 days; never to existing accounts or addresses that opted out)', recipient: 'The friend (not a member)', channels: 'email', transactional: true, pref: null, audience: 'member', subject: '{member} invited you to The Vitality Project Clubhouse', source: 'POST /api/vip/invites (lib/vip/invites.ts)' }),

  // ─── Academy ─────────────────────────────────────────────────────────────
  T({ key: 'academy.enrolled', area: 'Academy', label: 'Course started', trigger: 'First lesson completed in a course', recipient: 'Member', channels: 'both', transactional: false, pref: 'learning', audience: 'member', subject: 'You started {course}', source: CRON }),
  T({ key: 'academy.course_unlocked', area: 'Academy', label: 'Course unlocked', trigger: 'A course is unlocked with points, a reward or by the team (Zelle purchases use the existing email)', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: '{course} is open', source: CRON }),
  T({ key: 'academy.new_course', area: 'Academy', label: 'New course available', trigger: 'A course is published (members whose level can open it)', recipient: 'Eligible members', channels: 'both', transactional: false, pref: 'learning', audience: 'member', subject: 'New in the Academy: {course}', source: CRON }),
  T({ key: 'academy.new_lesson', area: 'Academy', label: 'New lesson in your course', trigger: 'A lesson is published in a course the member has started', recipient: 'Members with progress in the course', channels: 'both', transactional: false, pref: 'learning', audience: 'member', subject: 'New lesson in {course}', source: CRON }),
  T({ key: 'academy.course_completed', area: 'Academy', label: 'Course completed + certificate', trigger: 'Member finishes every lesson and receives the certificate', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Certificate earned: {course}', source: CRON }),
  T({ key: 'academy.training_invoice', area: 'Academy', label: 'Training invoice (Zelle)', trigger: 'Member reserves a paid training', recipient: 'Member', channels: 'email', existing: true, transactional: true, pref: null, audience: 'member', subject: 'Zelle {amount} to open {course}', source: 'lib/vip/training-invoice.ts' }),
  T({ key: 'academy.training_unlocked', area: 'Academy', label: 'Training paid and open', trigger: 'Admin marks the training invoice paid', recipient: 'Member', channels: 'both', existing: true, transactional: true, pref: null, audience: 'member', subject: '{course} is open', source: 'lib/vip/training-invoice.ts' }),

  // ─── Fitness ─────────────────────────────────────────────────────────────
  T({ key: 'fitness.challenge_announced', area: 'Fitness', label: 'New challenge', trigger: 'A challenge is published (members whose level can join)', recipient: 'Eligible members', channels: 'both', transactional: false, pref: 'fitness', audience: 'member', subject: 'New challenge: {title}', source: CRON }),
  T({ key: 'fitness.challenge_started', area: 'Fitness', label: 'Challenge started', trigger: 'The start date of a challenge the member joined', recipient: 'Participants', channels: 'both', transactional: false, pref: 'fitness', audience: 'member', subject: '{title} starts today', source: CRON }),
  T({ key: 'fitness.challenge_ending', area: 'Fitness', label: 'Challenge ending soon', trigger: '2 days before the end, to participants who have not reached the goal', recipient: 'Participants', channels: 'both', transactional: false, pref: 'fitness', audience: 'member', subject: '2 days left: {title}', source: CRON }),
  T({ key: 'fitness.challenge_goal', area: 'Fitness', label: 'Challenge goal reached', trigger: 'Member reaches a challenge goal', recipient: 'Member', channels: 'both', transactional: false, pref: 'fitness', audience: 'member', subject: 'Goal reached: {title}', source: CRON }),
  T({ key: 'fitness.challenge_results', area: 'Fitness', label: 'Challenge results', trigger: 'The day after a challenge ends', recipient: 'Participants', channels: 'both', transactional: false, pref: 'fitness', audience: 'member', subject: 'Results: {title}', source: CRON }),

  // ─── Library + weekly ────────────────────────────────────────────────────
  T({ key: 'library.whats_new', area: 'Library', label: 'What’s new in the Library (weekly)', trigger: 'Thursdays, when new guides, articles, recordings or research-library entries were added that week', recipient: 'Members', channels: 'both', transactional: false, pref: 'learning', audience: 'member', subject: 'New in the Library this week', source: CRON }),
  T({ key: 'digest.weekly', area: 'Weekly', label: 'Weekly Clubhouse digest', trigger: 'Mondays: upcoming sessions, points this week, unread notifications, new courses', recipient: 'Members', channels: 'email', transactional: false, pref: 'weekly', audience: 'member', subject: 'Your week in the Clubhouse', source: CRON }),
  T({ key: 'digest.daily', area: 'Weekly', label: 'Daily reply & mention digest', trigger: 'Daily from the digest hour when there are unread replies, mentions, follows or messages', recipient: 'Members', channels: 'email', existing: true, transactional: false, pref: 'digest', audience: 'member', subject: '{n} new replies and mentions in the Clubhouse', source: 'lib/vip/mailer.ts runDigest' }),

  // ─── Account & security ──────────────────────────────────────────────────
  T({ key: 'security.new_device', area: 'Account & security', label: 'New device sign-in', trigger: 'A sign-in on vitalityproject.vip from a browser/device not seen before', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'account', subject: 'New sign-in to your Clubhouse account', source: 'sign-in API' }),
  T({ key: 'security.password_changed', area: 'Account & security', label: 'Password changed', trigger: 'The account password changed (any path)', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'account', subject: 'Your Vitality password was changed', source: CRON }),
  T({ key: 'security.email_changed', area: 'Account & security', label: 'Sign-in email changed', trigger: 'The account email changed (sent to the OLD address)', recipient: 'Member (previous address)', channels: 'both', transactional: true, pref: null, audience: 'account', subject: 'Your Vitality sign-in email was changed', source: CRON }),

  // ─── Community (spaces) ──────────────────────────────────────────────────
  T({ key: 'space.join_request', area: 'Community', label: 'Request to join a private space', trigger: 'A member asks to join a private space', recipient: 'The space’s moderators and the team', channels: 'inapp', transactional: true, pref: null, audience: 'member', subject: '{member} asked to join {space}', source: 'POST /api/vip/spaces/:slug (lib/vip/spaces.ts)' }),
  T({ key: 'space.request_approved', area: 'Community', label: 'Request to join approved', trigger: 'A moderator approves the member’s request to join a private space', recipient: 'Member', channels: 'inapp', transactional: true, pref: null, audience: 'member', subject: 'You’re in: {space}', source: 'POST /api/vip/spaces/:slug (lib/vip/spaces.ts)' }),
  // ─── Team line + session questions (021) ────────────────────────────────
  T({ key: 'teamline.reply', area: 'Membership', label: 'The team replied on the Team line', trigger: 'An admin answers the member’s Team line conversation', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'The Vitality team replied: {subject}', source: 'lib/vip/team-line.ts teamReply' }),
  T({ key: 'event.question_answered', area: 'Events', label: 'Your session question was answered', trigger: 'The team marks a question the member sent ahead of a session as answered', recipient: 'Member', channels: 'inapp', transactional: true, pref: null, audience: 'member', subject: '—', source: 'POST /api/admin/vip/events/:id/questions (lib/vip/event-questions.ts)' }),

  // ─── Coaching calls + custom training programs ───────────────────────────
  T({ key: 'coaching.booked', area: 'Fitness', label: 'Coaching call booked or moved (+ calendar file)', trigger: 'A member books or reschedules a coaching call, or the team books one for them', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Coaching call booked: {when}', source: 'lib/vip/coaching/notices.ts' }),
  T({ key: 'coaching.confirmed', area: 'Fitness', label: 'Coaching call confirmed', trigger: 'The team confirms a call that was waiting for confirmation', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Coaching call confirmed: {when}', source: 'lib/vip/coaching/notices.ts' }),
  T({ key: 'coaching.cancelled', area: 'Fitness', label: 'Coaching call cancelled', trigger: 'The member or the team cancels a coaching call', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Coaching call cancelled: {when}', source: 'lib/vip/coaching/notices.ts' }),
  T({ key: 'coaching.notes', area: 'Fitness', label: 'Notes from your coaching call', trigger: 'The coach adds or changes the notes the member sees for a call', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Notes from your coaching call', source: 'lib/vip/coaching/notices.ts' }),
  T({ key: 'training.plan_ready', area: 'Fitness', label: 'Custom training program ready', trigger: 'The team delivers a program built for the member', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Your training program is ready: {program}', source: 'lib/vip/coaching/programs.ts' }),

  // ─── Team alerts (admins) ────────────────────────────────────────────────
  T({ key: 'admin.new_member', area: 'Team alerts', label: 'New member joined', trigger: 'A membership activates for the first time', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: 'New member: {name} ({level})', source: CRON }),
  T({ key: 'admin.event_capacity', area: 'Team alerts', label: 'Session near capacity / full', trigger: 'A session reaches 80% of its seats, and again when full', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: '{title} is {pct}% full', source: CRON }),
  T({ key: 'admin.redemption_requested', area: 'Team alerts', label: 'Reward request to handle', trigger: 'A member redeems a reward that needs the team (product, merch, experience)', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: 'Reward request: {reward}', source: CRON }),
  T({ key: 'admin.failed_emails', area: 'Team alerts', label: 'Failed email sends', trigger: 'Daily, when any clubhouse email failed in the last 24 hours', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: '{n} Clubhouse emails failed', source: CRON }),
  T({ key: 'admin.teamline_message', area: 'Team alerts', label: 'Member wrote on the Team line', trigger: 'A member starts a Team line conversation or replies in one', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: 'New on the Team line: {subject}', source: 'lib/vip/team-line.ts' }),
  // ─── Nutrition (Vital Elite by default) ────────────────────────────────
  T({ key: 'nutrition.plan_ready', area: 'Fitness', label: 'Nutrition plan ready', trigger: 'The coach marks the member’s nutrition intake delivered', recipient: 'Member', channels: 'both', transactional: true, pref: null, audience: 'member', subject: 'Your nutrition plan is ready', source: 'lib/vip/nutrition/intake.ts updateIntake' }),
  T({ key: 'admin.nutrition_intake', area: 'Team alerts', label: 'New nutrition intake', trigger: 'A member sends the nutrition intake form', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: 'New nutrition intake: {member}', source: 'lib/vip/nutrition/intake.ts submitIntake' }),
  T({ key: 'admin.coaching_booking', area: 'Team alerts', label: 'Coaching call booked, moved or cancelled', trigger: 'A member books, reschedules or cancels a coaching call', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: 'New coaching call: {when}', source: 'lib/vip/coaching/notices.ts' }),
  T({ key: 'admin.training_intake', area: 'Team alerts', label: 'Training intake to build from', trigger: 'A member sends or updates a training intake for a custom program', recipient: 'Admins', channels: 'both', transactional: false, pref: 'staff', audience: 'admin', subject: 'New training intake: {member}', source: 'lib/vip/coaching/notices.ts' }),
]

export const NOTIFICATION_KEYS = NOTIFICATION_TYPES.map((t) => t.key)
export type NotificationKey = string

const BY_KEY = new Map(NOTIFICATION_TYPES.map((t) => [t.key, t]))
export function notificationType(key: string): NotificationType {
  const t = BY_KEY.get(key)
  if (!t) throw new Error(`Unknown clubhouse notification type: ${key}`)
  return t
}

export const toggleKey = (key: string, channel: 'email' | 'inapp') => `vip.notify.${key}.${channel}`
