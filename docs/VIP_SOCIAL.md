# vitalityproject.vip — the social layer

How the members' community works end to end: accounts, posting, the social graph, messages, notifications, and safety and moderation. It complements `docs/VIP_CLUBHOUSE.md`, which covers hosting, SSO, email delivery, rewards and the academy.

The Clubhouse is an **education and research community**. The products are research-use-only. Member text must never turn it into a marketplace or a place for use instructions. Everything below is built around that rule.

## Accounts and profiles

- **One login.** Members sign in with their vitalityproject.global account. They can use the SSO hand-off from `/clubhouse` (`src/lib/sso.ts` → `src/lib/vip/sso-consume.ts`) or sign in directly on `/signin`. There is no separate clubhouse account. Membership (tier and status) is read from the store through `getUserMembership()`.
- **Profile** (`/profile`): display name, photo, cover, bio, location, up to 10 interests. Two privacy controls:
  - **Profile visibility:** all members, or followers only. Followers-only hides the bio, posts grid, activity and follow lists. The posts API `?author=` follows the same rule.
  - **Who can message me:** everyone, people I follow, or nobody.
- **Blocked and muted lists** sit on `/profile`, each with Unblock or Unmute.
- **Settings** (`/settings`):
  - email preferences (existing)
  - **in-app notification toggles**, one per social type
  - **Your community profile**:
    - **Pause.** Hides the profile, posts and comments and stops social notifications. Nobody can message or follow the member while it is paused. The member switches it back on from Settings. While paused, community pages send them to Settings and community APIs return `403 profile_paused`.
    - **Delete my community data.** Needs the typed confirmation `DELETE`. See *Deleting community data*.
  - a link to **Notices**
- Membership, orders, store credit, points, classroom progress and fitness data are never touched by pausing or deleting.

### Deleting community data (`lib/vip/account.ts`)

**Erased:**
- posts, with their comments, likes and saves
- the member's reactions, poll votes, saves, follows (both ways), mutes and interests
- notifications they received or caused
- messages they sent (they also leave every conversation)
- uploaded community photos that nothing else references
- profile fields (cleared)

**Kept:**
- Comments that other members replied to become "This comment was deleted", so the replies survive.
- Blocks the member made, so nobody they blocked can reach them later.
- Reports they filed and moderation records.

A suspended or banned member cannot pause or delete. Doing so would erase the record the team is acting on, so they write to the team instead.

## Posting

- **Composer:** text up to 5,000 characters, up to 6 photos (re-encoded, metadata stripped, members-only), and a YouTube or Vimeo link. Optional space, #hashtags and @mentions. Edits are marked "edited". Only new @mentions are notified on edit.
- **Comments:** one level of replies. Members can **edit** and delete their own comments. Deleting a comment never deletes other members' replies; the comment becomes a placeholder instead.
- **Likes:** on posts and comments. **Save:** a private saved list. **Send:** share a post into a direct message.
- **Deleting a post with an open report** takes it down but keeps it, hidden, for the team, because a hard delete would erase the report.

### Limits and anti-spam (`lib/vip/guard.ts`)

All limits are per member, not per IP:

| What | Limit |
|---|---|
| Posts | 5 per 10 min |
| Comments | 20 per 10 min |
| Edits | 30 per 10 min |
| Likes | 120 per min |
| Saves | 120 per min |
| Reports | 10 per hour |
| Uploads | 10 per hour |
| Profile changes | 20 per hour |
| Messages | 40 per min |
| New conversations | 20 per hour |
| Follows | 60 per hour |
| Blocks | 30 per hour |
| Mutes | 60 per hour |
| Appeals | 5 per hour |
| Pause / delete | 10 per hour |

Content rules:
- at most 5 links
- at most **10 @mentions** and **10 #hashtags** per post or comment
- the same text again within 10 minutes is refused as a duplicate

### The content compliance filter (`src/lib/community-compliance.ts`)

The filter runs on:
- posts (create and edit)
- comments (create and edit)
- direct messages and group names
- profile name, bio, location and interests

