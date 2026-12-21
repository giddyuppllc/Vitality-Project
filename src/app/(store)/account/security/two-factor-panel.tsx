'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Download, KeyRound, Loader2, Smartphone } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

type Status = { enabled: boolean; enabledAt: string | null; pending: boolean; recoveryCodesRemaining: number }
type Stage = 'idle' | 'password' | 'scan' | 'codes' | 'disable' | 'regenerate'

async function post(body: Record<string, string>) {
  const r = await fetch('/api/account/security/two-factor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await r.json().catch(() => ({}))
  return { ok: r.ok, data }
}

const groups = (s: string) => s.match(/.{1,4}/g)?.join(' ') ?? s

export function TwoFactorPanel({ isAdmin }: { isAdmin: boolean }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [stage, setStage] = useState<Stage>('idle')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(() => {
    fetch('/api/account/security/two-factor', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Status) => setStatus(d))
      .catch(() => setLoadError(true))
  }, [])
  useEffect(load, [load])

  const reset = (next: Stage = 'idle') => {
    setStage(next)
    setPassword('')
    setCode('')
    setError('')
  }

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      /* clipboard blocked — the text is on screen to copy by hand */
    }
  }

  const downloadCodes = () => {
    if (!codes) return
    const text = `The Vitality Project — two-step sign-in recovery codes\nEach code works once.\n\n${codes.join('\n')}\n`
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'vitality-recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function run(e: React.FormEvent, body: Record<string, string>, onOk: (d: Record<string, unknown>) => void) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { ok, data } = await post(body)
    setBusy(false)
    if (!ok) {
      setError(typeof data.error === 'string' ? data.error : 'Something went wrong. Try again.')
      return
    }
    onOk(data)
  }

  if (loadError) {
    return (
      <section className="glass rounded-2xl p-6" aria-labelledby="tf-h">
        <h2 id="tf-h" className="font-semibold">Two-step sign-in</h2>
        <p role="alert" className="text-sm text-red-400 mt-2">Could not load your two-step settings. Refresh to try again.</p>
      </section>
    )
  }
  if (!status) {
    return (
      <section className="glass rounded-2xl p-6 flex items-center gap-3 text-white/50" aria-busy="true">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading two-step sign-in…
      </section>
    )
  }

  return (
    <section className="glass rounded-2xl p-6" aria-labelledby="tf-h">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5 text-brand-400" />
          </div>
          <div>
            <h2 id="tf-h" className="font-semibold">Two-step sign-in</h2>
            <p className="text-sm text-white/40 mt-0.5">
              After your password, sign-in asks for a code from an authenticator app (Google Authenticator, 1Password, Authy…).
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 text-xs font-medium px-2.5 py-1 rounded-full border ${
            status.enabled ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10' : 'border-white/10 text-white/50'
          }`}
        >
          {status.enabled ? 'On' : 'Off'}
        </span>
      </div>

      {!status.enabled && isAdmin && stage === 'idle' && (
        <p className="text-sm text-amber-300/90 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 mb-4">
          This account can open the admin console. Turning two-step sign-in on is strongly recommended.
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-400 mb-3">
          {error}
        </p>
      )}

      {/* ── Off: start ── */}
      {!status.enabled && stage === 'idle' && <Button onClick={() => reset('password')}>Turn on two-step sign-in</Button>}

      {stage === 'password' && (
        <form
          className="space-y-4 max-w-sm"
          onSubmit={(e) =>
            run(e, { action: 'begin', password }, (d) => {
              setSetup({ secret: String(d.secret), otpauthUrl: String(d.otpauthUrl) })
              setPassword('')
              setStage('scan')
            })
          }
        >
          <Input label="Current password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>Continue</Button>
            <Button type="button" variant="ghost" onClick={() => reset()}>Cancel</Button>
          </div>
        </form>
      )}

      {stage === 'scan' && setup && (
        <div className="space-y-5">
          <ol className="list-decimal list-inside space-y-2 text-sm text-white/70">
            <li>
              On your phone, tap{' '}
              <a href={setup.otpauthUrl} className="text-brand-400 hover:text-brand-300 underline underline-offset-2">
                add to authenticator app
              </a>
              , or in the app choose “enter a setup key” and type the key below.
            </li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          <div className="rounded-xl bg-white/5 border border-white/10 p-4">
            <p className="text-xs uppercase tracking-wider text-white/40 mb-1">Setup key</p>
            <div className="flex flex-wrap items-center gap-3">
              <code className="font-mono text-base tracking-wider break-all">{groups(setup.secret)}</code>
              <button type="button" onClick={() => copy(setup.secret, 'secret')} className="inline-flex items-center gap-1 text-xs text-white/60 hover:text-white">
                {copied === 'secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'secret' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="text-xs text-white/40 mt-2">Account: your email · Type: time-based · 6 digits · 30 seconds. This key is shown only now.</p>
          </div>
          <form
            className="space-y-4 max-w-sm"
            onSubmit={(e) =>
              run(e, { action: 'confirm', code }, (d) => {
                setCodes(d.recoveryCodes as string[])
                setSetup(null)
                setCode('')
                setStage('codes')
                load()
              })
            }
          >
            <Input label="Code from the app" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
            <div className="flex gap-2">
              <Button type="submit" loading={busy}>Turn on</Button>
              <Button type="button" variant="ghost" onClick={() => { setSetup(null); reset() }}>Cancel</Button>
            </div>
          </form>
        </div>
      )}

      {stage === 'codes' && codes && (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-sm text-white/70">
              Save these recovery codes somewhere safe. If you lose your phone, each one signs you in once. They will not be shown again.
            </p>
          </div>
          <ul className="grid grid-cols-2 gap-2 rounded-xl bg-white/5 border border-white/10 p-4 font-mono text-sm" aria-label="Recovery codes">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => copy(codes.join('\n'), 'codes')}>
              {copied === 'codes' ? <Check className="w-4 h-4 mr-1.5" /> : <Copy className="w-4 h-4 mr-1.5" />}
              {copied === 'codes' ? 'Copied' : 'Copy'}
            </Button>
            <Button type="button" variant="secondary" onClick={downloadCodes}>
              <Download className="w-4 h-4 mr-1.5" /> Download
            </Button>
            <Button type="button" onClick={() => { setCodes(null); reset() }}>I’ve saved them</Button>
          </div>
        </div>
      )}

      {/* ── On ── */}
      {status.enabled && stage === 'idle' && (
        <div className="space-y-4">
          <p className="text-sm text-white/60">
            {status.recoveryCodesRemaining} of 10 recovery codes left.
            {status.recoveryCodesRemaining <= 3 && ' Make a new set soon.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => reset('regenerate')}>New recovery codes</Button>
            <Button variant="ghost" onClick={() => reset('disable')}>Turn off</Button>
          </div>
        </div>
      )}

      {(stage === 'disable' || stage === 'regenerate') && (
        <form
          className="space-y-4 max-w-sm"
          onSubmit={(e) =>
            run(e, { action: stage, password, code }, (d) => {
              if (stage === 'regenerate') {
                setCodes(d.recoveryCodes as string[])
                setPassword('')
                setCode('')
                setStage('codes')
              } else reset()
              load()
            })
          }
        >
          <p className="text-sm text-white/60">
            {stage === 'disable'
              ? 'Turning two-step sign-in off makes your password the only thing protecting this account.'
              : 'Your old recovery codes stop working as soon as new ones are made.'}
          </p>
          <Input label="Current password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <Input label="Code from the app (or a recovery code)" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" loading={busy} variant={stage === 'disable' ? 'danger' : 'primary'}>
              {stage === 'disable' ? 'Turn off two-step sign-in' : 'Make new codes'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => reset()}>Cancel</Button>
          </div>
        </form>
      )}
    </section>
  )
}
