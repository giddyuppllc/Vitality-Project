/**
 * Parse an admin filter date ("YYYY-MM-DD", from <input type="date">).
 * Returns null for anything else. endOfDay → 23:59:59.999 UTC of that day so
 * a "to" date includes the whole day.
 */
export function parseDateOnly(raw: string | null | undefined, opts: { endOfDay?: boolean } = {}): Date | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  const d = new Date(`${raw}T${opts.endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}
