'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { adminFetch } from '@/lib/admin-fetch'
import { useTierLabels } from '@/components/tier-labels'
import { cn } from '@/lib/utils'
import { adminInput } from './admin-vip-ui'
import { ImageField } from './image-field'

/**
 * Clubhouse admin — coaching calls and custom training programs (client
 * components). Same submit pattern as ./fitness-forms.tsx.
 */

const COACH_API = '/api/admin/vip/coaching/coaches'
const BOOK_API = '/api/admin/vip/coaching/bookings'
const PLAN_API = '/api/admin/vip/coaching/plans'
const SETTINGS_API = '/api/admin/vip/coaching/settings'

type Tier = 'CLUB' | 'PLUS' | 'PREMIUM'
const TIERS: Tier[] = ['CLUB', 'PLUS', 'PREMIUM']
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function useSubmit() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function send<T = Record<string, unknown>>(endpoint: string, method: string, body: unknown, okText = 'Saved.'): Promise<T | null> {
    setBusy(true)
    setMsg(null)
    const r = await adminFetch<T>(endpoint, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy(false)
    if (!r.ok) {
      setMsg({ ok: false, text: r.error })
      return null
    }
    setMsg({ ok: true, text: okText })
    router.refresh()
    return r.data
  }
  return { busy, msg, send }
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null
  return <p role="status" className={msg.ok ? 'text-sm text-emerald-300' : 'text-sm text-red-300'}>{msg.text}</p>
}

function Submit({ busy, children, small, tone = 'primary' }: { busy: boolean; children: React.ReactNode; small?: boolean; tone?: 'primary' | 'danger' | 'default' }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className={cn(
        'inline-flex items-center gap-2 rounded-xl font-semibold disabled:opacity-50',
        tone === 'primary' && 'bg-brand-500 text-white hover:bg-brand-600',
        tone === 'danger' && 'bg-red-500/15 text-red-200 hover:bg-red-500/25',
        tone === 'default' && 'bg-white/5 text-white/80 hover:bg-white/10',
        small ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm',
      )}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

const label = 'block text-sm text-white/60'

// ─── Sub-navigation ────────────────────────────────────────────────────────

export function CoachingSubNav() {
  const pathname = usePathname() || ''
  const items = [
    { href: '/admin/vip/coaching', label: 'Bookings', exact: true, also: '/admin/vip/coaching/bookings' },
    { href: '/admin/vip/coaching/coaches', label: 'Coaches & availability' },
    { href: '/admin/vip/coaching/intakes', label: 'Training intakes & plans' },
    { href: '/admin/vip/coaching/settings', label: 'Levels & copy' },
  ]
  return (
    <nav className="mb-5 flex flex-wrap gap-1.5" aria-label="Coaching admin">
      {items.map((i) => {
        const on = i.exact ? pathname === i.href || (!!i.also && pathname.startsWith(i.also)) : pathname.startsWith(i.href)
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={on ? 'page' : undefined}
            className={cn(
              'rounded-full px-3 py-1.5 text-xs font-medium',
              on ? 'bg-brand-500/25 text-brand-100 ring-1 ring-inset ring-brand-400/40' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white',
            )}
          >
            {i.label}
          </Link>
        )
      })}
    </nav>
  )
}

// ─── Coaches ───────────────────────────────────────────────────────────────

export interface AdminCoach {
  id: string
  name: string
  headline: string | null
  bio: string
  photoUrl: string | null
  userId: string | null
  meetingUrl: string | null
  active: boolean
  sortOrder: number
  slotMinutes: number
  bufferMinutes: number
  minNoticeHours: number
  horizonDays: number
  cancelCutoffHours: number
  autoConfirm: boolean
}

