import { prisma } from '@/lib/prisma'
import type { VipViewer } from './access'
import { getPostView } from './feed'

/**
 * Edit history of a post: every earlier version of the text (vip_post_edits,
 * migration 016), newest first, plus the current text. Anyone who can see the
 * post can see its history — as on most networks, so an edit can't quietly
 * change what people replied to.
 */
export interface PostVersion {
  body: string
  /** When this version stopped being current (null = the current text). */
  replacedAt: string | null
}

export async function postHistory(viewer: VipViewer, postId: string): Promise<{ current: PostVersion; earlier: PostVersion[]; createdAt: string } | null> {
  const view = await getPostView(viewer, postId)
  if (!view) return null
  const edits = await prisma.vipPostEdit.findMany({ where: { postId }, orderBy: { createdAt: 'desc' }, take: 50, select: { body: true, createdAt: true } })
  return {
    current: { body: view.body, replacedAt: null },
    earlier: edits.map((e) => ({ body: e.body, replacedAt: e.createdAt.toISOString() })),
    createdAt: view.createdAt,
  }
}
