import { prisma } from '@/lib/prisma'
import type { VipViewer } from './access'
import { deleteMemberImage } from './media'

/**
 * A member's control over their community presence (Settings → "Your
 * community profile"). Membership, orders, store credit, points and classroom
 * progress live on the Vitality account and are never touched here.
 *
 *  pause   — the profile, posts and comments disappear from the community;
 *            nobody can message, mention or follow them; no social
 *            notifications. Switching it back on restores everything.
 *  resume  — undo a pause.
 *  delete  — erase the member's community data for good: posts (with their
 *            comments and likes), likes, saves, follows, mutes, interests,
 *            notifications, sent messages and uploaded community photos; the
 *            member leaves every conversation; profile fields are cleared and
 *            the profile stays paused. Comments others replied to become
 *            "deleted" placeholders so the replies survive. Blocks the member
 *            made are kept (so nobody they blocked can reach them later), and
 *            so are moderation records and reports they filed.
 *
 * A suspended or banned member can't pause or delete (that would erase the
 * record the team is acting on); they can write to the team instead.
 */

type Fail = { ok: false; error: string; status: number }

export async function pauseProfile(viewer: VipViewer): Promise<{ ok: true } | Fail> {
  if (viewer.suspended) return { ok: false, error: 'Your community access is paused by the team.', status: 403 }
  await prisma.vipProfile.upsert({
    where: { userId: viewer.userId },
    update: { deactivatedAt: new Date() },
    create: { userId: viewer.userId, deactivatedAt: new Date() },
  })
  return { ok: true }
}

export async function resumeProfile(viewer: VipViewer): Promise<{ ok: true }> {
  await prisma.vipProfile.updateMany({ where: { userId: viewer.userId }, data: { deactivatedAt: null } })
  return { ok: true }
}

export async function deleteCommunityData(viewer: VipViewer): Promise<{ ok: true; photos: number } | Fail> {
  if (viewer.suspended) return { ok: false, error: 'Your community access is paused by the team.', status: 403 }
  const userId = viewer.userId

  // Photos to remove once nothing references them.
  const [posts, profile, sent] = await Promise.all([
    prisma.vipPost.findMany({ where: { authorId: userId }, select: { imageUrl: true, images: { select: { url: true } } } }),
    prisma.vipProfile.findUnique({ where: { userId }, select: { avatarUrl: true, coverUrl: true } }),
    prisma.vipMessage.findMany({ where: { senderId: userId, imageUrl: { not: null } }, select: { imageUrl: true } }),
  ])
  const urls = new Set<string>()
  for (const p of posts) {
    if (p.imageUrl) urls.add(p.imageUrl)
    for (const i of p.images) urls.add(i.url)
  }
  if (profile?.avatarUrl) urls.add(profile.avatarUrl)
  if (profile?.coverUrl) urls.add(profile.coverUrl)
  for (const m of sent) if (m.imageUrl) urls.add(m.imageUrl)

  const replied = await prisma.vipComment.findMany({
    where: { authorId: userId, replies: { some: { authorId: { not: userId } } } },
    select: { id: true },
  })
  const keep = replied.map((c) => c.id)
  const now = new Date()
  await prisma.$transaction([
    prisma.vipPost.deleteMany({ where: { authorId: userId } }),
    prisma.vipComment.updateMany({ where: { id: { in: keep } }, data: { body: '', deletedAt: now } }),
    prisma.vipComment.deleteMany({ where: { authorId: userId, id: { notIn: keep } } }),
    prisma.vipReaction.deleteMany({ where: { userId } }),
    prisma.vipBookmark.deleteMany({ where: { userId } }),
    prisma.vipPollVote.deleteMany({ where: { userId } }),
    prisma.vipFollow.deleteMany({ where: { OR: [{ followerId: userId }, { followingId: userId }] } }),
    prisma.vipMute.deleteMany({ where: { OR: [{ muterId: userId }, { mutedId: userId }] } }),
    prisma.vipInterest.deleteMany({ where: { userId } }),
    // Questions sent ahead of live sessions (migration 021). Team line
    // conversations are kept: like support tickets, they are the member's
    // correspondence with the team, not community content.
    prisma.vipEventQuestion.deleteMany({ where: { userId } }),
    prisma.vipNotification.deleteMany({ where: { OR: [{ userId, type: { notIn: ['MODERATION', 'REPORT_UPDATE'] } }, { actorId: userId }] } }),
    prisma.vipMessage.deleteMany({ where: { senderId: userId } }),
    prisma.vipConversationParticipant.updateMany({ where: { userId, leftAt: null }, data: { leftAt: now } }),
    prisma.vipProfile.upsert({
      where: { userId },
      update: {
        displayName: null,
        bio: null,
        avatarUrl: null,
        coverUrl: null,
        location: null,
        profileVisibility: null,
        dmPolicy: null,
        deactivatedAt: now,
      },
      create: { userId, deactivatedAt: now },
    }),
  ])

  let photos = 0
  for (const url of urls) {
    const [a, b, c, d] = await Promise.all([
      prisma.vipPost.count({ where: { imageUrl: url } }),
      prisma.vipPostImage.count({ where: { url } }),
      prisma.vipProfile.count({ where: { OR: [{ avatarUrl: url }, { coverUrl: url }] } }),
      prisma.vipMessage.count({ where: { imageUrl: url } }),
    ])
    if (a + b + c + d === 0 && (await deleteMemberImage(url))) photos++
  }
  return { ok: true, photos }
}