/** Create or edit a coach. `suggest` prefills a new profile (the owner, when there are no coaches yet). */
export function CoachForm({ coach, suggest }: { coach?: AdminCoach; suggest?: { name: string; headline: string } }) {
  const router = useRouter()
  const { busy, msg, send } = useSubmit()
  const [name, setName] = useState(coach?.name ?? suggest?.name ?? '')
  const [headline, setHeadline] = useState(coach?.headline ?? suggest?.headline ?? '')
  const [bio, setBio] = useState(coach?.bio ?? '')
  const [photoUrl, setPhotoUrl] = useState(coach?.photoUrl ?? '')
  const [userId, setUserId] = useState(coach?.userId ?? '')
  const [meetingUrl, setMeetingUrl] = useState(coach?.meetingUrl ?? '')
  const [active, setActive] = useState(coach?.active ?? true)
  const [sortOrder, setSortOrder] = useState(String(coach?.sortOrder ?? 0))
  const [slotMinutes, setSlot] = useState(String(coach?.slotMinutes ?? 30))
  const [bufferMinutes, setBuffer] = useState(String(coach?.bufferMinutes ?? 10))
  const [minNoticeHours, setNotice] = useState(String(coach?.minNoticeHours ?? 24))
  const [horizonDays, setHorizon] = useState(String(coach?.horizonDays ?? 30))
  const [cancelCutoffHours, setCutoff] = useState(String(coach?.cancelCutoffHours ?? 24))
  const [autoConfirm, setAuto] = useState(coach?.autoConfirm ?? true)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const r = await send<{ id: string }>(COACH_API, 'POST', {
      op: 'coach.upsert',
      ...(coach ? { id: coach.id } : {}),
      name,
      headline: headline || null,
      bio,
      photoUrl,
      userId: userId.trim() || null,
      meetingUrl,
      active,
      sortOrder: Math.round(Number(sortOrder) || 0),
      slotMinutes: Math.round(Number(slotMinutes)),
      bufferMinutes: Math.round(Number(bufferMinutes)),
      minNoticeHours: Math.round(Number(minNoticeHours)),
      horizonDays: Math.round(Number(horizonDays)),
      cancelCutoffHours: Math.round(Number(cancelCutoffHours)),
      autoConfirm,
    })
    if (r && !coach) router.push(`/admin/vip/coaching/coaches/${r.id}`)
  }

  const num = (v: string, set: (s: string) => void, l: string, min: number, max: number, hint?: string) => (
    <label className={label}>
      {l}
      <input type="number" min={min} max={max} value={v} onChange={(e) => set(e.target.value)} className={cn(adminInput, 'mt-1')} required />
      {hint && <span className="mt-0.5 block text-xs text-white/35">{hint}</span>}
    </label>
  )

  return (
    <form onSubmit={submit} className="glass space-y-3 rounded-2xl p-5" data-testid="coach-form">
      <h2 className="font-semibold">{coach ? 'Coach profile' : 'Add a coach'}</h2>
      <label className={label}>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        Headline (optional)
        <input value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={160} className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        Bio
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={4} maxLength={8000} className={cn(adminInput, 'mt-1')} />
      </label>
      <ImageField value={photoUrl} onChange={setPhotoUrl} labelText="Photo (optional)" />
      <label className={label}>
        Default meeting link
        <input type="url" value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} maxLength={500} className={cn(adminInput, 'mt-1')} />
        <span className="mt-0.5 block text-xs text-white/35">Any video-call link. Members see it on their confirmed call; each booking can override it.</span>
      </label>
      <label className={label}>
        Linked account id (optional)
        <input value={userId} onChange={(e) => setUserId(e.target.value)} maxLength={64} className={cn(adminInput, 'mt-1')} />
        <span className="mt-0.5 block text-xs text-white/35">The coach&apos;s own user id, when the coach has an account.</span>
      </label>
      <div className="grid grid-cols-2 gap-3">
        {num(slotMinutes, setSlot, 'Call length (min)', 10, 240)}
        {num(bufferMinutes, setBuffer, 'Buffer between calls (min)', 0, 120)}
        {num(minNoticeHours, setNotice, 'Booking notice (hours)', 0, 720, 'Members book at least this far ahead.')}
        {num(horizonDays, setHorizon, 'Bookable ahead (days)', 1, 180)}
        {num(cancelCutoffHours, setCutoff, 'Cancel / move cutoff (hours)', 0, 336, 'Members can cancel or move until this long before.')}
        {num(sortOrder, setSortOrder, 'Sort order', -1000, 1000)}
      </div>
      <label className="flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={autoConfirm} onChange={(e) => setAuto(e.target.checked)} /> Confirm bookings automatically
      </label>
      <label className="flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Taking bookings
      </label>
      <Submit busy={busy}>{coach ? 'Save coach' : 'Add coach'}</Submit>
      <Msg msg={msg} />
    </form>
  )
}

