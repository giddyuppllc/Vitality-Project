'use client'

import { useEffect, useState } from 'react'
import { adminRequest, requestReauth } from '@/components/admin/save-guard'

const NEW = '__new__'

/**
 * The product forms' Category picker. Loads the list itself and offers
 * "Add a new category…", which creates one (POST /api/admin/categories) and
 * selects it. Description, picture and web address are edited later on
 * /admin/categories.
 */
export function CategorySelect({
  value,
  onChange,
  className,
}: {
  value: string
  onChange: (id: string) => void
  className?: string
}) {
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    fetch('/api/admin/categories')
      .then((r) => (r.ok ? r.json() : []))
      .then((c) => setCategories(Array.isArray(c) ? c : []))
      .catch(() => setCategories([]))
  }, [])

  const addNew = async () => {
    const name = window.prompt('Name of the new category')?.trim()
    if (!name) return
    setBusy(true)
    setError('')
    const r = await adminRequest<{ id?: string; name?: string; error?: string }>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    setBusy(false)
    if (r.authLost) requestReauth()
    if (!r.ok || !r.data.id) {
      setError(r.data.error ?? 'Could not create the category')
      return
    }
    const row = { id: r.data.id, name: r.data.name ?? name }
    setCategories((cs) => [...cs, row].sort((a, b) => a.name.localeCompare(b.name)))
    onChange(row.id)
  }

  return (
    <div>
      <select
        value={value}
        disabled={busy}
        onChange={(e) => (e.target.value === NEW ? void addNew() : onChange(e.target.value))}
        className={className}
      >
        <option value="">No category</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
        <option value={NEW}>+ Add a new category…</option>
      </select>
      {error && <p className="mt-1.5 text-xs text-red-400">{error}</p>}
    </div>
  )
}
