'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { CalendarCheck, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Clubhouse — coaching call booking and the training intake (client components). */

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const data = res ? await res.json().catch(() => ({})) : {}
  return { ok: !!res?.ok, data }
}

const field = 'vip-focus mt-1.5 w-full rounded-xl border border-white/12 bg-white/[0.05] p-3 text-sm'
const primary = 'vip-focus inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white disabled:opacity-50'
const secondary = 'vip-focus inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-sm font-semibold text-white/85 hover:bg-white/[0.08] disabled:opacity-50'

export interface PickerCoach {
  id: string
  name: string
  headline: string | null
  bio: string
  photoUrl: string | null
  slotMinutes: number
  cancelCutoffHours: number
}

interface Slot {
  startsAt: string
  endsAt: string
}

const dayKey = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/**
 * Pick a coach → a day → a time, add an agenda, confirm. Times are shown in
 * the member's own time zone. In reschedule mode it moves an existing call.
 */
export function BookingPicker({ coaches, reschedule, agendaMax }: { coaches: PickerCoach[]; reschedule?: { bookingId: string; coachId: string }; agendaMax: number }) {
  const router = useRouter()
  const [coachId, setCoachId] = useState(reschedule?.coachId && coaches.some((c) => c.id === reschedule.coachId) ? reschedule.coachId : (coaches[0]?.id ?? ''))
  const [slots, setSlots] = useState<Slot[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const [agenda, setAgenda] = useState('')
  const [share, setShare] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const rescheduleId = reschedule?.bookingId ?? null

  useEffect(() => {
    if (!coachId) return
    let gone = false
    setSlots(null)
    setLoadError(null)
    setPick(null)
    const q = new URLSearchParams({ coachId, ...(rescheduleId ? { reschedule: rescheduleId } : {}) })
    fetch(`/api/vip/coaching/slots?${q.toString()}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (gone) return
        if (!r.ok) {
          setLoadError(String(d.error || 'Could not load the open times.'))
          setSlots([])
          return
        }
        const list = (d.slots ?? []) as Slot[]
        setSlots(list)
        setDay(list[0] ? dayKey(list[0].startsAt) : null)
      })
      .catch(() => {
        if (!gone) {
          setLoadError('Could not load the open times. Check your connection.')
          setSlots([])
        }
      })
    return () => {
      gone = true
    }
  }, [coachId, rescheduleId, reload])

  const days = useMemo(() => {
    const m = new Map<string, Slot[]>()
    for (const s of slots ?? []) m.set(dayKey(s.startsAt), [...(m.get(dayKey(s.startsAt)) ?? []), s])
    return [...m.entries()]
  }, [slots])
  const coach = coaches.find((c) => c.id === coachId) ?? null
  const zone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : ''

  async function confirm() {
    if (!pick) return
    setBusy(true)
    setError(null)
    const r = reschedule
      ? await post(`/api/vip/coaching/bookings/${reschedule.bookingId}`, { action: 'reschedule', startsAt: pick, coachId })
      : await post('/api/vip/coaching/bookings', { coachId, startsAt: pick, agenda: agenda.trim() || null, shareFitness: share })
    setBusy(false)
    if (!r.ok) {
      setError(String(r.data.error || 'Could not book — try again.'))
      setReload((n) => n + 1)
      return
    }
    router.push(`/coaching/${r.data.id}`)
    router.refresh()
  }

  if (coaches.length === 0) return null

  return (
    <div className="space-y-5" data-testid="booking-picker">
      {coaches.length > 1 && (
        <fieldset>
          <legend className="text-sm font-semibold">Coach</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {coaches.map((c) => (
              <label key={c.id} className={cn('vip-surface flex cursor-pointer items-start gap-3 p-3', coachId === c.id && 'ring-2 ring-brand-400/60')}>
                <input type="radio" name="coach" value={c.id} checked={coachId === c.id} onChange={() => setCoachId(c.id)} className="sr-only" />
                <CoachAvatar coach={c} />
                <span className="min-w-0">
                  <span className="block font-semibold">{c.name}</span>
                  {c.headline && <span className="block text-xs text-white/55">{c.headline}</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {coach && coaches.length === 1 && (
        <div className="flex items-start gap-3">
          <CoachAvatar coach={coach} />
          <div className="min-w-0">
            <p className="font-semibold">{coach.name}</p>
            {coach.headline && <p className="text-sm text-white/60">{coach.headline}</p>}
          </div>
        </div>
      )}
      {coach?.bio && <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/65">{coach.bio}</p>}

      <div>
        <p className="text-sm font-semibold">Pick a time</p>
        <p className="text-xs text-white/50">{coach ? `${coach.slotMinutes}-minute call. ` : ''}Times are in your time zone{zone ? ` (${zone})` : ''}.</p>
        {slots === null ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-white/60"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading open times…</p>
        ) : loadError ? (
          <p role="alert" className="mt-3 text-sm text-red-300">{loadError}</p>
        ) : days.length === 0 ? (
          <p className="mt-3 text-sm text-white/60" data-testid="no-slots">No open times right now. New times open up as the coach adds hours — check back soon, or write to the team.</p>
        ) : (
          <>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Days">
              {days.map(([k, list]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={day === k}
                  onClick={() => {
                    setDay(k)
                    setPick(null)
                  }}
                  className={cn('vip-focus shrink-0 rounded-xl border px-3 py-2 text-sm', day === k ? 'border-brand-400 bg-brand-500/20 text-white' : 'border-white/10 bg-white/[0.03] text-white/70 hover:bg-white/[0.07]')}
                >
                  {dayLabel(list[0].startsAt)}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Times">
              {(days.find(([k]) => k === day)?.[1] ?? []).map((s) => (
                <button
                  key={s.startsAt}
                  type="button"
                  role="radio"
                  aria-checked={pick === s.startsAt}
                  onClick={() => setPick(s.startsAt)}
                  className={cn('vip-focus min-h-[44px] rounded-xl border text-sm font-medium', pick === s.startsAt ? 'border-brand-400 bg-brand-500 text-white' : 'border-white/10 bg-white/[0.03] text-white/80 hover:bg-white/[0.07]')}
                >
                  {timeLabel(s.startsAt)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {!reschedule && (
        <>
          <label className="block text-sm text-white/75">
            What would you like to cover? (optional)
            <textarea value={agenda} onChange={(e) => setAgenda(e.target.value)} maxLength={agendaMax} rows={3} className={field} />
          </label>
          <label className="flex items-start gap-2 text-sm text-white/75">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-1" />
            <span>Let the coach see my recent check-ins, measurements and training log for this call (never your progress photos).</span>
          </label>
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button type="button" onClick={confirm} disabled={busy || !pick} className={primary} data-testid="confirm-booking">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CalendarCheck className="h-4 w-4" aria-hidden="true" />}
        {pick ? `${reschedule ? 'Move to' : 'Book'} ${dayLabel(pick)}, ${timeLabel(pick)}` : 'Pick a time'}
      </button>
    </div>
  )
}

function CoachAvatar({ coach }: { coach: Pick<PickerCoach, 'name' | 'photoUrl'> }) {
  return coach.photoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded coach photo
    <img src={coach.photoUrl} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-500/25 text-lg font-semibold text-brand-100" aria-hidden="true">{coach.name.slice(0, 1)}</span>
  )
}

/** Cancel one of the member's calls (until the cutoff). */
export function CancelCallButton({ bookingId }: { bookingId: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run() {
    if (!window.confirm('Cancel this call? It will no longer count toward your month.')) return
    setBusy(true)
    setError(null)
    const r = await post(`/api/vip/coaching/bookings/${bookingId}`, { action: 'cancel' })
    setBusy(false)
    if (!r.ok) {
      setError(String(r.data.error || 'Could not cancel — try again.'))
      return
    }
    router.refresh()
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" onClick={run} disabled={busy} className={secondary} data-testid="cancel-call">
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Cancel call
      </button>
      {error && <span role="alert" className="text-sm text-red-300">{error}</span>}
    </span>
  )
}

/** Edit the agenda / sharing of an upcoming call. */
export function AgendaEditor({ bookingId, agenda, shareFitness, agendaMax }: { bookingId: string; agenda: string | null; shareFitness: boolean; agendaMax: number }) {
  const router = useRouter()
  const [text, setText] = useState(agenda ?? '')
  const [share, setShare] = useState(shareFitness)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const r = await post(`/api/vip/coaching/bookings/${bookingId}`, { action: 'update', agenda: text.trim() || null, shareFitness: share })
    setBusy(false)
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: String(r.data.error || 'Could not save — try again.') })
    if (r.ok) router.refresh()
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <label className="block text-sm text-white/75">
        What you would like to cover
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={agendaMax} rows={3} className={field} />
      </label>
      <label className="flex items-start gap-2 text-sm text-white/75">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-1" />
        <span>Let the coach see my recent check-ins, measurements and training log for this call.</span>
      </label>
      <button type="submit" disabled={busy} className={secondary}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Save
      </button>
      {msg && <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>{msg.text}</p>}
    </form>
  )
}

// ─── Training intake ────────────────────────────────────────────────────────

export interface IntakeValues {
  goals: string
  experience: string
  equipment: string
  daysPerWeek: number
  sessionMinutes: number | null
  limitations: string | null
  notes: string | null
}

export function IntakeForm({ initial, experienceOptions, updating }: { initial?: IntakeValues | null; experienceOptions: readonly string[]; updating?: boolean }) {
  const router = useRouter()
  const [goals, setGoals] = useState(initial?.goals ?? '')
  const [experience, setExperience] = useState(initial?.experience ?? experienceOptions[0] ?? '')
  const [equipment, setEquipment] = useState(initial?.equipment ?? '')
  const [days, setDays] = useState(String(initial?.daysPerWeek ?? 3))
  const [minutes, setMinutes] = useState(initial?.sessionMinutes ? String(initial.sessionMinutes) : '')
  const [limitations, setLimitations] = useState(initial?.limitations ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const r = await post('/api/vip/coaching/intake', {
      goals,
      experience,
      equipment,
      daysPerWeek: Number(days),
      sessionMinutes: minutes ? Number(minutes) : null,
      limitations: limitations.trim() || null,
      notes: notes.trim() || null,
    })
    setBusy(false)
    if (!r.ok) {
      setMsg({ ok: false, text: String(r.data.error || 'Could not send — try again.') })
      return
    }
    setMsg({ ok: true, text: updating ? 'Updated. The team sees your changes.' : 'Sent. The team starts building and lets you know when your program is ready.' })
    router.refresh()
  }
  return (
    <form onSubmit={submit} className="vip-surface space-y-4 p-5" data-testid="intake-form">
      <h2 className="font-semibold">{updating ? 'Update your training intake' : 'Training intake'}</h2>
      <label className="block text-sm text-white/75">
        Your goals
        <textarea value={goals} onChange={(e) => setGoals(e.target.value)} required minLength={10} maxLength={2000} rows={3} className={field} />
      </label>
      <label className="block text-sm text-white/75">
        Training experience
        <select value={experience} onChange={(e) => setExperience(e.target.value)} className={field}>
          {experienceOptions.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-white/75">
        Equipment you can use
        <textarea value={equipment} onChange={(e) => setEquipment(e.target.value)} required maxLength={1000} rows={2} className={field} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm text-white/75">
          Days a week you can train
          <select value={days} onChange={(e) => setDays(e.target.value)} className={field}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-white/75">
          Minutes per session (optional)
          <input type="number" min={10} max={240} value={minutes} onChange={(e) => setMinutes(e.target.value)} className={field} />
        </label>
      </div>
      <label className="block text-sm text-white/75">
        Injuries or movement limitations (optional)
        <textarea value={limitations} onChange={(e) => setLimitations(e.target.value)} maxLength={2000} rows={2} className={field} />
        <span className="mt-1 block text-xs text-white/45">In your own words, so the team can plan around them. This is training guidance, not medical care.</span>
      </label>
      <label className="block text-sm text-white/75">
        Anything else the team should know (optional)
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={2} className={field} />
      </label>
      {msg && <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>{msg.text}</p>}
      <button type="submit" disabled={busy} className={primary}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {updating ? 'Update my intake' : 'Send to the coaching team'}
      </button>
    </form>
  )
}