export function WindowForm({ coachId }: { coachId: string }) {
  const { busy, msg, send } = useSubmit()
  const [weekday, setWeekday] = useState('1')
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('12:00')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send(COACH_API, 'POST', { op: 'window.add', coachId, weekday: Number(weekday), start, end }, 'Window added.')
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <label className={label}>
        Day
        <select value={weekday} onChange={(e) => setWeekday(e.target.value)} className={cn(adminInput, 'mt-1')}>
          {WEEKDAYS.map((d, i) => (
            <option key={d} value={i}>{d}</option>
          ))}
        </select>
      </label>
      <label className={label}>
        From
        <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        To
        <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required className={cn(adminInput, 'mt-1')} />
      </label>
      <Submit busy={busy} small>Add weekly window</Submit>
      <Msg msg={msg} />
    </form>
  )
}

export function ExtraSlotForm({ coachId }: { coachId: string }) {
  const { busy, msg, send } = useSubmit()
  const [date, setDate] = useState('')
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('10:00')
  const [note, setNote] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send(COACH_API, 'POST', { op: 'extra.add', coachId, date, start, end, note: note || null }, 'Extra time added.')
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <label className={label}>
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        From
        <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        To
        <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        Note (team only)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className={cn(adminInput, 'mt-1')} />
      </label>
      <Submit busy={busy} small>Add extra time</Submit>
      <Msg msg={msg} />
    </form>
  )
}

export function BlackoutForm({ coachId }: { coachId: string }) {
  const { busy, msg, send } = useSubmit()
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send(COACH_API, 'POST', { op: 'blackout.add', coachId, date, note: note || null }, 'Day blocked.')
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <label className={label}>
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        Note (team only)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className={cn(adminInput, 'mt-1')} />
      </label>
      <Submit busy={busy} small>Block this day</Submit>
      <Msg msg={msg} />
    </form>
  )
}

// ─── Bookings ──────────────────────────────────────────────────────────────

