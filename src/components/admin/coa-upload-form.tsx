'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, Camera, ExternalLink, FileText, Upload } from 'lucide-react'

interface ProductOption {
  name: string
  slug: string
}

/** The editable fields of an existing certificate (dates as YYYY-MM-DD). */
export interface CoaRecordInput {
  id: string
  productName: string
  productSlug: string | null
  variant: string | null
  lotNumber: string
  purity: string | null
  testingLab: string | null
  testDate: string | null
  expiryDate: string | null
  notes: string | null
  documentUrl: string
  fileName: string | null
}

// 16px text on phones: iOS zooms the page into any smaller input on focus.
const INPUT =
  'w-full px-3 py-2.5 rounded-lg bg-white/[0.04] border border-white/10 text-base sm:text-sm text-white placeholder:text-white/25 focus:outline-none focus:border-brand-400 focus:bg-white/[0.06]'
const LABEL = 'text-xs text-white/60 mb-1 block'

/**
 * Upload a new certificate, or edit one (`record` given). Works from a phone:
 * "Take photo" opens the camera, "Choose file" the photo library / Files.
 */
export function CoaUploadForm({ products, record }: { products: ProductOption[]; record?: CoaRecordInput }) {
  const router = useRouter()
  const pickRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const editing = Boolean(record)

  const [productName, setProductName] = useState(record?.productName ?? '')
  const [productSlug, setProductSlug] = useState(record?.productSlug ?? '')
  const [variant, setVariant] = useState(record?.variant ?? '')
  const [lotNumber, setLotNumber] = useState(record?.lotNumber ?? '')
  const [purity, setPurity] = useState(record?.purity ?? '')
  const [testingLab, setTestingLab] = useState(record?.testingLab ?? '')
  const [testDate, setTestDate] = useState(record?.testDate ?? '')
  const [expiryDate, setExpiryDate] = useState(record?.expiryDate ?? '')
  const [notes, setNotes] = useState(record?.notes ?? '')
  const [externalUrl, setExternalUrl] = useState(
    record && !record.documentUrl.startsWith('/coa/') ? record.documentUrl : '',
  )
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const pickFile = (f: File | null) => {
    setFile(f)
    if (preview) URL.revokeObjectURL(preview)
    setPreview(f && f.type.startsWith('image/') ? URL.createObjectURL(f) : null)
  }

  // Picking the product page also fills the name when it's still empty.
  const chooseProduct = (slug: string) => {
    setProductSlug(slug)
    const p = products.find((x) => x.slug === slug)
    if (p && !productName.trim()) setProductName(p.name)
  }
  // Typing a name that matches a product links it.
  const typeName = (val: string) => {
    setProductName(val)
    const match = products.find((p) => p.name.toLowerCase() === val.trim().toLowerCase())
    if (match) setProductSlug(match.slug)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!productName.trim() || !lotNumber.trim()) {
      setError('Peptide name and lot number are required')
      return
    }
    if (!editing && !file && !externalUrl.trim()) {
      setError('Add the certificate: take a photo, choose a file, or paste a link')
      return
    }

    setSubmitting(true)
    const fd = new FormData()
    const set = (k: string, v: string) => fd.append(k, v.trim())
    set('productName', productName)
    set('lotNumber', lotNumber)
    // On edit every field is sent so clearing one saves; on create, only filled ones.
    const optional: Array<[string, string]> = [
      ['productSlug', productSlug],
      ['variant', variant],
      ['purity', purity],
      ['testingLab', testingLab],
      ['testDate', testDate],
      ['expiryDate', expiryDate],
      ['notes', notes],
    ]
    for (const [k, v] of optional) if (editing || v.trim()) set(k, v)
    if (externalUrl.trim()) set('documentUrl', externalUrl)
    if (file) fd.append('file', file)

    const res = await fetch(editing ? `/api/admin/coa/${record!.id}` : '/api/admin/coa', {
      method: editing ? 'PATCH' : 'POST',
      body: fd,
    })
    if (res.ok) {
      router.push('/admin/coa')
      router.refresh()
    } else {
      const d = await res.json().catch(() => ({}))
      setError(d.error ?? (editing ? 'Save failed' : 'Upload failed'))
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 max-w-2xl pb-24 sm:pb-0">
      {error && (
        <div role="alert" className="glass rounded-xl px-4 py-3 border border-red-500/30 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <p className="text-sm text-red-300">{error}</p>
        </div>
      )}

      <div className="glass rounded-2xl p-4 sm:p-6 space-y-4">
        <h3 className="text-sm uppercase tracking-widest text-brand-300/70 font-semibold">Certificate</h3>

        {(preview || (editing && !file)) && (
          <div className="rounded-xl overflow-hidden border border-white/10 bg-black/30">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Selected certificate" className="w-full max-h-80 object-contain" />
            ) : (
              <a
                href={record!.documentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-4 py-3 text-sm text-brand-300 hover:text-white"
              >
                <FileText className="w-4 h-4" /> Current document{record!.fileName ? `: ${record!.fileName}` : ''}
              </a>
            )}
          </div>
        )}
        {file && !preview && (
          <p className="text-sm text-white">
            {file.name} <span className="text-white/40">· {(file.size / 1024 / 1024).toFixed(2)} MB</span>
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="min-h-[52px] rounded-xl border border-white/15 hover:border-brand-400/50 hover:bg-white/[0.03] flex items-center justify-center gap-2 text-sm font-medium text-white/80"
          >
            <Camera className="w-5 h-5" /> Take photo
          </button>
          <button
            type="button"
            onClick={() => pickRef.current?.click()}
            className="min-h-[52px] rounded-xl border border-white/15 hover:border-brand-400/50 hover:bg-white/[0.03] flex items-center justify-center gap-2 text-sm font-medium text-white/80"
          >
            <Upload className="w-5 h-5" /> Choose file
          </button>
        </div>
        <p className="text-xs text-white/40">
          PDF or photo (JPG, PNG, WebP), up to 25 MB.{editing ? ' A new one replaces the current document.' : ''}
        </p>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
          className="hidden"
          data-testid="coa-camera"
        />
        <input
          ref={pickRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
          className="hidden"
          data-testid="coa-file"
        />

        <details className="group" open={Boolean(externalUrl)}>
          <summary className="cursor-pointer text-xs text-white/50 hover:text-white/80 flex items-center gap-1">
            <ExternalLink className="w-3 h-3" /> Or paste a link to the certificate
          </summary>
          <input
            type="url"
            value={externalUrl}
            onChange={(e) => setExternalUrl(e.target.value)}
            placeholder="https://..."
            className={`${INPUT} mt-2`}
          />
        </details>
      </div>

      <div className="glass rounded-2xl p-4 sm:p-6 space-y-4">
        <h3 className="text-sm uppercase tracking-widest text-brand-300/70 font-semibold">Peptide</h3>

        <div>
          <label htmlFor="coa-product" className={LABEL}>Show on product page</label>
          <select
            id="coa-product"
            value={productSlug}
            onChange={(e) => chooseProduct(e.target.value)}
            className={INPUT}
          >
            <option value="">Not on a product page (library only)</option>
            {products.map((p) => (
              <option key={p.slug} value={p.slug}>{p.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="coa-name" className={LABEL}>Peptide name (as on the certificate) *</label>
          <input
            id="coa-name"
            type="text"
            list="product-list"
            value={productName}
            onChange={(e) => typeName(e.target.value)}
            placeholder="e.g. BPC-157, Retatrutide, NAD+"
            className={INPUT}
            required
          />
          <datalist id="product-list">
            {products.map((p) => (
              <option key={p.slug} value={p.name} />
            ))}
          </datalist>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="coa-variant" className={LABEL}>Strength</label>
            <input id="coa-variant" type="text" value={variant} onChange={(e) => setVariant(e.target.value)} placeholder="e.g. 10mg" className={INPUT} />
          </div>
          <div>
            <label htmlFor="coa-lot" className={LABEL}>Lot number *</label>
            <input
              id="coa-lot"
              type="text"
              value={lotNumber}
              onChange={(e) => setLotNumber(e.target.value)}
              placeholder="As printed on the certificate"
              autoCapitalize="characters"
              autoCorrect="off"
              className={`${INPUT} font-mono`}
              required
            />
          </div>
        </div>
      </div>

      <div className="glass rounded-2xl p-4 sm:p-6 space-y-4">
        <h3 className="text-sm uppercase tracking-widest text-brand-300/70 font-semibold">Lab details</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="coa-purity" className={LABEL}>Purity</label>
            <input id="coa-purity" type="text" inputMode="decimal" value={purity} onChange={(e) => setPurity(e.target.value)} placeholder="e.g. 99.2%" className={INPUT} />
          </div>
          <div>
            <label htmlFor="coa-lab" className={LABEL}>Testing lab</label>
            <input id="coa-lab" type="text" value={testingLab} onChange={(e) => setTestingLab(e.target.value)} placeholder="Lab name" className={INPUT} />
          </div>
          <div>
            <label htmlFor="coa-tested" className={LABEL}>Test date</label>
            <input id="coa-tested" type="date" value={testDate} onChange={(e) => setTestDate(e.target.value)} className={INPUT} />
          </div>
          <div>
            <label htmlFor="coa-expiry" className={LABEL}>Expiry date</label>
            <input id="coa-expiry" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className={INPUT} />
          </div>
        </div>
        <div>
          <label htmlFor="coa-notes" className={LABEL}>Notes (internal, not shown to customers)</label>
          <textarea id="coa-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={`${INPUT} resize-none`} />
        </div>
      </div>

      {/* Sticky on phones so Save is always one thumb away. */}
      <div className="fixed sm:static inset-x-0 bottom-0 z-30 p-3 sm:p-0 bg-dark-900/95 sm:bg-transparent backdrop-blur sm:backdrop-blur-none border-t border-white/10 sm:border-0">
        <button
          type="submit"
          disabled={submitting}
          className="w-full sm:w-auto min-h-[48px] px-5 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-50 disabled:cursor-not-allowed text-white text-base sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2"
        >
          <FileText className="w-4 h-4" />
          {submitting ? (editing ? 'Saving…' : 'Uploading…') : editing ? 'Save changes' : 'Upload CoA'}
        </button>
      </div>
    </form>
  )
}
