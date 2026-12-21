import { requireAdminPage } from '@/lib/vip/page-gate'
import { listCategoriesWithCounts } from '@/lib/admin/categories'
import { CategoriesManager } from '@/components/admin/categories-manager'

export const dynamic = 'force-dynamic'

/**
 * Product categories: the Shop menu, the footer's Shop column, /shop and
 * /shop/<slug> all read this list, so a change here shows on the store at once.
 */
export default async function AdminCategoriesPage() {
  await requireAdminPage()
  const categories = await listCategoriesWithCounts()
  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Categories</h1>
        <p className="text-white/40 mt-1">
          {categories.length} total · the store&apos;s Shop menu, footer and /shop pages list every category that has an active product.
        </p>
      </div>
      <CategoriesManager categories={categories} />
    </div>
  )
}
