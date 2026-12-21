'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Star, ImagePlus, X, Loader2 } from 'lucide-react'

const MAX_PHOTOS = 3

export function ReviewForm({
  productId,
  productSlug,
}: {
  productId: string
  productSlug: string
}) {
  const router = useRouter()
  const [rating, setRating] = useState(5)
  const [hover, setHover] = useState(0)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [photos, setPhotos] = useState<Array<{ id: string; url: string }>>([])
  const [uploading, setUploading] = useState(false)
  const [photoError, setPhotoError] = useState('')

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return
    setPhotoError('')
    setUploading(true)
    try {
      for (const file of Array.from(files).slice(0, MAX_PHOTOS - photos.length)) {
        if (!file.type.startsWith('image/') && file.type !== '') {
          setPhotoError('Only photos can be added.')
          continue
        }
        const fd = new FormData()
        fd.append('file', file)
        const res = await fetch('/api/reviews/photos', { method: 'POST', body: fd })
        const d = await res.json().catch(() => null)
        if (!res.ok) {
          setPhotoError(d?.error ?? 'Upload failed.')
          break
        }
        setPhotos((p) => [...p, { id: d.id, url: d.url }])
      }
    } finally {
      setUploading(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, rating, title, body, photoIds: photos.map((p) => p.id) }),
      })
      const d = await res.json()
      if (!res.ok) {
        setError(typeof d.error === 'string' ? d.error : 'Failed to submit')
      } else {
        setSent(true)
        setTimeout(() => router.push(`/products/${productSlug}`), 1500)
      }
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <div className="glass rounded-2xl p-8 text-center">
        <h2 className="text-xl font-bold mb-3">Thanks for your review</h2>
        <p className="text-white/50">
          It will appear publicly once approved by our team.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="glass rounded-2xl p-6 space-y-5">
      <div>
        <label className="text-sm font-medium text-white/70 mb-2 block">
          Rating
        </label>
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onMouseEnter={() => setHover(n)}
              onMouseLeave={() => setHover(0)}
              onClick={() => setRating(n)}
              className="p-1"
              aria-label={`${n} star${n === 1 ? '' : 's'}`}
            >
              <Star
                className={`w-7 h-7 transition-colors ${
                  n <= (hover || rating)
                    ? 'fill-amber-400 text-amber-400'
                    : 'text-white/20'
                }`}
              />
            </button>
          ))}
        </div>
      </div>

      <Input
        label="Title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Brief headline for your review"
        maxLength={120}
      />

      <div>
        <label htmlFor="review-textarea-1" className="text-sm font-medium text-white/70 mb-1.5 block">
          Review
        </label>
        <textarea
              id="review-textarea-1"
          rows={6}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={2000}
          placeholder="Share your experience…"
          className="w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
        />
      </div>

      <div>
        <p className="text-sm font-medium text-white/70 mb-1.5">Photos (optional, up to {MAX_PHOTOS})</p>
        <p className="text-xs text-white/40 mb-3">
          Packaging, labels or the delivery. Photos are checked with your review before they appear, and location data is removed.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {photos.map((p) => (
            <div key={p.id} className="relative w-20 h-20 rounded-xl overflow-hidden border border-white/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="Your uploaded photo" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => setPhotos((all) => all.filter((x) => x.id !== p.id))}
                aria-label="Remove this photo"
                className="absolute top-1 right-1 p-0.5 rounded-full bg-black/70 text-white hover:bg-black"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {photos.length < MAX_PHOTOS ? (
            <label className="w-20 h-20 rounded-xl border border-dashed border-white/20 flex flex-col items-center justify-center gap-1 text-xs text-white/50 hover:text-white hover:border-white/40 cursor-pointer transition-colors">
              {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
              <span>{uploading ? 'Uploading' : 'Add photo'}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  void addPhotos(e.target.files)
                  e.target.value = ''
                }}
              />
            </label>
          ) : null}
        </div>
        {photoError ? <p role="alert" className="text-red-400 text-xs mt-2">{photoError}</p> : null}
      </div>

      {error && <p className="text-red-400 text-sm">{error}</p>}

      <Button type="submit" loading={loading} disabled={uploading} size="lg">
        Submit Review
      </Button>
    </form>
  )
}
