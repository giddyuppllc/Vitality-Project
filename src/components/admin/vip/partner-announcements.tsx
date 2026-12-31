/** Announcement history rows (partner page + all-partners history). */
export function AnnouncementTable({
  rows,
  showPartner,
}: {
  rows: { id: string; title: string; createdAt: Date; by: string; levels: string; status: string; recipients: number; inAppSent: number; emailSent: number; emailSkipped: number; sendEmail: boolean; emailNote: string | null; partnerName?: string }[]
  showPartner?: boolean
}) {
  return (
    <table className="w-full min-w-[560px] text-xs">
      <thead>
        <tr className="text-left uppercase tracking-wider text-white/40">
          <th className="py-2">When</th>
          {showPartner && <th>Partner</th>}
          <th>Title</th>
          <th>Levels</th>
          <th>By</th>
          <th>Members</th>
          <th>In-app</th>
          <th>Email</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-white/5">
        {rows.map((a) => (
          <tr key={a.id}>
            <td className="py-1.5">{a.createdAt.toLocaleString('en-US')}</td>
            {showPartner && <td>{a.partnerName}</td>}
            <td>{a.title}{a.status !== 'DONE' ? ' (sending)' : ''}</td>
            <td>{a.levels}</td>
            <td className="text-white/50">{a.by}</td>
            <td>{a.recipients}</td>
            <td>{a.inAppSent}</td>
            <td title={a.emailNote ?? undefined}>{a.sendEmail ? `${a.emailSent} sent${a.emailSkipped ? ` · ${a.emailSkipped} skipped` : ''}` : 'not sent'}{a.emailNote && a.sendEmail ? ' (switched off)' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