Team accounts are not filtered.

| Outcome | Meaning | Examples |
|---|---|---|
| **block** (422, member edits and retries) | Marketplace: selling or buying, price lists, "DM for prices", payment handles asking for payment, discount or referral codes, prices "each / shipped" | `DM me for prices`, `venmo me`, `use my code X` |
| | Off-platform contact: invite links to outside chat apps, "add me on …" | `t.me/…`, `add me on telegram` |
| | Use instructions: amounts with micro-units, amounts with a schedule, administration and preparation words, "how much should I take" | — |
| **review** (published, plus an automatic flag in the queue) | Health claims ("cures…", "instead of my meds") | — |
| | Bare milligram, millilitre or unit amounts | — |
| | Mentions of payment apps or chat apps | — |

- The filter undoes common obfuscation: spaced-out letters, leetspeak and zero-width characters.
- **Direct messages are never auto-flagged.** The team can open a conversation only after a participant reports it. The filter blocks there but never flags.
- The term list lives outside `src/lib/vip` on purpose. The clubhouse copy guard (`test/vip/seed-and-copy.test.ts`) scans that folder for words that must never be rendered, and a blocklist has to contain them. The only strings the filter renders are three notices, and they carry none of those words.

## The social graph

- **Follow / unfollow.** A Following feed tab, follower and following lists, and suggestions (mutual follows, shared interests, active members, newest members) on `/discover` and in onboarding.
- **Block** (both ways). Neither member sees the other's posts, comments, profile or messages. Neither can follow, message, mention-notify, like, reply under, or report the other's content. Follows between them are removed. Blocks are enforced in:
  - the feed, saved posts, threads and comments
  - likes and replies
  - reports
  - DMs and the conversation list
  - mention suggestions and member search
  - every notification and the notifications API
- **Mute** (one-way, silent).
  - The muted member's posts leave the viewer's feeds, tag pages and search.
  - The viewer gets no notifications from them, of any type.
  - Their profile and threads still open, and follows stay. The muted member is not told.
- **Members directory** (`/members`) and **Discover** (`/discover`): members only. Suspended, banned and paused members are not listed.

## Direct messages

1:1 conversations and groups of up to 20, with photos, shared posts and read receipts.

- **Who can start a conversation** is checked at start and on every 1:1 send:
  - both members are active
  - neither has blocked the other
  - the recipient's "who can message me" setting allows it
- **DM photos** load only for current participants. They must be fresh uploads.
- **Reporting a message** lets the team open that one conversation, and every view is audit-logged.
- Live updates use polling.

## Notifications

### In-app (`VipNotification`, `/notifications`)

Nobody is notified:
- about their own action
- by someone blocked either way, or someone they muted
- when they are suspended, banned, paused or no longer a member
- for a type they switched off

### Email

- Social activity goes into the **daily digest** (`lib/vip/mailer.ts runDigest`, from `vip.digestHourUtc`). It is sent at most once a day, only when there is something unread. It respects the `emailDigest` preference and the store-wide marketing opt-out.
- **Moderation notices** are emailed immediately. They are account notices, so there is no opt-out. They are still held until the .vip domain resolves, like all clubhouse mail.

### Social notification types

