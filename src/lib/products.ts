import { prisma } from '@/lib/prisma'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { logAudit } from '@/lib/audit'
import { createAdminNotification } from '@/lib/notifications'
import { purgeProductCache } from '@/lib/cloudflare-purge'
import type { ProductStatus } from '@prisma/client'

interface ChangedBy {
  userId?: string | null
  userEmail?: string | null
  /** Free-text label for non-user mutations (e.g., 'seed:catalog', 'cron:sanity'). */
  source?: string
}

/** The AuditLog row every status change writes (shared with batched admin saves). */
export function productStatusAuditRow(
  existing: { id: string; slug: string; name: string; status: ProductStatus },
  newStatus: ProductStatus,
  by: ChangedBy = {},
) {
  return {
    userId: by.userId ?? undefined,
    userEmail: by.userEmail ?? undefined,
    action: 'product.status',
    entityType: 'Product',
    entityId: existing.id,
    metadata: JSON.stringify({ from: existing.status, to: newStatus, slug: existing.slug, name: existing.name, source: by.source ?? 'admin' }),
  }
}

/** ACTIVE → hidden on a storefront product: tell the admins (see setProductStatus). */
export async function notifyIfHidden(
  existing: { id: string; slug: string; name: string; status: ProductStatus },
  newStatus: ProductStatus,
  by: ChangedBy = {},
): Promise<void> {
  if (existing.status !== 'ACTIVE' || newStatus === 'ACTIVE' || existing.slug.startsWith('vitality-')) return
  await createAdminNotification({
    type: 'SYSTEM',
    title: `Product hidden from storefront: ${existing.name}`,
    body:
      `${existing.name} (slug "${existing.slug}") changed from ${existing.status} to ${newStatus}` +
      (by.source ? ` via ${by.source}` : '') +
      (by.userEmail ? ` by ${by.userEmail}` : '') +
      '. The product no longer appears in /products. Revert from /admin/products if unintended.',
    link: `/admin/products`,
    entityType: 'Product',
    entityId: existing.id,
  })
}

/**
 * Single source of truth for Product.status changes.
 *
 * Why: today (2026-05-18) Retatrutide was found at status=ARCHIVED with ZERO
 * AuditLog rows — meaning something flipped it outside the audited admin
 * PATCH endpoint. Centralizing every status mutation here means:
 *   1. Every change writes an AuditLog row with before + after + by.
 *   2. ACTIVE → ARCHIVED transitions on a non-internal product (i.e., one
 *      previously surfaced on the storefront) fire an AdminNotification
 *      so the admin sees the change in /admin/notifications immediately.
 *   3. Anyone re-reading the code can grep for `setProductStatus` and find
 *      every status mutation in one shot.
 *
 * Idempotent: no-op when the product is already at the desired status.
 *
 * Returns the updated Product. Throws if the product doesn't exist.
 */
export async function setProductStatus(
  productId: string,
  newStatus: ProductStatus,
  by: ChangedBy = {},
): Promise<{ id: string; status: ProductStatus; changed: boolean }> {
  const existing = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, slug: true, name: true, status: true },
  })
  if (!existing) throw new Error(`Product ${productId} not found`)

  // Idempotent fast path.
  if (existing.status === newStatus) {
    return { id: existing.id, status: existing.status, changed: false }
  }

  const updated = await prisma.product.update({
    where: { id: productId },
    data: { status: newStatus },
    select: { id: true, status: true },
  })
  revalidateCatalog()

  // Audit log — non-null userId means a human admin; source covers programmatic
  // callers (seed scripts, cron jobs, the membership-product upsert).
  await logAudit({
    userId: by.userId ?? null,
    userEmail: by.userEmail ?? null,
    action: 'product.status',
    entityType: 'Product',
    entityId: productId,
    metadata: {
      from: existing.status,
      to: newStatus,
      slug: existing.slug,
      name: existing.name,
      source: by.source ?? 'admin',
    },
  })

  // Cloudflare cache purge — fire-and-forget. Any status change to a
  // product means its detail page + the storefront listing should be
  // refreshed at the edge so visitors see the new state immediately.
  void purgeProductCache({ slug: existing.slug }).catch((err) =>
    console.error('[setProductStatus] cloudflare purge failed:', err),
  )

  // Surface ACTIVE → non-ACTIVE changes as an admin notification — those
  // are the silent ones that hide products from the storefront. Internal
  // placeholder products (slug starts with 'vitality-') are excluded.
  await notifyIfHidden(existing, newStatus, by)

  return { id: updated.id, status: updated.status, changed: true }
}

/**
 * setProductStatus for many products in a fixed number of round trips (one
 * read, one update, one audit insert, one notification insert) — the admin
 * bulk actions used to run ~4 queries per product one after another. Same
 * audit row and ACTIVE → hidden notification per product as the single path.
 */
export async function setProductStatuses(
  productIds: string[],
  newStatus: ProductStatus,
  by: ChangedBy = {},
): Promise<{ changed: number }> {
  const existing = await prisma.product.findMany({
    where: { id: { in: [...new Set(productIds)] } },
    select: { id: true, slug: true, name: true, status: true },
  })
  const moving = existing.filter((p) => p.status !== newStatus)
  if (!moving.length) return { changed: 0 }
  const hidden = moving.filter((p) => p.status === 'ACTIVE' && newStatus !== 'ACTIVE' && !p.slug.startsWith('vitality-'))
  await prisma.$transaction([
    prisma.product.updateMany({ where: { id: { in: moving.map((p) => p.id) } }, data: { status: newStatus } }),
    prisma.auditLog.createMany({ data: moving.map((p) => productStatusAuditRow(p, newStatus, by)) }),
    ...(hidden.length
      ? [
          prisma.adminNotification.createMany({
            data: hidden.map((p) => ({
              type: 'SYSTEM' as const,
              title: `Product hidden from storefront: ${p.name}`,
              body:
                `${p.name} (slug "${p.slug}") changed from ${p.status} to ${newStatus}` +
                (by.source ? ` via ${by.source}` : '') +
                (by.userEmail ? ` by ${by.userEmail}` : '') +
                '. The product no longer appears in /products. Revert from /admin/products if unintended.',
              link: '/admin/products',
              entityType: 'Product',
              entityId: p.id,
              readBy: [],
            })),
          }),
        ]
      : []),
  ])
  revalidateCatalog()
  for (const p of moving) {
    void purgeProductCache({ slug: p.slug }).catch((err) => console.error('[setProductStatuses] cloudflare purge failed:', err))
  }
  return { changed: moving.length }
}
