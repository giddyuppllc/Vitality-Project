/**
 * Calendar file for a coaching call (RFC 5545, written by hand — no library).
 * Like the session files, the meeting link is NOT in it: calendars sync to
 * other devices and services. The entry links back to the call's page in the
 * Clubhouse, where the member finds the link.
 */

function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
}

function stamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function fold(line: string): string {
  const out: string[] = []
  let rest = line
  while (Buffer.byteLength(rest, 'utf8') > 75) {
    let cut = 75
    while (Buffer.byteLength(rest.slice(0, cut), 'utf8') > 75) cut--
    out.push(rest.slice(0, cut))
    rest = ` ${rest.slice(cut)}`
  }
  out.push(rest)
  return out.join('\r\n')
}

export function bookingIcs(
  b: { id: string; startsAt: Date; endsAt: Date; status: string; updatedAt: Date; agenda?: string | null },
  coachName: string,
  pageUrl: string,
  now = new Date(),
): string {
  const cancelled = b.status === 'CANCELLED'
  const desc = [b.agenda?.trim() ? `Agenda: ${b.agenda.trim()}` : null, `Your call in the Clubhouse: ${pageUrl}`].filter(Boolean).join('\n\n')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//The Vitality Project//Clubhouse coaching//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${cancelled ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT',
    `UID:coaching-${b.id}@vitalityproject.vip`,
    `SEQUENCE:${cancelled ? 1 : 0}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    `DTSTAMP:${stamp(now)}`,
    `LAST-MODIFIED:${stamp(b.updatedAt)}`,
    `DTSTART:${stamp(b.startsAt)}`,
    `DTEND:${stamp(b.endsAt)}`,
    `SUMMARY:${esc(`Coaching call with ${coachName}`)}`,
    `DESCRIPTION:${esc(desc)}`,
    `URL:${pageUrl}`,
    'LOCATION:The Vitality Project Clubhouse',
    ...(cancelled ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT30M', `DESCRIPTION:${esc(`Coaching call with ${coachName}`)}`, 'END:VALARM']),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return `${lines.map(fold).join('\r\n')}\r\n`
}
