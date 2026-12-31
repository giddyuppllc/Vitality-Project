import { AdminSubTabs } from '@/components/admin/vip/sub-tabs'

export default function KnowledgeAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <AdminSubTabs
        label="Knowledge"
        tabs={[
          { href: '/admin/vip/knowledge', label: 'Product synopses', exact: true },
          { href: '/admin/vip/knowledge/topics', label: 'Research topics' },
          { href: '/admin/vip/knowledge/videos', label: 'Videos' },
        ]}
      />
      {children}
    </div>
  )
}
