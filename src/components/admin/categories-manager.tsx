'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Eye, EyeOff, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ImageUpload } from '@/components/admin/image-upload'
import { adminRequest, requestReauth } from '@/components/admin/save-guard'
import { slugify } from '@/lib/utils'

export interface AdminCategory {
  id: string
  name: string
  slug: string
  description: string | null
  image: string | null
  productCount: number
  childCount: number
  sortOrder?: number
  hidden?: boolean
}

const toSlug = (s: string) => slugify(s).replace(/_/g, '-').replace(/^-+|-+$/g, '')

interface Draft {
  name: string
  slug: string
  description: string
  image: string | null
}

function CategoryForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: Draft
  submitLabel: string
  onSubmit: (d: Draft) => Promise<string | null>
  onCancel?: () => void
}) {
  const [d, setD] = useState<Draft>(initial)
  // A new category's web address follows its name until typed over.
  const [slugTouched, setSlugTouched] = useState(initial.slug !== '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    const err = await onSubmit(d)
    setSaving(false)
    if (err) setError(err)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Input
        label="Name"
        value={d.name}
        required
        maxLength={120}
        onChange={(e) => {
          const name = e.target.value
          setD((x) => ({ ...x, name, slug: slugTouched ? x.slug : toSlug(name) }))
        }}
      />
      <Input
        label="Web address"
        value={d.slug}
        maxLength={120}
        hint={d.slug ? `/shop/${d.slug}` : 'Made from the name'}
        onChange={(e) => {
          setSlugTouched(true)
          setD((x) => ({ ...x, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') }))
        }}
      />
      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-white/70">Description</label>
        <textarea
          value={d.description}
          maxLength={2000}
          rows={3}
          onChange={(e) => setD((x) => ({ ...x, description: e.target.value }))}
          className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
        />
        <p className="text-xs text-white/40">Shown under the category&apos;s name on the /shop page.</p>
      </div>
      <ImageUpload label="Picture" value={d.image} onChange={(url) => setD((x) => ({ ...x, image: url }))} />
      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={saving} disabled={!d.name.trim()}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}

export function CategoriesManager({ categories }: { categories: AdminCategory[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState<string | null>(null)
  const [formKey, setFormKey] = useState(0)
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  const create = async (d: Draft): Promise<string | null> => {
    const r = await adminRequest<{ error?: string }>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ name: d.name, slug: d.slug, description: d.description, image: d.image }),
    })
    if (r.authLost) requestReauth()
    if (!r.ok) return r.data.error ?? 'Could not create the category'
    setFormKey((k) => k + 1)
    router.refresh()
    return null
  }

  const update = async (c: AdminCategory, d: Draft): Promise<string | null> => {
    const slugChanged = d.slug.trim() !== '' && d.slug.trim() !== c.slug
    if (
      slugChanged &&
      !window.confirm(
        `Change the web address from /shop/${c.slug} to /shop/${d.slug.trim()}?\n\n` +
          `Links to the old address (bookmarks, search results, links in emails or page copy, and /products?category=${c.slug}) will stop working.`,
      )
    ) {
      return 'Web address not changed.'
    }
    const r = await adminRequest<{ error?: string }>(`/api/admin/categories/${c.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: d.name,
        slug: d.slug,
        description: d.description,
        image: d.image,
        confirmSlugChange: slugChanged,
      }),
    })
    if (r.authLost) requestReauth()
    if (!r.ok) return r.data.error ?? 'Could not save the category'
    setEditing(null)
    router.refresh()
    return null
  }

  const [ordering, setOrdering] = useState(false)
  /** Move a category up/down: the list is renumbered 10, 20, 30… and only changed rows are saved. */
  const moveRow = async (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= categories.length) return
    const next = [...categories]
    ;[next[i], next[j]] = [next[j], next[i]]
    setOrdering(true)
    setRowError(null)
    for (const [idx, c] of next.entries()) {
      const want = (idx + 1) * 10
      if (c.sortOrder === want) continue
      const r = await adminRequest<{ error?: string }>(`/api/admin/categories/${c.id}`, { method: 'PATCH', body: JSON.stringify({ sortOrder: want }) })
      if (r.authLost) requestReauth()
      if (!r.ok) {
        setRowError({ id: c.id, message: r.data.error ?? 'Could not save the order' })
        break
      }
    }
    setOrdering(false)
    router.refresh()
  }
  const toggleHidden = async (c: AdminCategory) => {
    setRowError(null)
    const r = await adminRequest<{ error?: string }>(`/api/admin/categories/${c.id}`, { method: 'PATCH', body: JSON.stringify({ hidden: !c.hidden }) })
    if (r.authLost) requestReauth()
    if (!r.ok) return setRowError({ id: c.id, message: r.data.error ?? 'Could not save' })
    router.refresh()
  }

  const remove = async (c: AdminCategory) => {
    if (!window.confirm(`Delete the category "${c.name}"? This cannot be undone.`)) return
    setDeleting(c.id)
    setRowError(null)
    const r = await adminRequest<{ error?: string }>(`/api/admin/categories/${c.id}`, { method: 'DELETE' })
    setDeleting(null)
    if (r.authLost) requestReauth()
    if (!r.ok) {
      setRowError({ id: c.id, message: r.data.error ?? 'Could not delete the category' })
      return
    }
    router.refresh()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <div className="glass rounded-2xl p-5">
        {categories.length === 0 ? (
          <p className="text-sm text-white/40">No categories yet. Add the first one with the form.</p>
        ) : (
          <ul className="space-y-2">
            {categories.map((c, i) => {
              const inUse = c.productCount > 0
              return (
                <li key={c.id} className={`rounded-xl p-3 ${c.hidden ? 'bg-white/[0.015] opacity-70' : 'bg-white/[0.03]'}`} data-testid={`category-row-${c.slug}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      {c.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.image} alt="" className="h-10 w-10 rounded-lg object-cover border border-white/10" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {c.name}
                          {c.hidden && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-white/60">Hidden</span>}
                        </p>
                        <p className="text-xs text-white/40">
                          <Link href={`/shop/${c.slug}`} target="_blank" className="hover:text-white/70 inline-flex items-center gap-1">
                            /shop/{c.slug} <ExternalLink className="w-3 h-3" />
                          </Link>{' '}
                          · {c.productCount} product{c.productCount === 1 ? '' : 's'}
                          {c.childCount > 0 ? ` · ${c.childCount} sub-categor${c.childCount === 1 ? 'y' : 'ies'}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="ghost" disabled={i === 0 || ordering} onClick={() => moveRow(i, -1)} aria-label={`Move ${c.name} up`}>
                        <ArrowUp className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" disabled={i === categories.length - 1 || ordering} onClick={() => moveRow(i, 1)} aria-label={`Move ${c.name} down`}>
                        <ArrowDown className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => toggleHidden(c)} title={c.hidden ? 'Show in the store menus again' : 'Hide from the Shop menu, footer, filters and /shop (its page still opens by link)'}>
                        {c.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        {c.hidden ? 'Show' : 'Hide'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditing(editing === c.id ? null : c.id)}
                      >
                        {editing === c.id ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                        {editing === c.id ? 'Close' : 'Edit'}
                      </Button>
                      {inUse || c.childCount > 0 ? (
                        <span
                          className="px-3 py-1.5 text-xs text-white/40 rounded-lg border border-white/10"
                          title="A category can only be deleted when nothing uses it"
                        >
                          {inUse
                            ? `Move ${c.productCount} product${c.productCount === 1 ? '' : 's'} first`
                            : 'Move sub-categories first'}
                        </span>
                      ) : (
                        <Button size="sm" variant="danger" loading={deleting === c.id} onClick={() => remove(c)}>
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </Button>
                      )}
                    </div>
                  </div>
                  {rowError?.id === c.id && <p className="mt-2 text-sm text-red-400">{rowError.message}</p>}
                  {editing === c.id && (
                    <div className="mt-4 border-t border-white/10 pt-4">
                      <CategoryForm
                        initial={{ name: c.name, slug: c.slug, description: c.description ?? '', image: c.image }}
                        submitLabel="Save changes"
                        onSubmit={(d) => update(c, d)}
                        onCancel={() => setEditing(null)}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <div className="glass rounded-2xl p-5 h-fit">
        <h2 className="mb-4 font-semibold flex items-center gap-2">
          <Plus className="w-4 h-4" /> Add a category
        </h2>
        <CategoryForm
          key={formKey}
          initial={{ name: '', slug: '', description: '', image: null }}
          submitLabel="Add category"
          onSubmit={create}
        />
        <p className="mt-4 text-xs text-white/40">
          A new category appears in the store&apos;s Shop menu once a product in it is active. Assign products from each product&apos;s edit page.
          The arrows set the order categories appear in across the store; Hide keeps a category out of the menus and /shop.
        </p>
      </div>
    </div>
  )
}
