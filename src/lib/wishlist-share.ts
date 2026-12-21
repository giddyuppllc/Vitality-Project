import { randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { getTilesByIds, type TileProduct } from '@/lib/catalog'

/**
 * Wishlist share links. A shopper makes one link (a random 32-character
 * token); anyone with it sees a read-only list of the products on their
 * wishlist that are still on sale — public product data only (lib/catalog
 * tiles), and the owner's FIRST name at most. Never their email, account id
 * or anything else. Revoking deletes the row, so the link stops working at
 * once; making a new link replaces the old one.
 */
export const sharePath = (token: string) => `/wishlist/shared/${token}`

export function newShareToken(): string {
  return randomBytes(24).toString('base64url')
}

/** "Jane" from "Jane Q. Doe"; null when there's no usable name (never the email). */
export function firstNameOnly(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}'-]/gu, '')
  return first ? first.slice(0, 40) : null
}

export interface SharedWishlist {
  ownerFirstName: string | null
  products: TileProduct[]
}

export async function getSharedWishlist(token: string): Promise<SharedWishlist | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null
  const share = await prisma.wishlistShare.findUnique({ where: { token } })
  if (!share) return null
  const [user, items] = await Promise.all([
    prisma.user.findUnique({ where: { id: share.userId }, select: { name: true } }),
    prisma.wishlistItem.findMany({ where: { userId: share.userId }, select: { productId: true }, orderBy: { createdAt: 'desc' } }),
  ])
  if (!user) return null
  return {
    ownerFirstName: firstNameOnly(user.name),
    products: await getTilesByIds(items.map((i) => i.productId)),
  }
}
