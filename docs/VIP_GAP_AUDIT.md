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
| HAVE | 36 | 61 |
| PARTIAL | 8 | 0 |
| MISSING | 18 | 0 |
| DECISION | 0 | 1 |

62 items. The one DECISION was MISSING before (outside profile links); it needs the owner's call, so it was not built.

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

## Where it lives

| Feature | Code | Data |
|---|---|---|
| Attendance roster | `lib/vip/attendance.ts`, `/admin/vip/events/[id]`, `api/admin/vip/events/[id]/attendance` | `vip_event_attendance` (015) |
| Badges award / revoke | `lib/vip/badge-admin.ts`, `/admin/vip/members/[id]`, `api/admin/vip/members/[id]/badges` | `vip_user_badges` |
| Referrals view | `/admin/vip/rewards/referrals` | `vip_referrals` |
| Invite a friend | `lib/vip/invites.ts`, `api/vip/invites`, `api/vip/invites/optout`, `/invite-optout` | `vip_invites`, `vip_invite_optouts` (015) |
| Reactions | `lib/vip/reactions.ts`, `components/vip/reactions.tsx` | `vip_reactions.kind` |
| Polls | `lib/vip/polls.ts`, `api/vip/posts/[id]/poll`, `components/vip/poll.tsx` | `vip_polls*` (016) |
| Top feed, auto-load | `lib/vip/feed.ts` (`sort=top`), `components/vip/feed-list.tsx` | — |
| Search | `/search` | — |
| Spaces as groups | `lib/vip/spaces.ts`, `/spaces`, `/spaces/[slug]`, `api/vip/spaces/*` | `vip_space_members`, `vip_spaces.visibility` (016) |
| Presence, mutuals, directory | `lib/vip/presence.ts`, `lib/vip/social.ts mutualFollowers`, `lib/vip/members.ts listMembers` | `vip_profiles.lastActiveAt/hideActivity` (016) |
| Edit history | `lib/vip/post-history.ts`, `components/vip/edit-history.tsx` | `vip_post_edits` (016) |
| Drafts | `components/vip/composer.tsx` (on the device) | — |
| Scheduled team posts | `api/vip/posts` (`scheduledFor`), `lib/vip/scheduled-posts.ts` (vip-lifecycle cron) | `vip_posts.scheduledAt` (016) |
| Quoting | `components/vip/comments.tsx`, `lib/vip/text.ts renderPostBody` | — |
| Link previews | `lib/vip/link-preview.ts` | `vip_link_previews` (016) |
| Typing indicator | `lib/vip/messages.ts markTyping` | `vip_conversation_participants.typingAt` (016) |
| Word filters | `lib/vip/filters.ts`, `lib/community-compliance.ts setCustomTerms`, `/admin/vip/filters` | `site_settings` `vip.filters.*` |
| Insights | `lib/vip/insights.ts`, `/admin/vip/insights` | — |

Tests: `test/vip/vip-owner-social.test.ts`, `test/vip/vip-social-groups.test.ts`, plus the route and page registries in `test/vip/gating.test.ts` and `test/vip/admin-pages.test.ts`.

## December 2026 pass (branch `feat/vip-gaps`, migration `021_vip_gaps.sql`)

Checked against what the store and the clubhouse landing promise per level (`lib/vip/copy.ts tierBullets`, `/membership` on .global, the August `.vip` plan §5 and §8), by clicking every clubhouse page as Club, Plus, Premium Stacks, a non-member and an admin on a local database.

| Item | Found | Now |
|---|---|---|
| Premium "direct line to the team" / concierge | promised on .global and in the plan; nothing in the clubhouse | **Team line**: `/team-line` (member), `/admin/vip/team-line` (team). Level set on `/admin/vip/levels` (default Premium Stacks, or off). Members see "The Vitality team"; each reply is audit-logged with the admin. `lib/vip/team-line.ts`, `vip_team_threads`, `vip_team_messages` |
| Tier-gated inner space (plan §5) | spaces had no level setting | `vip_spaces.minTier`, set on `/admin/vip/spaces`. Below the level: the name and level only, never posts or members, no join, no posting — through the same `hiddenSpaceIds` / `canSeeSpace` every feed, thread, comment, reaction, poll, report and bookmark path uses |
| "Monthly live Q&A with Kevin", priority Q&A (plan §8) | members were told to post questions in a space | **Session questions**: members who can attend send up to 3 before the start (only they and the team see them); the team works through them on the session's roster page, highest level first, and marks them answered (in-app note) or hidden. Live Q&A and Office hours take questions by default; per-session switch on the event form. `lib/vip/event-questions.ts`, `vip_event_questions` |
| Tier card lines ("Clubhouse Orientation course", "Roundtable every month") | hard-coded in copy; drift when the team renames or re-levels content | Built from the live content: published courses, monthly series, level-gated spaces and the Team line, plus extra lines the team writes per level on `/admin/vip/levels` (`lib/vip/levels.ts`) |
| My membership (plan §4.8) | no clubhouse page for the member's level | `/membership`: level, price, member since, renewal, what the level opens (live), store perks (live tier benefits), what each higher level adds, link to change level at .global |
| Member home "Latest in the community" | showed posts from private spaces the member is not in, and scheduled team posts before their time | same visibility as the feed |
| Profile → Activity | listed posts and comments from private spaces, and scheduled team posts | same visibility as the feed |
| Empty states | "Partners are joining soon", "New rewards are on the way", "being recorded", "Check back soon", "Link coming soon" | factual empty states; a supply without a link shows no button |

Notification types added (all new, so every email starts **off**): `teamline.reply` (member), `admin.teamline_message` (team), `event.question_answered` (in-app only). See `docs/NOTIFICATIONS_VIP.md`.

Deleting community data (Settings) also deletes the member's session questions. Team line conversations are kept, like support tickets.

Tests: `test/vip/vip-gaps.test.ts` (19), plus the route and page registries in `test/vip/gating.test.ts` and `test/vip/admin-pages.test.ts`.
