import { requireAdminPage } from '@/lib/vip/page-gate'
import { getProviderRow, providerView } from '@/lib/ai/config'
import { ProviderForm } from '@/components/admin/ai/ai-admin-forms'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'AI tools — Provider' }

export default async function AiProviderPage() {
  await requireAdminPage()
  // providerView never includes the key — only whether it is set and its last four characters.
  const view = providerView(await getProviderRow())
  return <ProviderForm initial={view} />
}
