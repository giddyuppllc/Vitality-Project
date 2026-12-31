# vitalityproject.vip — notifications (email + in-app)

Every automated notification the Clubhouse sends, outside the social ones
(comments, replies, mentions, follows, messages and moderation, which live in
`src/lib/vip/notify.ts` and the daily digest and are owned by the social build).

**64 types · 57 new · 7 existing** (the 7 existing emails keep sending and gained an
in-app line and an admin switch). One registry drives everything:
`src/lib/vip/notification-types.ts`. `test/vip/notifications.test.ts` fails if a
type is missing from the table below.

## How it works

| Piece | Where |
|---|---|
| Registry (key, trigger, recipient, channels, defaults, transactional/marketing, email group) | `src/lib/vip/notification-types.ts` |
| Delivery — `notify()` | `src/lib/vip/notification-center.ts` |
| Email renderer (clubhouse layout, footer preference links) | `src/lib/vip/notification-emails.ts` |
| Event notifications + inline RSVP / admin-edit triggers | `src/lib/vip/notification-events.ts` |
| Every other sweep + the cron entry point | `src/lib/vip/notification-sweeps.ts` |
| Inline hooks (RSVP, redeem, admin redemptions, sign-in, SSO, admin events) | `src/lib/vip/notification-hooks.ts` |
| Cron | `GET /api/cron/vip-lifecycle` (every 15 min; `dryRun=1`, `only=events,rsvps,…`) |
| Admin review page (switch per type and channel, 7-day counts, delivery log) | **`/admin/vip/notifications`** (on .global) |
| Member email groups | **`/settings`** on .vip (also on `/profile`), plus the signed link in every email (`/email?u&k&t`) |
| In-app list | `/notifications` on .vip (bell in the top bar with the unread count; mark one read by opening it, or **Mark all read**) |

