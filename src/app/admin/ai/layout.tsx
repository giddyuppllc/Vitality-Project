import { BrainCircuit } from 'lucide-react'
import { AiAdminTabs } from '@/components/admin/ai/ai-admin-forms'

// Access: src/app/admin/layout.tsx requires a staff role, every page below
// calls requireAdminPage(), and every /api/admin/ai/* handler re-checks ADMIN.
export default function AdminAiLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <BrainCircuit className="h-6 w-6 text-brand-400" />
          AI tools
        </h1>
        <p className="mt-1 max-w-3xl text-white/40">
          The language model behind the store chat and the Clubhouse member assistant: which provider and model, the assistants’ prompts, who can use them, monthly token allowances, and usage.
        </p>
      </div>
      <AiAdminTabs />
      {children}
    </div>
  )
}
