import { zonedParts, zonedTimeToUtc } from '@/lib/vip/time'

/**
 * Bookable coaching slots — pure functions, no database.
 *
 * A coach's availability = recurring weekly windows (local wall-clock time in
 * the Clubhouse time zone) + one-off extra blocks, minus blackout days (a
 * blackout removes that day's weekly windows; extra blocks the team adds on
 * purpose still count). Each window is cut into slots of `slotMinutes` with
 * `bufferMinutes` between them. A slot is offered when it starts at least
 * `minNoticeHours` from now, no more than `horizonDays` ahead, and does not
 * overlap (buffer included) a call already holding the coach's time.
 */

export interface SlotCoach {
  slotMinutes: number
  bufferMinutes: number
  minNoticeHours: number
  horizonDays: number
}
export interface SlotWindow {
  weekday: number
  startMinute: number
  endMinute: number
}
export interface SlotRange {
  startsAt: Date
  endsAt: Date
}

const MIN = 60_000

/** Local "YYYY-MM-DD" of an instant in a zone. */
export function localDate(at: Date, tz: string): string {
  const z = zonedParts(at, tz)
  return `${z.year}-${String(z.month).padStart(2, '0')}-${String(z.day).padStart(2, '0')}`
}

/** "HH:MM" → minutes after midnight (null when invalid). */
export function parseHm(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim())
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return null
  return h * 60 + mi
}

export function fmtHm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** The UTC instant of local date "YYYY-MM-DD" + minutes in the zone. */
export function localToUtc(date: string, minutes: number, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return zonedTimeToUtc(y, m, d, Math.floor(minutes / 60), minutes % 60, tz)
}

/** [start, end) of the calendar month (in the zone) that contains `at`. */
export function monthBounds(at: Date, tz: string): { start: Date; end: Date; label: string } {
  const z = zonedParts(at, tz)
  const start = zonedTimeToUtc(z.year, z.month, 1, 0, 0, tz)
  const ny = z.month === 12 ? z.year + 1 : z.year
  const nm = z.month === 12 ? 1 : z.month + 1
  const end = zonedTimeToUtc(ny, nm, 1, 0, 0, tz)
  const label = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: tz }).format(at)
  return { start, end, label }
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

function cut(start: number, end: number, coach: SlotCoach, out: SlotRange[]) {
  const len = coach.slotMinutes * MIN
  const step = (coach.slotMinutes + coach.bufferMinutes) * MIN
  if (len <= 0) return
  for (let t = start; t + len <= end; t += step) out.push({ startsAt: new Date(t), endsAt: new Date(t + len) })
}

/** Does a slot collide with a held booking (buffer on both sides)? */
export function overlapsHeld(slot: SlotRange, held: SlotRange[], bufferMinutes: number): boolean {
  const buf = bufferMinutes * MIN
  return held.some((b) => slot.startsAt.getTime() < b.endsAt.getTime() + buf && slot.endsAt.getTime() + buf > b.startsAt.getTime())
}

export function buildSlots(a: {
  coach: SlotCoach
  windows: SlotWindow[]
  extras: SlotRange[]
  /** Local dates "YYYY-MM-DD" with no weekly windows. */
  blackouts: string[]
  /** Bookings that hold the coach's time (pending, confirmed, completed, no-show). */
  held: SlotRange[]
  now: Date
  tz: string
}): SlotRange[] {
  const { coach, tz, now } = a
  const earliest = now.getTime() + coach.minNoticeHours * 3600e3
  const latest = now.getTime() + coach.horizonDays * 86400e3
  const black = new Set(a.blackouts)
  const raw: SlotRange[] = []
  const first = localDate(now, tz)
  for (let i = 0; i <= coach.horizonDays + 1; i++) {
    const date = addDays(first, i)
    if (black.has(date)) continue
    const wd = weekdayOf(date)
    for (const w of a.windows) {
      if (w.weekday !== wd || w.endMinute <= w.startMinute) continue
      cut(localToUtc(date, w.startMinute, tz).getTime(), localToUtc(date, w.endMinute, tz).getTime(), coach, raw)
    }
  }
  for (const e of a.extras) cut(e.startsAt.getTime(), e.endsAt.getTime(), coach, raw)
  const seen = new Set<number>()
  return raw
    .filter((s) => s.startsAt.getTime() >= earliest && s.startsAt.getTime() <= latest)
    .filter((s) => !overlapsHeld(s, a.held, coach.bufferMinutes))
    .sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime())
    .filter((s) => {
      const k = s.startsAt.getTime()
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
}