export function AdminBookForm({ coaches }: { coaches: Array<{ id: string; name: string; slotMinutes: number }> }) {
  const router = useRouter()
  const { busy, msg, send } = useSubmit()
  const [email, setEmail] = useState('')
  const [coachId, setCoachId] = useState(coaches[0]?.id ?? '')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('10:00')
  const [minutes, setMinutes] = useState(String(coaches[0]?.slotMinutes ?? 30))
  const [extra, setExtra] = useState(true)
  const [agenda, setAgenda] = useState('')
  const [meetingUrl, setMeetingUrl] = useState('')
  if (coaches.length === 0) return <p className="glass rounded-2xl p-5 text-sm text-white/40">Add a coach first to book calls for members.</p>
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const r = await send<{ id: string }>(BOOK_API, 'POST', { op: 'book', email, coachId, date, time, minutes: Number(minutes), extra, agenda: agenda || null, meetingUrl }, 'Booked.')
        if (r?.id) router.push(`/admin/vip/coaching/bookings/${r.id}`)
      }}
      className="glass space-y-3 rounded-2xl p-5"
      data-testid="admin-book-form"
    >
      <h2 className="font-semibold">Book a call for a member</h2>
      <p className="text-xs text-white/40">For extra calls arranged with the member, or a time outside the open slots. Times are in the Clubhouse time zone.</p>
      <label className={label}>
        Member email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        Coach
        <select value={coachId} onChange={(e) => setCoachId(e.target.value)} className={cn(adminInput, 'mt-1')}>
          {coaches.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-3 gap-2">
        <label className={label}>
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={cn(adminInput, 'mt-1')} />
        </label>
        <label className={label}>
          Time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required className={cn(adminInput, 'mt-1')} />
        </label>
        <label className={label}>
          Minutes
          <input type="number" min={5} max={240} value={minutes} onChange={(e) => setMinutes(e.target.value)} className={cn(adminInput, 'mt-1')} />
        </label>
      </div>
      <label className={label}>
        Agenda (optional)
        <textarea value={agenda} onChange={(e) => setAgenda(e.target.value)} rows={2} className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        Meeting link for this call (optional)
        <input type="url" value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} className={cn(adminInput, 'mt-1')} />
      </label>
      <label className="flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)} /> Extra call (does not use the member&apos;s monthly allowance)
      </label>
      <Submit busy={busy}>Book the call</Submit>
      <Msg msg={msg} />
    </form>
  )
}

export function BookingNotesForm({ id, memberNotes, privateNotes, meetingUrl }: { id: string; memberNotes: string | null; privateNotes: string | null; meetingUrl: string | null }) {
  const { busy, msg, send } = useSubmit()
  const [m, setM] = useState(memberNotes ?? '')
  const [p, setP] = useState(privateNotes ?? '')
  const [u, setU] = useState(meetingUrl ?? '')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send(BOOK_API, 'POST', { op: 'notes', id, memberNotes: m || null, privateNotes: p || null, meetingUrl: u }, 'Notes saved.')
      }}
      className="glass space-y-3 rounded-2xl p-5"
      data-testid="booking-notes"
    >
      <h2 className="font-semibold">Notes</h2>
      <label className={label}>
        Notes for the member
        <textarea value={m} onChange={(e) => setM(e.target.value)} rows={6} maxLength={8000} className={cn(adminInput, 'mt-1')} />
        <span className="mt-0.5 block text-xs text-white/35">The member sees these on their call page and gets a notice when they change. General training and wellness guidance only — no medical advice.</span>
      </label>
      <label className={label}>
        Private team notes
        <textarea value={p} onChange={(e) => setP(e.target.value)} rows={4} maxLength={8000} className={cn(adminInput, 'mt-1')} />
        <span className="mt-0.5 block text-xs text-white/35">Never shown to the member.</span>
      </label>
      <label className={label}>
        Meeting link for this call
        <input type="url" value={u} onChange={(e) => setU(e.target.value)} maxLength={500} className={cn(adminInput, 'mt-1')} />
        <span className="mt-0.5 block text-xs text-white/35">Leave empty to use the coach&apos;s default link.</span>
      </label>
      <Submit busy={busy}>Save</Submit>
      <Msg msg={msg} />
    </form>
  )
}

// ─── Settings ──────────────────────────────────────────────────────────────

export interface AdminCoachingSettings {
  allowance: Record<Tier, number>
  extraContact: Record<Tier, boolean>
  program: Record<Tier, boolean>
  copy: { callsIntro: string; extraNote: string; planIntro: string; wellnessNote: string }
}

