import { requireAdminPage } from '@/lib/vip/page-gate'
import { getFilterTerms } from '@/lib/vip/filters'
import { FilterLists } from '@/components/admin/vip/filter-forms'

export const dynamic = 'force-dynamic'

/** The team's own block / review terms for the content filter. */
export default async function AdminVipFiltersPage() {
  await requireAdminPage()
  return <FilterLists initial={await getFilterTerms()} />
}