| Key | Trigger | Recipient | Channel | Batching | Pref (in-app / email) |
|---|---|---|---|---|---|
| `COMMENT` | A comment on your post | Post author | In-app + daily digest | One per comment | `COMMENT` / `emailDigest` |
| `REPLY` | A reply to your comment | Parent comment's author | In-app + daily digest | One per reply | `REPLY` / `emailDigest` |
| `MENTION` | You are @mentioned in a post or comment (new mentions only on edit) | Mentioned member | In-app + daily digest | One per post or comment; at most 10 mentions per item | `MENTION` / `emailDigest` |
| `LIKE` | A like on your post or comment | Post or comment author | In-app only | **One unread line per post or comment**: a new like moves it to the top with the latest liker, and the page shows "and N others" from the live count | `LIKE` / — |
| `FOLLOW` | A member follows you | The followed member | In-app + daily digest | One unread per follower (unfollow and re-follow adds nothing) | `FOLLOW` / `emailDigest` |
| `MESSAGE` | A new direct message | Every other active participant | In-app + daily digest (never quoted in email) | **One unread line per conversation**; reading the conversation clears it | `MESSAGE` / `emailDigest` |
| `MODERATION` | The team warned you, removed your post or comment, suspended, banned or reinstated you, or decided your appeal; or a timed suspension ended | The affected member | In-app (→ `/notices`) + **immediate email** | One per decision | Always on |
| `REPORT_UPDATE` | The team resolved or dismissed a report you filed | Each member who reported it (never for automatic flags) | In-app only | One per reporter per decision | Always on |

The in-app switches are stored in `VipProfile.notifyOff` and edited in Settings. The digest leaves out `LIKE`, `MODERATION` and `REPORT_UPDATE` (`DIGEST_EXCLUDED_TYPES` in `lib/vip/notify.ts`).

## Safety and moderation

### Member tools

- **Report** a post, comment, message or **member**:
  - Report categories:
    - spam
    - buying or selling
    - amounts, schedules or how-to-use
    - health claims
    - harassment
    - private information
    - something else
  - Details are optional except for "something else".
  - Each member files one report per item, and one open report per member they report.
  - Members can't report their own content or themselves.
  - They can't report content they can't see (hidden content, or content from someone blocked either way).
- **Block**, **mute**, **delete** their own content, and **pause or delete** their community data.
- **Notices** (`/notices`, member gate so a suspended member can reach it): every decision about them, with the team's message, what was removed and when access returns. **Appeal once, within 30 days.**

### Team tools

- **The queue** on .global (`/admin/vip`):
  - **Open appeals**: Accept and reverse, or Uphold, with a reply to the member.
  - **Open reports**: member reports, profile reports and **automatic flags**, each with its category. Actions:
    - Remove + tell the author
    - Hide silently
    - Warn
    - Suspend 7 days
    - Ban
    - Resolve or Dismiss
  - **Recent posts**: Hide, Restore, Pin, Announce.
  - **Hidden comments**.
  - **Moderation log**: the last 30 decisions.
- **Members** (`/admin/vip/members`): Warn, Suspend 7 days, Suspend (until lifted), Ban, Lift suspension, Lift ban.
- **Inside the clubhouse**: team accounts get **Remove (team)** on other members' posts and comments. The route is `/api/vip/moderation`; members get a 404 there, because the .global admin API is not served on the .vip host.

### Actions

Every action goes through `applyModeration()` in `lib/vip/moderation.ts`, and every one is audit-logged.

| Action | Effect | Member is told |
|---|---|---|
| `hide_post` / `hide_comment` | Hidden, reversible; nothing deleted | No (silent) |
| `remove_post` / `remove_comment` | Hidden; open reports on it resolved; reporters told | **Yes**: notice with the team's message and the removed text, appealable |
| `warn_member` | Notice only | **Yes**, appealable |
| `suspend_member` (optional `days` 1–365) | Community paused (feed, posting, comments, messages, directory); classroom, events and rewards stay. A timed suspension lifts itself when the member next visits, when the queue loads, or on the `vip-notify` cron | **Yes**, appealable; the suspended page shows the reason and the end date |
| `unsuspend_member` | Lifted | Yes ("restored") |
| `ban_member` | Permanent community removal: suspended, every post and comment hidden, follows removed, open reports about them resolved. Team accounts can't be banned. Membership is not affected | **Yes**, appealable |
| `unban_member` | Lifted; the content the ban hid comes back | Yes |
| `resolve_report` / `dismiss_report` | Report closed | Reporter gets `REPORT_UPDATE` |
| `resolve_appeal` (UPHELD / REVERSED) | REVERSED undoes the decision: removed content is restored, and a suspension or ban is lifted along with what it hid | Yes: the decision and the team's reply, in-app and by email |
| pin / announce | Unchanged | — |

