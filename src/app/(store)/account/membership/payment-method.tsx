'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CreditCard, Landmark } from 'lucide-react'
import { CardTokenForm } from '@/components/card-token-form'

/**
 * The member's payment method on /account/membership: the card on file
 * (brand + last 4 only), update it, or switch between card and Zelle.
 * Rendered only while card billing is live (QuickBooks connected) — otherwise
 * the page shows the Zelle line it always has.
 */
export function PaymentMethodPanel(props: {
  tokenUrl: string
  provider: 'card' | 'zelle'
  card: { label: string; exp: string | null } | null
  lastError: string | null
  /** An invoice is open and already due: saving a card charges it now. */
  dueInvoice: { orderNumber: string; amount: string } | null
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)

  const post = async (body: Record<string, unknown>): Promise<string | null> => {
    setMsg(null)
    const res = await fetch('/api/membership/payment-method', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      if (data.cardSaved) {
        setEditing(false)
        router.refresh()
      }
      return data.error || 'Something went wrong'
    }
    setEditing(false)
    setMsg({
      tone: 'ok',
      text:
        data.method === 'zelle'
          ? data.openInvoice
            ? `Switched to Zelle. We emailed the Zelle details for invoice ${data.openInvoice.orderNumber}.`
            : 'Switched to Zelle. Each renewal invoice will arrive by email.'
          : data.charged
            ? `Card saved and charged for invoice ${data.orderNumber}.`
            : 'Card saved. Renewals will be charged to it automatically.',
    })
    router.refresh()
    return null
  }

  const simple = async (body: Record<string, unknown>) => {
    setBusy(true)
    const why = await post(body)
    if (why) setMsg({ tone: 'err', text: why })
    setBusy(false)
  }

  return (
    <div className="rounded-xl border border-white/10 bg-dark-700/40 p-4 mb-4" data-testid="payment-method">
      <p className="text-xs uppercase tracking-wider text-white/40 mb-2">Payment method</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          {props.provider === 'card' && props.card ? (
            <>
              <CreditCard className="w-4 h-4 text-brand-400" />
              <span className="font-medium">{props.card.label}</span>
              {props.card.exp && <span className="text-white/40">exp {props.card.exp}</span>}
            </>
          ) : (
            <>
              <Landmark className="w-4 h-4 text-brand-400" />
              <span className="font-medium">Zelle</span>
              {props.card && <span className="text-white/40">({props.card.label} saved)</span>}
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600 border border-white/10 text-xs text-white/70 hover:text-white"
          >
            {props.card ? 'Update card' : 'Pay by card'}
          </button>
          {props.provider === 'zelle' && props.card && (
            <button
              type="button"
              disabled={busy}
              onClick={() => simple({ method: 'card' })}
              className="px-3 py-1.5 rounded-lg bg-brand-500/20 hover:bg-brand-500/30 border border-brand-500/30 text-xs text-brand-200"
            >
              Use {props.card.label}
            </button>
          )}
          {props.provider === 'zelle' && props.dueInvoice && (
            <button
              type="button"
              disabled={busy}
              onClick={() => simple({ method: 'zelle' })}
              className="px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600 border border-white/10 text-xs text-white/70 hover:text-white"
            >
              Email me the Zelle details
            </button>
          )}
          {props.provider === 'card' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => simple({ method: 'zelle' })}
              className="px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600 border border-white/10 text-xs text-white/70 hover:text-white"
            >
              Switch to Zelle
            </button>
          )}
        </div>
      </div>
      {props.provider === 'card' && props.lastError && (
        <p className="text-xs text-amber-300 mt-2">The last charge to this card did not go through. Update the card to try again.</p>
      )}
      {editing && (
        <div className="mt-4 max-w-md">
          <CardTokenForm
            tokenUrl={props.tokenUrl}
            submitLabel={props.dueInvoice ? `Save card and pay ${props.dueInvoice.amount}` : 'Save card'}
            onToken={(cardToken) => post({ method: 'card', cardToken })}
          />
        </div>
      )}
      {msg && <p className={`text-sm mt-3 ${msg.tone === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</p>}
    </div>
  )
}
