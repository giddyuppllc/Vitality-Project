# vitalityproject.vip — community gap audit

Benchmark: Circle, Skool, Mighty Networks, Discord/Slack-style communities, Facebook Groups and Instagram-style feeds. Checked in code (not docs) on `wip/vipowner`, branched from `release/vitality-finish` b4d5600.

**Status** is what the code had at b4d5600. **Now** is after this pass.

- HAVE = complete
- PARTIAL = some of it
- MISSING = not there
- DECISION = needs an owner call before it can be built, with the reason

## Summary

| | Before | Now |
|---|---|---|
| HAVE | 34 | 59 |
| PARTIAL | 11 | 0 |
| MISSING | 15 | 0 |
| DECISION | 1 | 1 |

## Profiles

| Item | Before | Evidence | Now |
|---|---|---|---|
| Avatar and cover upload | HAVE | `components/vip/profile-form.tsx`, `/api/vip/uploads`, `lib/vip/media.ts` (re-encoded, metadata stripped) | HAVE |
| Bio, location, interests | HAVE | `VipProfile.bio/location`, `VipInterest` | HAVE |
| Outside links (website, social handles) | MISSING | no field | **DECISION**: the compliance filter blocks off-platform contact and invite links (`lib/community-compliance.ts`), because the Clubhouse must not become a marketplace or a route to private selling. A links field reopens that. The owner has to decide whether to allow it and which domains. |
| Follow, followers, following lists | HAVE | `lib/vip/social.ts`, `/api/vip/members/[id]/follow`, `/follows` | HAVE |
| Mutuals ("followed by people you follow") | PARTIAL | only in suggestions (`suggestedMembers`) | HAVE: profile line + list (`lib/vip/social.ts mutualFollowers`) |
| Badges on the profile | HAVE | `app/vip/(club)/members/[id]/page.tsx` badges section | HAVE |
| Privacy (followers-only profile, who can DM) | HAVE | `profileVisibility`, `dmPolicy` | HAVE |
| Presence (active now / recently) | MISSING | no last-seen data | HAVE: `VipProfile.lastActiveAt`, shown in the directory and on profiles, with a "show my activity" switch (`lib/vip/presence.ts`) |

## Feed

| Item | Before | Evidence | Now |
|---|---|---|---|
| Everyone and Following tabs | HAVE | `components/vip/social.tsx FeedTabs`, `listFeed({following})` | HAVE |
| Sort by Newest or Top | PARTIAL | newest only | HAVE: `sort=top` ranks the last 7 days by reactions, then comments |
| Pinned posts and announcements | HAVE | `VipPost.pinned/isAnnouncement`, admin queue | HAVE |
| Infinite scroll | PARTIAL | "Load more" button only (`feed-list.tsx`) | HAVE: auto-loads near the end (IntersectionObserver); the button stays for keyboards and failures |
| Spaces as feeds | HAVE | `?space=` | HAVE |

## Posts

| Item | Before | Evidence | Now |
|---|---|---|---|
| Multiple images | HAVE | `VipPostImage`, up to 6 | HAVE |
| Video embeds | HAVE | YouTube and Vimeo (`lib/vip/text.ts videoEmbed`) | HAVE |
| Link previews | MISSING | none | HAVE: server fetch with SSRF guards (https only, public addresses only, size and time caps), cached (`lib/vip/link-preview.ts`) |
| Polls | MISSING | none | HAVE: 2–6 options, optional closing time, change or remove a vote, results after voting (`lib/vip/polls.ts`, migration 016) |
| Edit and delete | HAVE | `PATCH/DELETE /api/vip/posts/[id]` | HAVE |
| Edit history | PARTIAL | "edited" marker only | HAVE: every earlier version kept and viewable from "edited" (`vip_post_edits`) |
| Drafts | MISSING | none | HAVE: the composer keeps an unsent draft on the device |
| Scheduled posts (team) | MISSING | none | HAVE: team posts can be scheduled; only the team sees them until they go live, and mentions notify at publish time |
| Copy link | MISSING | share to DM only (`share-dialog.tsx`) | HAVE: copy-link on every post (members-only link) |

## Comments

| Item | Before | Evidence | Now |
|---|---|---|---|
| Threaded replies | HAVE | one level (`VipComment.parentId`) | HAVE |
| Reactions beyond like | MISSING | `LIKE` only (`api/vip/reactions`) | HAVE: like, celebrate, strong, insightful, support on posts and comments; one per member per item (`lib/vip/reactions.ts`) |
| @mentions with notifications | HAVE | `lib/vip/notify.ts notifyForContent` | HAVE |
| Quoting | MISSING | none | HAVE: "Quote" on a comment starts a reply with the quoted text, rendered as a block quote |

