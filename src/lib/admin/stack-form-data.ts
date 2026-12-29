import { prisma } from '@/lib/prisma'
import type { StackFormProduct } from '@/components/admin/stack-form'

/** Products for the stack form's picker: names, status, sizes and retail prices only (never cost). */
export async function stackFormProducts(): Promise<StackFormProduct[]> {
  const rows = await prisma.product.findMany({
    where: { status: { not: 'ARCHIVED' } },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      status: true,
      category: { select: { name: true } },
      variants: { orderBy: { price: 'asc' }, select: { id: true, name: true, price: true } },
    },
  })
  return rows.map((p) => ({ id: p.id, name: p.name, status: p.status, category: p.category?.name ?? null, variants: p.variants }))
}