### Workflow

1. **Something is flagged.** A member reports it, or the filter publishes it and flags it (`source = AUTO`). The team gets an admin notification either way.
2. **The team reviews it** in the queue:
   - remove it and tell the author, or hide it silently;
   - warn, suspend or ban the author as needed;
   - or dismiss the report.
   Reporters hear that their report was reviewed.
3. **The member gets a notice** in the app and by email, with the team's message and, for removals, the removed text.
4. **The member can appeal once within 30 days** from `/notices`. The appeal shows up at the top of the queue.
5. **The team accepts and reverses it, or upholds it**, with a reply. The member is told, and a reversal undoes the decision.

## Added in the community pass (docs/VIP_GAP_AUDIT.md)

- **Reactions**: like, celebrate, strong, insightful, support; one per member per item. A tap still likes. `likeCount` is the total of all reactions, and the like notification fires on a member's first reaction only.
- **Polls**: 2–6 options, optional closing time, one vote per member (move it or take it back). Results show after voting, once closed, and always to the author and the team. Options go through the content filter. Votes are erased with community data.
- **Spaces as groups**: join and leave. **Private spaces** show their posts only to ACTIVE members and the team, everywhere: feeds, threads, saved, shares, comments, reactions, polls and reports. Joining a private space is a request. The team appoints **moderators**, who approve or decline requests, remove members, and hide posts in their space (logged like any moderation).
- **Presence**: "Active now / today / this week" from `lastActiveAt`. Writes are throttled to once every 5 minutes. Members can switch it off, and then they don't see others' activity either.
- **Mutuals**: "Followed by …" on profiles. Blocked members are never listed.
- **Directory filters**: filter by level, "active this week" or "new this month". Sort by newest, recently active or name.
- **Edit history**: every earlier version of a post is kept and viewable from "edited", by anyone who can see the post.
- **Drafts**: kept on the device.
- **Quote**: on comments.
- **Copy link**: on posts.
- **Search**: `/search` covers members, topics and posts.
- **Top this week**: a sort option on the feed.
- **Scheduled team posts**: hidden from members until the time. Mentions notify when the post goes live (vip-lifecycle cron).
- **Link previews**: title, description and site only, never images. They are fetched server-side behind SSRF guards and filtered for content.
- **Typing indicator**: in messages, over the existing polling. Blocked members are never shown.
- **Team word lists**: on `/admin/vip/filters`. They add to the built-in rules and never remove them. Matches are reported in the queue as category `CUSTOM`.
- **Limits added**:
  - poll votes: 60 per minute
  - typing pings: 30 per minute
  - email invites: 10 per hour, plus 10 per day per member and 1 per address per 30 days

## Data (additive, `prisma/migrations-manual/007_vip_social.sql`)

- `vip_profiles`: `suspendedUntil`, `bannedAt`, `deactivatedAt`, `notifyOff TEXT[]`
- `vip_comments`: `deletedAt`
- `vip_reports`: `reportedUserId`, `category`, `source`, plus an index
- new `vip_mutes` (muter, muted; unique pair)
- new `vip_moderation_actions` (the notice, the internal note, the excerpt, the end date, and the appeal fields)

New tables use plain ids rather than relations, so the `User` model is untouched. The SQL is idempotent and proven by `npm run verify:vip-migration`. Apply it after 001, 002 and 004, before the deploy.

## Tests

- `test/vip/social-safety.test.ts`:
  - the filter (units and every member surface)
  - authorization (comment edit and delete, the reported-post delete, the moderator route)
  - blocks on likes, replies, reports and notifications
  - privacy of the `?author=` grid
  - mute
  - like batching and per-type switches
  - digest exclusions
  - the full moderation workflow (remove, notices, email, reporter updates, warn, appeal once, timed suspension self-lift, ban and reversal, team accounts not bannable)
  - member reports
  - edit and appeal rate limits
  - pause and delete
- `test/vip/gating.test.ts` covers every new route.
