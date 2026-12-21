import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { revalidateCatalog } from '@/lib/catalog-cache'
import { zodMessage } from '@/lib/zod-message'
import { deleteCategory, updateCategory, updateCategorySchema } from '@/lib/admin/categories'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

async function admin() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || session.user.role !== 'ADMIN') return null
  return session
}

/**
 * PATCH /api/admin/categories/[id] — rename, change the web address (needs
 * `confirmSlugChange: true`: old links stop working), description, picture.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = await admin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const parsed = updateCategorySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 })
  try {
    const r = await updateCategory(id, parsed.data)
    if ('error' in r && r.error) return NextResponse.json(r.error, { status: r.error.status })
    const changes = r.changes ?? {}
    if (Object.keys(changes).length) {
      revalidateCatalog()
      await logAudit({
        userId: session.user.id,
        userEmail: session.user.email,
        action: 'category.update',
        entityType: 'Category',
        entityId: id,
        metadata: { changes },
      })
    }
    return NextResponse.json(r.row)
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ status: 409, code: 'taken', error: 'That name or web address is already used by another category.' }, { status: 409 })
    }
    console.error('[admin/categories] update', err)
    return NextResponse.json({ error: 'Could not save the category' }, { status: 500 })
  }
}

/** DELETE /api/admin/categories/[id] — only when no product (or sub-category) uses it. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const session = await admin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const r = await deleteCategory(id)
  if ('error' in r && r.error) return NextResponse.json(r.error, { status: r.error.status })
  revalidateCatalog()
  await logAudit({
    userId: session.user.id,
    userEmail: session.user.email,
    action: 'category.delete',
    entityType: 'Category',
    entityId: id,
    metadata: r.row,
  })
  return NextResponse.json({ ok: true })
}
