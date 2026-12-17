'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Pencil, Trash2 } from 'lucide-react'

export function CoaRowActions({ id }: { id: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  const handleDelete = async () => {
    if (!confirm('Delete this CoA record? The PDF file will be removed.')) return
    setBusy(true)
    const res = await fetch(`/api/admin/coa/${id}`, { method: 'DELETE' })
    if (res.ok) router.refresh()
    else {
      const d = await res.json().catch(() => ({}))
      alert(d.error ?? 'Delete failed')
      setBusy(false)
    }
  }

  // 44px targets: this list is used from a phone.
  return (
    <>
      <Link
        href={`/admin/coa/${id}/edit`}
        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg text-xs text-white/70 bg-white/[0.05] hover:bg-white/10 hover:text-white transition-colors"
      >
        <Pencil className="w-4 h-4" /> Edit
      </Link>
      <button
        onClick={handleDelete}
        disabled={busy}
        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40"
        aria-label="Delete CoA"
        title="Delete CoA"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </>
  )
}
