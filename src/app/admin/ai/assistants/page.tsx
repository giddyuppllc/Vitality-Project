import { requireAdminPage } from '@/lib/vip/page-gate'
import { ASSISTANT_DEFAULTS, getAssistant } from '@/lib/ai/config'
import { getTierLabels } from '@/lib/tier-benefits'
import { AssistantForm } from '@/components/admin/ai/ai-admin-forms'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'AI tools — Assistants' }

export default async function AiAssistantsPage() {
  await requireAdminPage()
  const [store, club, labels] = await Promise.all([getAssistant('store'), getAssistant('clubhouse'), getTierLabels()])
  return (
    <div className="space-y-6">
      <AssistantForm initial={club} tierLabels={labels} defaultPrompt={ASSISTANT_DEFAULTS.clubhouse.systemPrompt} />
      <AssistantForm initial={store} tierLabels={labels} defaultPrompt={ASSISTANT_DEFAULTS.store.systemPrompt} />
    </div>
  )
}