**`notify()` in order:** admin switch for the type+channel → is the person someone
the type is for (active member / account holder / admin) → for a non-transactional
email: the member's email group and the store-wide marketing opt-out
(`CommunicationPreference.marketingEmail`) → **claim** the delivery
(`INSERT … ON CONFLICT DO NOTHING` on `vip_notification_deliveries.key =
"<channel>:<type>:<userId>:<scope>"`) → write the in-app row / send the email →
record `SENT` or `FAILED` (with the provider's error). A cron re-run, two
overlapping runs, or an inline trigger racing the cron never deliver twice.

**Held until DNS.** Like every clubhouse email, nothing is emailed until
vitalityproject.vip resolves (`lib/vip/live.ts`); a held email's claim is released
so a later sweep sends it.

**No backfill.** The first run stores `vip.notify.since` (site setting); sweeps
never look further back than that (and at most 3 days). "New content" sweeps
(sessions, courses, lessons, challenges, Library items, research-library entries)
record everything that already exists the first time they run and only announce
later additions (`unseen()` / `markSeen()` watermarks).

**Switches.** `site_settings` rows `vip.notify.<key>.email` / `.inapp` (`1`/`0`;
missing = default). **Every new email starts OFF** so the owner can read each one
on `/admin/vip/notifications` before it goes live; the page has "Turn every email
on/off". New in-app lines start ON. The 7 existing emails start ON (unchanged).

**Unsubscribe.** Every non-transactional email has (1) the footer links "Email
preferences" and "Turn off this kind of email" (signed `/email?u&k&t` page; a GET
changes nothing) and (2) RFC 8058 headers `List-Unsubscribe:
<https://vitalityproject.vip/api/vip/email-prefs?u&k&t>` and
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` — the existing
`POST /api/vip/email-prefs` now also accepts the provider's one-click form POST.
Transactional emails (things the member did, their account, their RSVP/reward
order) carry the preference footer but no opt-out header.

**Email groups** (`VipProfile`, all default on — migration 006):

| Group (`k`) | Column | Covers |
|---|---|---|
| `digest` | `emailDigest` (existing) | daily reply & mention digest |
| `events` | `emailEvents` (existing) | reminders, new sessions, live now, replay, follow-up |
| `rewards` | `emailRewards` (existing) | monthly credit, perks, expiring credit/points, points summaries, milestones, leaderboard, statement, badges, referrals |
| `learning` | `emailLearning` | Academy (course started, new course/lesson), Library what's new |
| `fitness` | `emailFitness` | challenge announced / started / ending / goal / results |
| `weekly` | `emailWeekly` | weekly Clubhouse digest |
| `tips` | `emailTips` | first-week nudges (day 1/3/7) |
| `staff` | `emailStaff` | team alerts (admins only) |

**Join links.** Admins set or change a session's join link (and the replay link)
in `/admin/vip/events` (the list now flags sessions with **no join link yet**).
On `/events`, members who RSVP'd see a green **Join now** button from 15 minutes
before the start until the end (it re-checks every 30 s, so an open page lights
up on time); before that it is the existing "Join link" with "Join now opens 15
minutes before the start"; with no link posted, RSVP'd members see "Join link not
posted yet". The button always goes through `/api/vip/events/:id/join` (level
check + attendance points). The call link is never put in an email or in the
`.ics` — emails use that same Join route. Changing the time or the join link
sends `event.updated` to everyone going or waitlisted.

## Every notification

Columns: key · trigger · recipient · channel (default) · email subject (example)
· transactional or marketing · member email group · admin toggle keys · status.

| Key | Trigger | Recipient | Channel (default) | Subject | Kind | Pref | Toggle keys | Status |
|---|---|---|---|---|---|---|---|---|
| **Membership** | | | | | | | | |
| `membership.welcome` | First membership activation (mark-paid) or first Clubhouse visit | Member | email (on) + in-app (on) | Welcome to the Clubhouse, {first name} | transactional | — | `vip.notify.membership.welcome.email`<br>`vip.notify.membership.welcome.inapp` | existing |
| `membership.onboarding_day1` | 1 day after joining while the Start here checklist is unfinished | Member | email (off) + in-app (on) | Your first day in the Clubhouse | marketing | tips | `vip.notify.membership.onboarding_day1.email`<br>`vip.notify.membership.onboarding_day1.inapp` | new |
| `membership.onboarding_day3` | 3 days after joining while the checklist is unfinished | Member | email (off) + in-app (on) | Two minutes that make the Clubhouse yours | marketing | tips | `vip.notify.membership.onboarding_day3.email`<br>`vip.notify.membership.onboarding_day3.inapp` | new |
| `membership.onboarding_day7` | 7 days after joining while the checklist is unfinished | Member | email (off) + in-app (on) | One week in — here is what you have not opened yet | marketing | tips | `vip.notify.membership.onboarding_day7.email`<br>`vip.notify.membership.onboarding_day7.inapp` | new |
| `membership.tier_upgraded` | Active membership moves to a higher level | Member | email (off) + in-app (on) | You are now {level} | transactional | — | `vip.notify.membership.tier_upgraded.email`<br>`vip.notify.membership.tier_upgraded.inapp` | new |
| `membership.tier_downgraded` | Active membership moves to a lower level | Member | email (off) + in-app (on) | Your membership is now {level} | transactional | — | `vip.notify.membership.tier_downgraded.email`<br>`vip.notify.membership.tier_downgraded.inapp` | new |
| `membership.renewal_upcoming` | Renewal date within 3 days (vitalityproject.global already emails the invoice — in-app only by default) | Member | email (off) + in-app (on) | Your membership renews on {date} | transactional | — | `vip.notify.membership.renewal_upcoming.email`<br>`vip.notify.membership.renewal_upcoming.inapp` | new |
| `membership.payment_overdue` | Renewal date passed and still unpaid (vitalityproject.global already emails the overdue notice — in-app only by default) | Member | email (off) + in-app (on) | Your renewal payment is overdue | transactional | — | `vip.notify.membership.payment_overdue.email`<br>`vip.notify.membership.payment_overdue.inapp` | new |
| `membership.lapsed` | Status moves from active to past due or paused | Member | email (off) + in-app (on) | Your Clubhouse access is paused | transactional | — | `vip.notify.membership.lapsed.email`<br>`vip.notify.membership.lapsed.inapp` | new |
| `membership.cancelled` | Status moves to cancelled | Member | email (off) + in-app (on) | Your membership has been cancelled | transactional | — | `vip.notify.membership.cancelled.email`<br>`vip.notify.membership.cancelled.inapp` | new |
| `membership.reactivated` | Status returns to active after past due, paused or cancelled | Member | email (off) + in-app (on) | Welcome back to the Clubhouse | transactional | — | `vip.notify.membership.reactivated.email`<br>`vip.notify.membership.reactivated.inapp` | new |
| `membership.monthly_credit` | Monthly reward credit deposited on the 1st | Member | email (on) + in-app (on) | Your {amount} Clubhouse credit just landed | marketing | rewards | `vip.notify.membership.monthly_credit.email`<br>`vip.notify.membership.monthly_credit.inapp` | existing |
| `membership.monthly_perk` | A paid billing cycle starts and the level includes a monthly perk item | Member | email (off) + in-app (on) | Your monthly member perk is ready | marketing | rewards | `vip.notify.membership.monthly_perk.email`<br>`vip.notify.membership.monthly_perk.inapp` | new |
| `membership.credit_expiring` | Monthly reward credit expires within 14 days | Member | email (off) + in-app (on) | {amount} of credit expires on {date} | marketing | rewards | `vip.notify.membership.credit_expiring.email`<br>`vip.notify.membership.credit_expiring.inapp` | new |
| `membership.perk_expiring` | The cycle ends within 5 days and the monthly perk is unused | Member | email (off) + in-app (on) | Your monthly perk resets on {date} | marketing | rewards | `vip.notify.membership.perk_expiring.email`<br>`vip.notify.membership.perk_expiring.inapp` | new |
| **Events** | | | | | | | | |
| `event.announced` | A session is published (members whose level can attend) | Eligible members | email (off) + in-app (on) | New session: {title} | marketing | events | `vip.notify.event.announced.email`<br>`vip.notify.event.announced.inapp` | new |
| `event.rsvp_confirmed` | Member RSVPs and gets a seat | Member | email (off) + in-app (on) | You are going: {title} | transactional | — | `vip.notify.event.rsvp_confirmed.email`<br>`vip.notify.event.rsvp_confirmed.inapp` | new |
| `event.waitlisted` | Member RSVPs to a full session | Member | email (off) + in-app (on) | You are on the waitlist: {title} | transactional | — | `vip.notify.event.waitlisted.email`<br>`vip.notify.event.waitlisted.inapp` | new |
| `event.waitlist_promoted` | A seat frees up and the member is moved off the waitlist | Member | email (off) + in-app (on) | A seat opened up: {title} | transactional | — | `vip.notify.event.waitlist_promoted.email`<br>`vip.notify.event.waitlist_promoted.inapp` | new |
| `event.reminder_24h` | 24 hours before a session the member RSVP’d to | Member (going) | email (on) + in-app (on) | Tomorrow: {title} | marketing | events | `vip.notify.event.reminder_24h.email`<br>`vip.notify.event.reminder_24h.inapp` | existing |
| `event.reminder_1h` | 1 hour before a session the member RSVP’d to | Member (going) | email (on) + in-app (on) | Starting in an hour: {title} | marketing | events | `vip.notify.event.reminder_1h.email`<br>`vip.notify.event.reminder_1h.inapp` | existing |
| `event.starting_now` | The session start time (within 15 minutes) | Member (going) | email (off) + in-app (on) | Live now: {title} | marketing | events | `vip.notify.event.starting_now.email`<br>`vip.notify.event.starting_now.inapp` | new |
| `event.updated` | Admin changes the start time or the join link of an upcoming session | Members going or waitlisted | email (off) + in-app (on) | Updated: {title} | transactional | — | `vip.notify.event.updated.email`<br>`vip.notify.event.updated.inapp` | new |
| `event.cancelled` | Admin cancels an upcoming session | Members going or waitlisted | email (off) + in-app (on) | Cancelled: {title} | transactional | — | `vip.notify.event.cancelled.email`<br>`vip.notify.event.cancelled.inapp` | new |
| `event.replay_available` | Admin adds a replay link to a past session | Members who RSVP’d | email (off) + in-app (on) | The replay is up: {title} | marketing | events | `vip.notify.event.replay_available.email`<br>`vip.notify.event.replay_available.inapp` | new |
| `event.follow_up` | A few hours after a session ends | Members who were going | email (off) + in-app (on) | Thanks for joining {title} | marketing | events | `vip.notify.event.follow_up.email`<br>`vip.notify.event.follow_up.inapp` | new |
| **Points & rewards** | | | | | | | | |
| `points.earned_daily` | Once a day when the member earned points (one line, never one per award) | Member | email (off) + in-app (on) | You earned {points} points today | marketing | rewards | `vip.notify.points.earned_daily.email`<br>`vip.notify.points.earned_daily.inapp` | new |
| `points.expiring` | 30 days and 7 days before an inactive balance expires | Member | email (off) + in-app (on) | {points} points expire on {date} | marketing | rewards | `vip.notify.points.expiring.email`<br>`vip.notify.points.expiring.inapp` | new |
| `points.milestone` | Lifetime points pass 1,000 / 5,000 / 10,000 / 25,000 / 50,000 / 100,000 | Member | email (off) + in-app (on) | You passed {n} points | marketing | rewards | `vip.notify.points.milestone.email`<br>`vip.notify.points.milestone.inapp` | new |
| `points.leaderboard` | On the 1st, members who finished in last month’s top 10 | Member | email (off) + in-app (on) | You finished #{rank} for {month} | marketing | rewards | `vip.notify.points.leaderboard.email`<br>`vip.notify.points.leaderboard.inapp` | new |
| `points.statement` | On the 1st, for members with points activity last month | Member | email (off) + in-app (on) | Your {month} points statement | marketing | rewards | `vip.notify.points.statement.email`<br>`vip.notify.points.statement.inapp` | new |
| `reward.redeemed` | Member redeems a catalog reward | Member | email (off) + in-app (on) | Redeemed: {reward} | transactional | — | `vip.notify.reward.redeemed.email`<br>`vip.notify.reward.redeemed.inapp` | new |
| `reward.approved` | Admin approves a reward request | Member | email (off) + in-app (on) | Approved: {reward} | transactional | — | `vip.notify.reward.approved.email`<br>`vip.notify.reward.approved.inapp` | new |
| `reward.fulfilled` | Admin marks a reward fulfilled (with tracking when shipped) | Member | email (off) + in-app (on) | On its way: {reward} | transactional | — | `vip.notify.reward.fulfilled.email`<br>`vip.notify.reward.fulfilled.inapp` | new |
| `reward.cancelled` | A reward request is cancelled (by the team or the member) | Member | email (off) + in-app (on) | Cancelled: {reward} — points returned | transactional | — | `vip.notify.reward.cancelled.email`<br>`vip.notify.reward.cancelled.inapp` | new |
| `badge.earned` | Any badge is awarded (rewards, fitness or community) | Member | email (off) + in-app (on) | New badge: {badge} | marketing | rewards | `vip.notify.badge.earned.email`<br>`vip.notify.badge.earned.inapp` | new |
| `partner.announced` | Admin announces a partner from /admin/vip/partners (members on the chosen levels; email only when the admin ticks it) | Members on the chosen levels | email (off) + in-app (on) | New partner: {partner} | marketing | rewards | `vip.notify.partner.announced.email`<br>`vip.notify.partner.announced.inapp` | new |
| **Referrals** | | | | | | | | |
| `referral.signed_up` | A person signs up for a membership with the member’s link | Referrer | email (off) + in-app (on) | Someone joined with your invite link | marketing | rewards | `vip.notify.referral.signed_up.email`<br>`vip.notify.referral.signed_up.inapp` | new |
| `referral.joined` | The referred person’s first membership payment is confirmed | Referrer | email (off) + in-app (on) | Your referral is now a member | marketing | rewards | `vip.notify.referral.joined.email`<br>`vip.notify.referral.joined.inapp` | new |
| `referral.reward_earned` | The referral award is paid | Referrer | email (off) + in-app (on) | You earned {points} referral points | transactional | — | `vip.notify.referral.reward_earned.email`<br>`vip.notify.referral.reward_earned.inapp` | new |
| `referral.invite` | A member enters a friend’s address on Rewards → Invite a friend (one per address per 30 days; never to an existing account or an address that opted out) | The friend (not a member) | email (off) | {member} invited you to The Vitality Project Clubhouse | transactional (sent at the member’s request; one-click “no more invites” link) | — | `vip.notify.referral.invite.email` | new |
| **Community** | | | | | | | | |
| `space.join_request` | A member asks to join a private space | The space’s moderators and the team | in-app (on) | — | transactional | — | `vip.notify.space.join_request.inapp` | new |
| `space.request_approved` | A moderator approves the member’s request to join a private space | Member | in-app (on) | — | transactional | — | `vip.notify.space.request_approved.inapp` | new |
| `teamline.reply` | An admin answers the member’s Team line conversation | Member | email (off) + in-app (on) | The Vitality team replied: {subject} | transactional | — | `vip.notify.teamline.reply.email`<br>`vip.notify.teamline.reply.inapp` | new |
| `event.question_answered` | The team marks a question the member sent ahead of a session as answered | Member | in-app (on) | — | transactional | — | `vip.notify.event.question_answered.inapp` | new |
| **Academy** | | | | | | | | |
| `academy.enrolled` | First lesson completed in a course | Member | email (off) + in-app (on) | You started {course} | marketing | learning | `vip.notify.academy.enrolled.email`<br>`vip.notify.academy.enrolled.inapp` | new |
| `academy.course_unlocked` | A course is unlocked with points, a reward or by the team (Zelle purchases use the existing email) | Member | email (off) + in-app (on) | {course} is open | transactional | — | `vip.notify.academy.course_unlocked.email`<br>`vip.notify.academy.course_unlocked.inapp` | new |
| `academy.new_course` | A course is published (members whose level can open it) | Eligible members | email (off) + in-app (on) | New in the Academy: {course} | marketing | learning | `vip.notify.academy.new_course.email`<br>`vip.notify.academy.new_course.inapp` | new |
| `academy.new_lesson` | A lesson is published in a course the member has started | Members with progress in the course | email (off) + in-app (on) | New lesson in {course} | marketing | learning | `vip.notify.academy.new_lesson.email`<br>`vip.notify.academy.new_lesson.inapp` | new |
| `academy.course_completed` | Member finishes every lesson and receives the certificate | Member | email (off) + in-app (on) | Certificate earned: {course} | transactional | — | `vip.notify.academy.course_completed.email`<br>`vip.notify.academy.course_completed.inapp` | new |
| `academy.training_invoice` | Member reserves a paid training | Member | email (on) | Zelle {amount} to open {course} | transactional | — | `vip.notify.academy.training_invoice.email` | existing |
| `academy.training_unlocked` | Admin marks the training invoice paid | Member | email (on) + in-app (on) | {course} is open | transactional | — | `vip.notify.academy.training_unlocked.email`<br>`vip.notify.academy.training_unlocked.inapp` | existing |
| **Fitness** | | | | | | | | |
| `fitness.challenge_announced` | A challenge is published (members whose level can join) | Eligible members | email (off) + in-app (on) | New challenge: {title} | marketing | fitness | `vip.notify.fitness.challenge_announced.email`<br>`vip.notify.fitness.challenge_announced.inapp` | new |
| `fitness.challenge_started` | The start date of a challenge the member joined | Participants | email (off) + in-app (on) | {title} starts today | marketing | fitness | `vip.notify.fitness.challenge_started.email`<br>`vip.notify.fitness.challenge_started.inapp` | new |
| `fitness.challenge_ending` | 2 days before the end, to participants who have not reached the goal | Participants | email (off) + in-app (on) | 2 days left: {title} | marketing | fitness | `vip.notify.fitness.challenge_ending.email`<br>`vip.notify.fitness.challenge_ending.inapp` | new |
| `fitness.challenge_goal` | Member reaches a challenge goal | Member | email (off) + in-app (on) | Goal reached: {title} | marketing | fitness | `vip.notify.fitness.challenge_goal.email`<br>`vip.notify.fitness.challenge_goal.inapp` | new |
| `fitness.challenge_results` | The day after a challenge ends | Participants | email (off) + in-app (on) | Results: {title} | marketing | fitness | `vip.notify.fitness.challenge_results.email`<br>`vip.notify.fitness.challenge_results.inapp` | new |
| **Library** | | | | | | | | |
| `library.whats_new` | Thursdays, when new guides, articles, recordings or research-library entries were added that week | Members | email (off) + in-app (on) | New in the Library this week | marketing | learning | `vip.notify.library.whats_new.email`<br>`vip.notify.library.whats_new.inapp` | new |
| **Weekly** | | | | | | | | |
| `digest.weekly` | Mondays: upcoming sessions, points this week, unread notifications, new courses | Members | email (off) | Your week in the Clubhouse | marketing | weekly | `vip.notify.digest.weekly.email` | new |
| `digest.daily` | Daily from the digest hour when there are unread replies, mentions, follows or messages | Members | email (on) | {n} new replies and mentions in the Clubhouse | marketing | digest | `vip.notify.digest.daily.email` | existing |
| **Account & security** | | | | | | | | |
| `security.new_device` | A sign-in on vitalityproject.vip from a browser/device not seen before | Member | email (off) + in-app (on) | New sign-in to your Clubhouse account | transactional | — | `vip.notify.security.new_device.email`<br>`vip.notify.security.new_device.inapp` | new |
| `security.password_changed` | The account password changed (any path) | Member | email (off) + in-app (on) | Your Vitality password was changed | transactional | — | `vip.notify.security.password_changed.email`<br>`vip.notify.security.password_changed.inapp` | new |
| `security.email_changed` | The account email changed (sent to the OLD address) | Member (previous address) | email (off) + in-app (on) | Your Vitality sign-in email was changed | transactional | — | `vip.notify.security.email_changed.email`<br>`vip.notify.security.email_changed.inapp` | new |
| **Team alerts** | | | | | | | | |
| `admin.new_member` | A membership activates for the first time | Admins | email (off) + in-app (on) | New member: {name} ({level}) | optional (team) | staff | `vip.notify.admin.new_member.email`<br>`vip.notify.admin.new_member.inapp` | new |
| `admin.event_capacity` | A session reaches 80% of its seats, and again when full | Admins | email (off) + in-app (on) | {title} is {pct}% full | optional (team) | staff | `vip.notify.admin.event_capacity.email`<br>`vip.notify.admin.event_capacity.inapp` | new |
| `admin.redemption_requested` | A member redeems a reward that needs the team (product, merch, experience) | Admins | email (off) + in-app (on) | Reward request: {reward} | optional (team) | staff | `vip.notify.admin.redemption_requested.email`<br>`vip.notify.admin.redemption_requested.inapp` | new |
| `admin.failed_emails` | Daily, when any clubhouse email failed in the last 24 hours | Admins | email (off) + in-app (on) | {n} Clubhouse emails failed | optional (team) | staff | `vip.notify.admin.failed_emails.email`<br>`vip.notify.admin.failed_emails.inapp` | new |
| `admin.teamline_message` | A member starts a Team line conversation or replies in one | Admins | email (off) + in-app (on) | New on the Team line: {subject} | optional (team) | staff | `vip.notify.admin.teamline_message.email`<br>`vip.notify.admin.teamline_message.inapp` | new |
| `nutrition.plan_ready` | The coach marks the member’s nutrition intake delivered | Member | email (off) + in-app (on) | Your nutrition plan is ready | transactional | — | `vip.notify.nutrition.plan_ready.email`<br>`vip.notify.nutrition.plan_ready.inapp` | new |
| `admin.nutrition_intake` | A member sends the nutrition intake form | Admins | email (off) + in-app (on) | New nutrition intake: {member} | optional (team) | staff | `vip.notify.admin.nutrition_intake.email`<br>`vip.notify.admin.nutrition_intake.inapp` | new |
| **Coaching calls + custom training programs** | | | | | | | | |
| `coaching.booked` | A member books or reschedules a coaching call, or the team books one for them (calendar file attached once confirmed) | Member | email (off) + in-app (on) | Coaching call booked: {when} | transactional | — | `vip.notify.coaching.booked.email`<br>`vip.notify.coaching.booked.inapp` | new |
| `coaching.confirmed` | The team confirms a call that was waiting for confirmation | Member | email (off) + in-app (on) | Coaching call confirmed: {when} | transactional | — | `vip.notify.coaching.confirmed.email`<br>`vip.notify.coaching.confirmed.inapp` | new |
| `coaching.cancelled` | The member or the team cancels a coaching call | Member | email (off) + in-app (on) | Coaching call cancelled: {when} | transactional | — | `vip.notify.coaching.cancelled.email`<br>`vip.notify.coaching.cancelled.inapp` | new |
| `coaching.notes` | The coach adds or changes the notes the member sees for a call | Member | email (off) + in-app (on) | Notes from your coaching call | transactional | — | `vip.notify.coaching.notes.email`<br>`vip.notify.coaching.notes.inapp` | new |
| `training.plan_ready` | The team delivers a program built for the member | Member | email (off) + in-app (on) | Your training program is ready: {program} | transactional | — | `vip.notify.training.plan_ready.email`<br>`vip.notify.training.plan_ready.inapp` | new |
| `admin.coaching_booking` | A member books, reschedules or cancels a coaching call | Admins | email (off) + in-app (on) | New coaching call: {when} | optional (team) | staff | `vip.notify.admin.coaching_booking.email`<br>`vip.notify.admin.coaching_booking.inapp` | new |
| `admin.training_intake` | A member sends or updates a training intake for a custom program | Admins | email (off) + in-app (on) | New training intake: {member} | optional (team) | staff | `vip.notify.admin.training_intake.email`<br>`vip.notify.admin.training_intake.inapp` | new |

"existing" = the email existed before this work (it now also has an in-app line
where the registry shows one, and an admin switch). Everything else is new.

## Schedules (cron `vip-lifecycle`, every 15 minutes)

```
*/15 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://vitalityproject.global/api/cron/vip-lifecycle >/dev/null
```
Run it once with `?dryRun=1` and read the output first. The existing
`vip-notify` cron (reminders, reply digest, monthly series) is unchanged.

| Part | When |
|---|---|
| members, rsvps, events, rewards, academy, fitness | every run |
| membership-daily, points-daily, onboarding, failed-emails | every run after `vip.digestHourUtc` (default 13 UTC); idempotent per day |
| weekly-digest | Mondays (clubhouse time zone) after the daily hour |
| library-whats-new | Thursdays after the daily hour |
| monthly (leaderboard finish, points statement) | the 1st (UTC) after the daily hour |

Inline (immediate) triggers: RSVP / un-RSVP (confirmation, waitlist, promotion,
capacity alert), admin event save (time/link change, replay, promotions) and
cancel, member redeem and admin approve/fulfil/cancel, sign-in on .vip and the
.global → .vip SSO hand-off (new device).

## Data (migration `prisma/migrations-manual/006_vip_notifications.sql`)

Additive, idempotent, in `npm run verify:vip-migration`:
- `vip_profiles`: `emailLearning`, `emailFitness`, `emailWeekly`, `emailTips`, `emailStaff` (BOOLEAN NOT NULL DEFAULT true).
- `vip_notifications`: nullable `title`, `body`, `href` (system rows; social rows leave them null). The daily reply digest ignores rows with a title.
- `vip_notification_deliveries`: the exactly-once claim + audit log (`key` UNIQUE; channel EMAIL / INAPP / SEEN; status PENDING / SENT / FAILED / SEEN).
- `vip_member_states`: last-seen tier, status, renewal date, sign-in email and a salted fingerprint of the password hash (never the hash) per member — how tier changes, lapses, cancellations, reactivations, new billing cycles and password/email changes are detected from any code path without touching .global's code.

## Decisions / notes for review

1. **Renewal upcoming / payment overdue** duplicate .global's own invoice and overdue emails, so they are in-app only until switched on.
2. **"Invite sent"**: the Clubhouse has no send-an-invite feature (members share their link), so the referral flow starts at `referral.signed_up` (someone used the link).
3. **Monthly series repeats** are not re-announced (only the first session of a series, and one-off sessions).
4. **Points earned** is one line per day (in-app on, email off) — never one per award; the weekly digest also shows the week's points.
5. **Password / email changed** are detected by the 15-minute sweep (up to 15 minutes after the change); the email-changed notice goes to the **old** address.
6. **New device** = a browser/OS pair not seen for that member on .vip; the first sign-in after go-live only records the device.
7. The research-library what's-new email names new entries with their one-line summary and always carries the full research-use notice (`DISCLAIMER_FULL`).