export function CoachingSettingsForm({ settings }: { settings: AdminCoachingSettings }) {
  const names = useTierLabels()
  const { busy, msg, send } = useSubmit()
  const [allowance, setAllowance] = useState(Object.fromEntries(TIERS.map((t) => [t, String(settings.allowance[t])])) as Record<Tier, string>)
  const [extra, setExtra] = useState(settings.extraContact)
  const [program, setProgram] = useState(settings.program)
  const [copy, setCopy] = useState(settings.copy)
  const copyField = (k: keyof AdminCoachingSettings['copy'], l: string) => (
    <label className={label}>
      {l}
      <textarea value={copy[k]} onChange={(e) => setCopy({ ...copy, [k]: e.target.value })} rows={2} maxLength={600} className={cn(adminInput, 'mt-1')} />
    </label>
  )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send(SETTINGS_API, 'PUT', {
          allowance: Object.fromEntries(TIERS.map((t) => [t, Math.max(0, Math.round(Number(allowance[t]) || 0))])),
          extraContact: extra,
          program,
          copy,
        })
      }}
      className="space-y-6"
      data-testid="coaching-settings"
    >
      <section className="glass rounded-2xl p-5">
        <h2 className="font-semibold">Per level</h2>
        <p className="mt-1 text-sm text-white/40">Calls are counted per calendar month (Clubhouse time zone) by the date of the call. Cancelled calls do not count; no-shows do.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-white/40">
                <th className="py-2 pr-4 font-medium">Level</th>
                <th className="py-2 pr-4 font-medium">Coaching calls a month</th>
                <th className="py-2 pr-4 font-medium">Show “contact us for another call”</th>
                <th className="py-2 font-medium">Custom training program</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {TIERS.map((t) => (
                <tr key={t}>
                  <td className="py-2 pr-4 font-medium">{names[t]}</td>
                  <td className="py-2 pr-4">
                    <input
                      type="number"
                      min={0}
                      max={31}
                      aria-label={`${names[t]} calls a month`}
                      value={allowance[t]}
                      onChange={(e) => setAllowance({ ...allowance, [t]: e.target.value })}
                      className={cn(adminInput, 'w-24')}
                    />
                  </td>
                  <td className="py-2 pr-4">
                    <input type="checkbox" aria-label={`${names[t]} contact us`} checked={extra[t]} onChange={(e) => setExtra({ ...extra, [t]: e.target.checked })} />
                  </td>
                  <td className="py-2">
                    <input type="checkbox" aria-label={`${names[t]} custom program`} checked={program[t]} onChange={(e) => setProgram({ ...program, [t]: e.target.checked })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="glass space-y-3 rounded-2xl p-5">
        <h2 className="font-semibold">Member-facing text</h2>
        <p className="text-sm text-white/40">Clear a box to go back to the standard line.</p>
        {copyField('callsIntro', 'Coaching calls page intro')}
        {copyField('extraNote', '“Want another call?” line (levels with contact us on)')}
        {copyField('planIntro', 'My training plan page intro')}
        {copyField('wellnessNote', 'Wellness note (both pages)')}
      </section>
      <div className="flex items-center gap-3">
        <Submit busy={busy}>Save settings</Submit>
        <Msg msg={msg} />
      </div>
    </form>
  )
}

// ─── Intakes + plans ───────────────────────────────────────────────────────

export function IntakeStatusForm({ id, status, teamNotes }: { id: string; status: string; teamNotes: string | null }) {
  const { busy, msg, send } = useSubmit()
  const [s, setS] = useState(status)
  const [n, setN] = useState(teamNotes ?? '')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send(PLAN_API, 'POST', { op: 'intake.status', id, status: s, teamNotes: n || null })
      }}
      className="glass space-y-3 rounded-2xl p-5"
    >
      <h2 className="font-semibold">Status</h2>
      <select value={s} onChange={(e) => setS(e.target.value)} className={adminInput} aria-label="Intake status">
        <option value="NEW">New</option>
        <option value="IN_PROGRESS">In progress</option>
        <option value="DELIVERED">Delivered</option>
        <option value="CLOSED">Closed</option>
      </select>
      <label className={label}>
        Team notes (never shown to the member)
        <textarea value={n} onChange={(e) => setN(e.target.value)} rows={4} className={cn(adminInput, 'mt-1')} />
      </label>
      <Submit busy={busy}>Save</Submit>
      <Msg msg={msg} />
    </form>
  )
}

