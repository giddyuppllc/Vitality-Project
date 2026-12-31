import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { zodMessage } from '@/lib/zod-message'
import { createCategory, createCategorySchema, listCategoriesWithCounts } from '@/lib/admin/categories'

export const dynamic = 'force-dynamic'

async function admin() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') return null
  return session
}

/**
 * GET /api/admin/categories — the product forms' Category picker
 * ({ id, name, slug }); `?counts=1` adds description, image and product counts
 * for /admin/categories.
 */
export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (req.nextUrl.searchParams.get('counts') === '1') return NextResponse.json(await listCategoriesWithCounts())
  const categories = await prisma.category.findMany({
    select: { id: true, name: true, slug: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  })
  return NextResponse.json(categories)
}

/** POST /api/admin/categories — create a category ({ name, slug?, description?, image? }). */
export async function POST(req: NextRequest) {
  const session = await admin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = createCategorySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  try {
    const r = await createCategory(parsed.data)
    if ('error' in r && r.error) return NextResponse.json(r.error, { status: r.error.status })
    const row = r.row!
    revalidateCatalog()
    await logAudit({
      userId: session.user.id,
      userEmail: session.user.email,
      action: 'category.create',
      entityType: 'Category',
      entityId: row.id,
      metadata: { name: row.name, slug: row.slug },
    })
    return NextResponse.json(row, { status: 201 })
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ status: 409, code: 'taken', error: 'That name or web address is already used by another category.' }, { status: 409 })
    }
    console.error('[admin/categories] create', err)
    return NextResponse.json({ error: 'Could not create the category' }, { status: 500 })
  }
}
