'use client'

import { useRef, useState } from 'react'
import { CheckCircle2, FileText, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  WHOLESALE_DOC_ACCEPT,
  WHOLESALE_DOC_MAX_BYTES,
  WHOLESALE_DOC_MAX_FILES,
  WHOLESALE_DOC_MAX_TOTAL_BYTES,
} from '@/lib/wholesale-shared'

const MB = 1024 * 1024
const OK_TYPE = /\.(pdf|jpe?g|png)$/i

function size(n: number) {
  return n < MB ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / MB).toFixed(1)} MB`
}

export function WholesaleDocumentsForm({ token, expiresAt }: { token: string; expiresAt: string }) {
  const [files, setFiles] = useState<File[]>([])
  const [reply, setReply] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  function add(list: FileList | null) {
    if (!list) return
    setError('')
    const next = [...files]
    for (const f of Array.from(list)) {
      if (!OK_TYPE.test(f.name) && !['application/pdf', 'image/jpeg', 'image/png'].includes(f.type)) {
        setError(`${f.name} is not a PDF, JPG or PNG.`)
        continue
      }
      if (f.size > WHOLESALE_DOC_MAX_BYTES) {
        setError(`${f.name} is larger than ${WHOLESALE_DOC_MAX_BYTES / MB}MB.`)
        continue
      }
      if (next.length >= WHOLESALE_DOC_MAX_FILES) {
        setError(`You can send up to ${WHOLESALE_DOC_MAX_FILES} files.`)
        break
      }
      next.push(f)
    }
    setFiles(next)
    if (inputRef.current) inputRef.current.value = ''
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (files.length === 0 && !reply.trim()) {
      setError('Attach at least one document or write a note.')
      return
    }
    const total = files.reduce((n, f) => n + f.size, 0)
    if (total > WHOLESALE_DOC_MAX_TOTAL_BYTES) {
      setError(`Files are too large together (max ${WHOLESALE_DOC_MAX_TOTAL_BYTES / MB}MB).`)
      return
    }
    setLoading(true)
    try {
      const body = new FormData()
      for (const f of files) body.append('files', f)
      body.append('reply', reply)
      const res = await fetch(`/api/wholesale/documents/${encodeURIComponent(token)}`, { method: 'POST', body })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Upload failed. Please try again.')
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (done) {
    return (
      <div className="text-center py-6">
        <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-4" />
        <h2 className="text-xl font-semibold mb-2">Thank you — we have it</h2>
        <p className="text-white/60 max-w-md mx-auto">
          Your inquiry is back with our team for review. We&apos;ll email you as soon as it has been reviewed.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <p className="text-sm font-medium text-white/70 mb-2">Documents</p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/[0.02] hover:bg-white/[0.05] px-4 py-8 text-sm text-white/60 transition-colors"
        >
          <Upload className="w-6 h-6 text-brand-400" />
          Choose files — PDF, JPG or PNG, up to {WHOLESALE_DOC_MAX_BYTES / MB}MB each
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={WHOLESALE_DOC_ACCEPT}
          onChange={(e) => add(e.target.files)}
          className="sr-only"
          aria-label="Choose documents"
        />
        {files.length > 0 && (
          <ul className="mt-3 space-y-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-3 rounded-lg bg-white/[0.04] px-3 py-2 text-sm">
                <FileText className="w-4 h-4 text-white/40 shrink-0" />
                <span className="truncate">{f.name}</span>
                <span className="text-white/40 ml-auto shrink-0">{size(f.size)}</span>
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  className="text-white/40 hover:text-white"
                  aria-label={`Remove ${f.name}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ws-doc-reply" className="text-sm font-medium text-white/70">
          Note to our team (optional)
        </label>
        <textarea
          id="ws-doc-reply"
          rows={4}
          maxLength={5000}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          className="w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
        />
      </div>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <Button type="submit" loading={loading} className="w-full">
        Send to our team
      </Button>
      <p className="text-xs text-white/40 text-center">
        Your files are stored privately and seen only by our team. This link works once, until{' '}
        {new Date(expiresAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.
      </p>
    </form>
  )
}
