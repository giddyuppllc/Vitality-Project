import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { adminSession } from '@/lib/admin/session'
import { logAudit } from '@/lib/audit'
import { syncProductPrice } from '@/lib/product-price'
import { revalidateCatalog } from '@/lib/catalog-cache'

export const dynamic = 'force-dynamic'

/** POST — re-derive Product.price from the sizes for every product (logged in each price history). */
export async function POST() {
  const admin = await adminSession()
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const actor = { userId: admin.id, userEmail: admin.email }
  const ids = await prisma.product.findMany({ select: { id: true } })
  let fixed = 0
  for (const { id } of ids) {
    const c = await prisma.$transaction((tx) => syncProductPrice(id, tx, actor))
    if (c) fixed++
  }
  if (fixed) revalidateCatalog()
  await logAudit({ userId: admin.id, userEmail: admin.email, action: 'pricing.resync', entityType: 'Product', metadata: { fixed } })
  return NextResponse.json({ fixed })
}