/** Build a private program for one member: blank, or a copy of an existing program. */
export function CreatePlanForm({ userId, intakeId, programs, defaultTitle }: { userId?: string; intakeId?: string; programs: Array<{ id: string; title: string; private: boolean }>; defaultTitle?: string }) {
  const router = useRouter()
  const { busy, msg, send } = useSubmit()
  const [email, setEmail] = useState('')
  const [title, setTitle] = useState(defaultTitle ?? '')
  const [source, setSource] = useState('')
  const [note, setNote] = useState('')
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const r = await send<{ programId: string }>(
          PLAN_API,
          'POST',
          { op: 'plan.create', ...(userId ? { userId } : { email }), intakeId: intakeId ?? null, title: title || null, sourceProgramId: source || null, note: note || null },
          'Program created — opening the builder.',
        )
        if (r?.programId) router.push(`/admin/vip/fitness/programs/${r.programId}`)
      }}
      className="glass space-y-3 rounded-2xl p-5"
      data-testid="create-plan"
    >
      <h2 className="font-semibold">Build a program for {userId ? 'this member' : 'a member'}</h2>
      <p className="text-xs text-white/40">It starts as a draft in the program builder. Only this member will ever see it. Deliver it when it is ready.</p>
      {!userId && (
        <label className={label}>
          Member email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={cn(adminInput, 'mt-1')} />
        </label>
      )}
      <label className={label}>
        Start from
        <select value={source} onChange={(e) => setSource(e.target.value)} className={cn(adminInput, 'mt-1')}>
          <option value="">A blank program</option>
          {programs.map((p) => (
            <option key={p.id} value={p.id}>
              Copy of {p.title}
              {p.private ? ' (private)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} className={cn(adminInput, 'mt-1')} />
      </label>
      <label className={label}>
        Note for the member (optional, shown on My plan)
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} className={cn(adminInput, 'mt-1')} />
      </label>
      <Submit busy={busy}>Create and open the builder</Submit>
      <Msg msg={msg} />
    </form>
  )
}

export function PlanActions({ programId, userId, published, note, canRemove }: { programId: string; userId: string; published: boolean; note: string | null; canRemove: boolean }) {
  const { busy, msg, send } = useSubmit()
  const [n, setN] = useState(note ?? '')
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/admin/vip/fitness/programs/${programId}`} className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
          Open builder
        </Link>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send(PLAN_API, 'POST', { op: 'plan.deliver', programId }, published ? 'Sent again.' : 'Delivered.')}
          className="rounded-lg bg-brand-500/20 px-2.5 py-1 text-xs font-medium text-brand-200 hover:bg-brand-500/30 disabled:opacity-50"
        >
          {published ? 'Re-send ready notice' : 'Deliver to member'}
        </button>
        {canRemove ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => confirm('Take this program away from this member?') && void send(PLAN_API, 'POST', { op: 'plan.unassign', programId, userId }, 'Removed.')}
            className="rounded-lg bg-red-500/15 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25 disabled:opacity-50"
          >
            Remove from member
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => confirm('Delete this private program, with every week, day and workout, and the member’s progress on it?') && void send(PLAN_API, 'POST', { op: 'plan.delete', programId }, 'Deleted.')}
            className="rounded-lg bg-red-500/15 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25 disabled:opacity-50"
          >
            Delete program
          </button>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void send(PLAN_API, 'POST', { op: 'plan.note', programId, userId, note: n || null }, 'Note saved.')
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <label className="min-w-0 flex-1 text-xs text-white/50">
          Note for the member
          <input value={n} onChange={(e) => setN(e.target.value)} maxLength={2000} className={cn(adminInput, 'mt-1')} />
        </label>
        <Submit busy={busy} small tone="default">Save note</Submit>
      </form>
      <Msg msg={msg} />
    </div>
  )
}
