import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { slugify } from '@/lib/utils'

/**
 * Product categories, edited from /admin/categories.
 *
 * The store reads categories from the catalogue snapshot (lib/catalog) — the
 * Shop menu, the footer, /shop and /shop/[slug], /products?category=<slug> —
 * so every write here must be followed by revalidateCatalog().
 *
 * A category's slug is its address: /shop/<slug> and /products?category=<slug>.
 * There is no redirect table, so changing a slug breaks links to the old one
 * (bookmarks, search results, links written into page copy). The API refuses a
 * slug change unless the caller confirms it (`confirmSlugChange: true`); the
 * admin page shows the warning and asks first.
 */

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** A category's own picture: an upload from /api/admin/upload, or an https link. */
const imageField = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === '' || v.startsWith('/uploads/') || /^https:\/\/\S+$/i.test(v), 'The picture must be an upload or an https:// link')
  .nullish()

const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .max(120)
  .refine((v) => v === '' || SLUG_RE.test(v), 'The web address may use lowercase letters, numbers and single dashes only')

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Name the category').max(120),
  slug: slugField.optional(),
  description: z.string().trim().max(2000).nullish(),
  image: imageField,
  /** Store order: lower first, then by name. */
  sortOrder: z.number().int().min(-1000).max(1000).optional(),
  /** Hidden from the Shop menu, footer, filters and /shop (its page still opens by link). */
  hidden: z.boolean().optional(),
})

export const updateCategorySchema = z.object({
  name: z.string().trim().min(1, 'Name the category').max(120).optional(),
  slug: slugField.optional(),
  description: z.string().trim().max(2000).nullish(),
  image: imageField,
  sortOrder: z.number().int().min(-1000).max(1000).optional(),
  hidden: z.boolean().optional(),
  confirmSlugChange: z.boolean().optional(),
})

export type CategoryError = { status: number; error: string; code?: string; productCount?: number }

/** Another category already using this name or slug (case-insensitive), or null. */
async function clash(name: string | undefined, slug: string | undefined, exceptId?: string): Promise<CategoryError | null> {
  const not = exceptId ? { NOT: { id: exceptId } } : {}
  if (name) {
    const n = await prisma.category.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, ...not }, select: { id: true } })
    if (n) return { status: 409, code: 'name-taken', error: `A category named "${name}" already exists.` }
  }
  if (slug) {
    const s = await prisma.category.findFirst({ where: { slug, ...not }, select: { name: true } })
    if (s) return { status: 409, code: 'slug-taken', error: `The web address "${slug}" is already used by "${s.name}".` }
  }
  return null
}

/** Admin list: every category with how many products (any status) use it. */
export async function listCategoriesWithCounts() {
  const rows = await prisma.category.findMany({
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      image: true,
      sortOrder: true,
      hidden: true,
      _count: { select: { products: true, children: true } },
    },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  })
  return rows.map(({ _count, ...c }) => ({ ...c, productCount: _count.products, childCount: _count.children }))
}

export async function createCategory(input: z.infer<typeof createCategorySchema>) {
  const name = input.name
  const slug = input.slug || slugify(name).replace(/_/g, '-').replace(/^-+|-+$/g, '')
  if (!slug || !SLUG_RE.test(slug)) {
    return { error: { status: 400, code: 'slug-invalid', error: 'Give the category a web address (letters, numbers and dashes).' } as CategoryError }
  }
  const taken = await clash(name, slug)
  if (taken) return { error: taken }
  const row = await prisma.category.create({
    data: { name, slug, description: input.description || null, image: input.image || null, sortOrder: input.sortOrder ?? 0, hidden: input.hidden ?? false },
  })
  return { row }
}

export async function updateCategory(id: string, input: z.infer<typeof updateCategorySchema>) {
  const before = await prisma.category.findUnique({ where: { id } })
  if (!before) return { error: { status: 404, error: 'Category not found' } as CategoryError }

  const data: { name?: string; slug?: string; description?: string | null; image?: string | null; sortOrder?: number; hidden?: boolean } = {}
  if (input.sortOrder !== undefined && input.sortOrder !== before.sortOrder) data.sortOrder = input.sortOrder
  if (input.hidden !== undefined && input.hidden !== before.hidden) data.hidden = input.hidden
  if (input.name !== undefined && input.name !== before.name) data.name = input.name
  if (input.slug !== undefined && input.slug !== '' && input.slug !== before.slug) data.slug = input.slug
  if (input.description !== undefined && (input.description || null) !== before.description) data.description = input.description || null
  if (input.image !== undefined && (input.image || null) !== before.image) data.image = input.image || null

  if (data.slug && !input.confirmSlugChange) {
    return {
      error: {
        status: 409,
        code: 'slug-change',
        error: `Changing the web address breaks links to /shop/${before.slug} and /products?category=${before.slug}. Confirm to change it.`,
      } as CategoryError,
    }
  }
  const taken = await clash(data.name, data.slug, id)
  if (taken) return { error: taken }

  const changes: Record<string, { from: unknown; to: unknown }> = {}
  for (const k of Object.keys(data) as (keyof typeof data)[]) changes[k] = { from: before[k], to: data[k] }
  if (!Object.keys(data).length) return { row: before, changes }
  const row = await prisma.category.update({ where: { id }, data })
  return { row, changes }
}

/** Deletes a category only when nothing uses it. */
export async function deleteCategory(id: string) {
  const row = await prisma.category.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, _count: { select: { products: true, children: true } } },
  })
  if (!row) return { error: { status: 404, error: 'Category not found' } as CategoryError }
  const n = row._count.products
  if (n > 0) {
    return {
      error: {
        status: 409,
        code: 'in-use',
        productCount: n,
        error: `${n} product${n === 1 ? '' : 's'} still use "${row.name}". Move them to another category first.`,
      } as CategoryError,
    }
  }
  if (row._count.children > 0) {
    return { error: { status: 409, code: 'has-children', error: `"${row.name}" has sub-categories. Move or delete those first.` } as CategoryError }
  }
  // One statement, still conditional on "nothing uses it": a product moved in
  // after the check above would otherwise be silently un-categorised.
  const gone = await prisma.category.deleteMany({ where: { id, products: { none: {} }, children: { none: {} } } })
  if (gone.count === 0) return { error: { status: 409, code: 'in-use', error: `"${row.name}" was just given a product. Reload and try again.` } as CategoryError }
  return { row: { id: row.id, name: row.name, slug: row.slug } }
}
