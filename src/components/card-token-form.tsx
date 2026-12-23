'use client'

import { useState } from 'react'
import { CreditCard, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/**
 * Card entry for membership billing through QuickBooks Payments.
 *
 * The card is sent from the browser straight to Intuit's token endpoint
 * (`tokenUrl`, passed in by the server) and only the one-time token Intuit
 * returns is handed to `onToken` — the card number, expiry and CVC never reach
 * our server, database or logs. The fields carry no `name`, so no form post
 * could ever include them.
 */
export function CardTokenForm({
  tokenUrl,
  submitLabel,
  onToken,
  note,
}: {
  tokenUrl: string
  submitLabel: string
  /** Receives Intuit's token; resolves to an error message to show, or null when done. */
  onToken: (token: string) => Promise<string | null>
  note?: string
}) {
  const [name, setName] = useState('')
  const [number, setNumber] = useState('')
  const [exp, setExp] = useState('')
  const [cvc, setCvc] = useState('')
  const [zip, setZip] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const digits = number.replace(/\D/g, '')
  const [mm, yy] = exp.split('/').map((s) => s.trim())

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const month = Number(mm)
    const year = yy?.length === 2 ? 2000 + Number(yy) : Number(yy)
    if (digits.length < 13 || digits.length > 19) return setError('Enter the full card number.')
    if (!(month >= 1 && month <= 12) || !(year >= 2000)) return setError('Enter the expiry as MM/YY.')
    if (!/^\d{3,4}$/.test(cvc)) return setError('Enter the 3 or 4 digit security code.')
    if (!/^[A-Za-z0-9 -]{3,10}$/.test(zip.trim())) return setError('Enter the billing ZIP code.')
    setBusy(true)
    try {
      const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          card: {
            number: digits,
            expMonth: String(month).padStart(2, '0'),
            expYear: String(year),
            cvc,
            name: name.trim() || undefined,
            address: { postalCode: zip.trim() },
          },
        }),
      })
      const body = (await res.json().catch(() => ({}))) as { value?: string; errors?: { message?: string }[] }
      if (!res.ok || !body.value) {
        setError(body.errors?.[0]?.message ? `Card not accepted: ${body.errors[0].message}` : 'Card not accepted. Check the details and try again.')
        return
      }
      // The token is single-use; the card fields are cleared either way.
      setNumber('')
      setCvc('')
      const why = await onToken(body.value)
      if (why) setError(why)
    } catch {
      setError("Couldn't reach the card processor. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="card-form" autoComplete="on">
      <Input label="Name on card" value={name} onChange={(e) => setName(e.target.value)} autoComplete="cc-name" />
      <Input
        label="Card number"
        inputMode="numeric"
        autoComplete="cc-number"
        value={number}
        onChange={(e) => setNumber(e.target.value.replace(/[^\d ]/g, '').slice(0, 23))}
        placeholder="1234 5678 9012 3456"
      />
      <div className="grid grid-cols-3 gap-3">
        <Input
          label="Expiry"
          inputMode="numeric"
          autoComplete="cc-exp"
          value={exp}
          onChange={(e) => {
            const d = e.target.value.replace(/\D/g, '').slice(0, 4)
            setExp(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d)
          }}
          placeholder="MM/YY"
        />
        <Input
          label="CVC"
          inputMode="numeric"
          autoComplete="cc-csc"
          value={cvc}
          onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
        />
        <Input label="ZIP" autoComplete="postal-code" value={zip} onChange={(e) => setZip(e.target.value.slice(0, 10))} />
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <Button type="submit" size="lg" loading={busy} className="w-full">
        <CreditCard className="w-5 h-5" />
        {submitLabel}
      </Button>
      <p className="text-xs text-white/35 flex items-center justify-center gap-1.5">
        <Lock className="w-3 h-3" /> {note ?? 'Card processed securely by QuickBooks Payments.'}
      </p>
    </form>
  )
}
