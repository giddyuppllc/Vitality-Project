import type { QuestionStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { catalogCached, revalidateCatalog } from '@/lib/catalog-cache'
import { notifyAdmin, notifyEmail } from '@/lib/notify'
import { adminAlertEmail, adminMessage } from '@/lib/email-templates'
import { logAudit } from '@/lib/audit'

/**
 * Product Q&A, moderation first.
 *
 * A question is private until an admin has written an answer AND published it.
 * RUO: questions about dosing, administration or human use are not answered —
 * the ask form and the admin answer box show the same fixed notice.
 */

export const QA_RUO_NOTICE =
  'Our products are sold for laboratory research use only. We can answer questions about handling, storage, shipping, sizes and certificates of analysis — questions about dosing, administration or human use won’t be answered or published.'

export const QA_ADMIN_REMINDER =
  'Research use only: don’t give dosing, administration, human-use or health-benefit information. Handling, storage, shipping, sizes and CoA questions are fine. Reject anything else.'

export type PublicQuestion = { id: string; question: string; answer: string; name: string | null; answeredAt: Date | null }

/** Published Q&A for a product page (shared catalogue cache; invalidated on publish/unpublish/delete). */
export function getPublishedQuestions(productId: string): Promise<PublicQuestion[]> {
  return catalogCached(`qa:${productId}`, async () => {
    const rows = await prisma.productQuestion.findMany({
      where: { productId, status: 'PUBLISHED', answer: { not: null } },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: 50,
      select: { id: true, question: true, answer: true, name: true, answeredAt: true },
    })
    // First name only, never the email.
    return rows.map((r) => ({ ...r, answer: r.answer ?? '', name: r.name ? r.name.trim().split(/\s+/)[0].slice(0, 40) : null }))
  })
}

export class QuestionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function askQuestion(input: { productId: string; question: string; email: string; name?: string | null; userId?: string | null }) {
  const product = await prisma.product.findFirst({ where: { id: input.productId, status: 'ACTIVE' }, select: { id: true, name: true, slug: true } })
  if (!product) throw new QuestionError('Product not found.', 404)
  const q = await prisma.productQuestion.create({
    data: {
      productId: product.id,
      userId: input.userId ?? null,
      email: input.email.trim().toLowerCase(),
      name: input.name?.trim() || null,
      question: input.question.trim(),
    },
  })
  void notifyAdmin({
    key: 'admin.question_new',
    dedupeKey: q.id,
    inapp: {
      type: 'REVIEW_NEW',
      title: `New question on ${product.name}`,
      body: q.question.slice(0, 300),
      link: '/admin/questions',
      entityType: 'ProductQuestion',
      entityId: q.id,
    },
    email: () =>
      adminAlertEmail({
        subject: `New question on ${product.name}`,
        heading: 'A shopper asked a question',
        intro: q.question.slice(0, 600),
        rows: [
          ['Product', product.name],
          ['From', q.email],
        ],
        linkPath: '/admin/questions',
        linkLabel: 'Answer it',
      }),
  })
  return q
}

export type QuestionAction = 'save' | 'publish' | 'unpublish' | 'reject'

export async function moderateQuestion(
  id: string,
  action: QuestionAction,
  admin: { id: string; email: string | null },
  answerRaw?: string | null,
) {
  const q = await prisma.productQuestion.findUnique({ where: { id } })
  if (!q) throw new QuestionError('Question not found.', 404)
  const answer = answerRaw === undefined ? q.answer : answerRaw?.trim() || null
  const answerChanged = answerRaw !== undefined && answer !== q.answer

  let status: QuestionStatus = q.status
  if (action === 'publish') {
    if (!answer) throw new QuestionError('Write an answer before publishing.', 400)
    status = 'PUBLISHED'
  } else if (action === 'unpublish') status = 'PENDING'
  else if (action === 'reject') status = 'REJECTED'

  const updated = await prisma.productQuestion.update({
    where: { id },
    data: {
      answer,
      status,
      ...(answerChanged ? { answeredById: admin.id, answeredAt: answer ? new Date() : null } : {}),
      ...(action === 'publish' ? { publishedAt: q.publishedAt ?? new Date() } : {}),
    },
  })
  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: `question.${action}`,
    entityType: 'ProductQuestion',
    entityId: id,
    metadata: { productId: q.productId, from: q.status, to: status, answerChanged },
  })
  if (q.status === 'PUBLISHED' || status === 'PUBLISHED') revalidateCatalog()

  // The asker hears once, when the answer first goes public.
  if (action === 'publish') {
    const product = await prisma.product.findUnique({ where: { id: q.productId }, select: { name: true, slug: true } })
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'
    void notifyEmail({
      key: 'question.answered',
      dedupeKey: id,
      to: q.email,
      userId: q.userId,
      content: () =>
        adminMessage({
          subject: `Your question about ${product?.name ?? 'our product'} was answered`,
          recipientName: q.name,
          body: `You asked:\n${q.question}\n\nOur answer:\n${answer}\n\nSee it on the product page: ${appUrl}/products/${product?.slug ?? ''}`,
        }),
    })
  }
  return updated
}

export async function deleteQuestion(id: string, admin: { id: string; email: string | null }) {
  const q = await prisma.productQuestion.findUnique({ where: { id }, select: { id: true, status: true, productId: true } })
  if (!q) throw new QuestionError('Question not found.', 404)
  await prisma.productQuestion.delete({ where: { id } })
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'question.delete', entityType: 'ProductQuestion', entityId: id, metadata: { productId: q.productId } })
  if (q.status === 'PUBLISHED') revalidateCatalog()
}