## Direct messages

| Item | Before | Evidence | Now |
|---|---|---|---|
| Inbox and unread counts | HAVE | `/messages`, `/api/vip/messages/unread` | HAVE |
| Group chats (up to 20) | HAVE | `VipConversation.isGroup` | HAVE |
| Read receipts | HAVE | `VipConversationParticipant.lastReadAt` | HAVE |
| Block and report in DMs | HAVE | `lib/vip/messages.ts`, message reports | HAVE |
| Typing indicator | MISSING | none | HAVE: "typing…" over the existing polling (`VipConversationParticipant.typingAt`) |

## Spaces (groups)

| Item | Before | Evidence | Now |
|---|---|---|---|
| Space feed | HAVE | `?space=` | HAVE |
| Join and leave | MISSING | spaces were admin categories only (`VipSpace`) | HAVE: join, leave, member list, "Your spaces" (`lib/vip/spaces.ts`) |
| Private spaces and requests to join | MISSING | none | HAVE: private spaces' posts are visible only to their members and the team; requests are approved or declined |
| Space moderators | MISSING | none | HAVE: the team appoints moderators, who approve requests and can hide posts in their space |

## Discovery

| Item | Before | Evidence | Now |
|---|---|---|---|
| Hashtags and trending | HAVE | `lib/vip/hashtags.ts`, `/tags/[tag]`, `/discover` | HAVE |
| Search (people, posts, topics) | PARTIAL | posts on `/feed?q=`, people on `/members`, topics on `/discover` | HAVE: `/search` covers all three; the header search goes there |
| Member directory filters | PARTIAL | text search only | HAVE: filter by level, by "active this week", by "new this month"; sort by newest, name or most active |
| Suggestions | HAVE | `suggestedMembers` | HAVE |

## Notifications

| Item | Before | Evidence | Now |
|---|---|---|---|
| In-app bell with unread count | HAVE | `components/vip/shell.tsx` | HAVE |
| Grouping (likes per item, DMs per conversation) | HAVE | `notifyLike`, MESSAGE batching | HAVE (now counts every reaction) |
| Mark read and mark all read | HAVE | `/api/vip/notifications` | HAVE |
| Per-type switches and email digest | HAVE | `notifyOff`, `runDigest` | HAVE |

## Engagement

| Item | Before | Evidence | Now |
|---|---|---|---|
| Bookmarks | HAVE | `VipBookmark`, `/saved` | HAVE |
| Leaderboards | HAVE | `/rewards/leaderboard` (`lib/vip/badges.ts monthlyLeaderboard`) | HAVE |
| Streaks | HAVE | fitness streaks (`lib/vip/fitness/health.ts`), daily post points (`lib/vip/engagement.ts`) | HAVE |
| Badges | HAVE | `VipUserBadge` | HAVE |
| Onboarding checklist and intro prompt | HAVE | `lib/vip/onboarding.ts`, `/welcome` | HAVE |
| Invite a friend by email | MISSING | copy-link only | HAVE: `referral.invite` (email starts OFF) |

## Moderation and safety

| Item | Before | Evidence | Now |
|---|---|---|---|
| Queue, reports, appeals | HAVE | `/admin/vip`, `lib/vip/moderation.ts` | HAVE |
| Warn, suspend, ban | HAVE | `applyModeration` | HAVE |
| Audit log | HAVE | `logAudit` on every action | HAVE |
| Keyword filters the owner can edit | PARTIAL | fixed list in code (`lib/community-compliance.ts`) | HAVE: extra "block" and "send to review" terms on `/admin/vip/filters` |
| Block, mute, report | HAVE | `lib/vip/blocks.ts`, mutes, reports | HAVE |

## Events

| Item | Before | Evidence | Now |
|---|---|---|---|
| RSVP and waitlist | HAVE | `VipEventRsvp` | HAVE |
| Add to calendar | HAVE | `/api/vip/events/[id]/ics` | HAVE |
| Reminders | HAVE | `event.reminder_24h/1h` | HAVE |
| Attendance | PARTIAL | points on join, no record | HAVE: roster per session, team marks attended or absent, points follow exactly once (`lib/vip/attendance.ts`) |

## Owner tools

| Item | Before | Evidence | Now |
|---|---|---|---|
| Referrals view | MISSING | data only (`VipReferral`) | HAVE: `/admin/vip/rewards/referrals` |
| Award and revoke badges | MISSING | none | HAVE: `/admin/vip/members/[id]` |
| Event attendance roster | MISSING | none | HAVE: `/admin/vip/events/[id]` |
| Community insights | MISSING | none | HAVE: `/admin/vip/insights` (active members, posts, comments, reactions, top posts, busiest spaces) |
