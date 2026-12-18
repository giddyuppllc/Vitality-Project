'use client'

import { useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TurnstileWidget } from '@/components/store/turnstile-widget'
import { BUSINESS_TYPES, US_STATES, VOLUME_BANDS } from '@/lib/wholesale-shared'

const selectClass =
  'w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all duration-200'

export function WholesaleInquiryForm({ defaultEmail }: { defaultEmail?: string }) {
  const [submitted, setSubmitted] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const form = new FormData(e.currentTarget)
    const get = (k: string) => String(form.get(k) ?? '')
    try {
      const res = await fetch('/api/wholesale/inquire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: get('businessName'),
          contactName: get('contactName'),
          email: get('email'),
          phone: get('phone'),
          website: get('website'),
          businessType: get('businessType'),
          shippingState: get('shippingState'),
          expectedVolume: get('expectedVolume'),
          message: get('message'),
          turnstileToken,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
      setSubmitted(data.message || 'Thank you — we will be in touch by email.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (submitted) {
    return (
      <div className="text-center py-6">
        <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-4" />
        <h3 className="text-xl font-semibold mb-2">Inquiry received</h3>
        <p className="text-white/60 max-w-md mx-auto">{submitted}</p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Input name="businessName" label="Business name" autoComplete="organization" required />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ws-business-type" className="text-sm font-medium text-white/70">Business type</label>
          <select id="ws-business-type" name="businessType" required defaultValue="" className={selectClass}>
            <option value="" disabled>Select…</option>
            {BUSINESS_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Input name="contactName" label="Contact name" autoComplete="name" required />
        <Input name="email" label="Email" type="email" autoComplete="email" defaultValue={defaultEmail} required />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Input name="phone" label="Phone" type="tel" autoComplete="tel" required />
        <Input name="website" label="Website (optional)" type="url" placeholder="https://" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ws-state" className="text-sm font-medium text-white/70">Ship-to state</label>
          <select id="ws-state" name="shippingState" required defaultValue="" className={selectClass}>
            <option value="" disabled>Select…</option>
            {US_STATES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ws-volume" className="text-sm font-medium text-white/70">Expected monthly volume</label>
          <select id="ws-volume" name="expectedVolume" required defaultValue="" className={selectClass}>
            <option value="" disabled>Select…</option>
            {VOLUME_BANDS.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ws-message" className="text-sm font-medium text-white/70">Message (optional)</label>
        <textarea
          id="ws-message"
          name="message"
          rows={4}
          maxLength={4000}
          placeholder="Tell us about your research programme and the products you are interested in."
          className="w-full px-4 py-2.5 rounded-xl bg-dark-700 border border-white/10 text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent transition-all duration-200 resize-none"
        />
      </div>

      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      <TurnstileWidget onToken={setTurnstileToken} onExpired={() => setTurnstileToken(null)} />

      <Button type="submit" size="lg" loading={loading} className="w-full">
        Inquire about wholesale
      </Button>
      <p className="text-xs text-white/40 text-center">
        By submitting you confirm your business purchases for laboratory research use only.
      </p>
    </form>
  )
}
