import { prisma } from '@/lib/prisma'

/**
 * A short summary of the member's own Clubhouse fitness data, added to the
 * clubhouse assistant's system prompt ONLY when the admin turns on "Use
 * member context" for it. Own data only, and nothing identifying beyond the
 * first name: current programs, the last 14 days of check-ins, and finished
 * workouts in that window. Empty string when there is nothing to say.
 */
export async function memberContextSummary(userId: string, firstName: string | null, now = new Date()): Promise<string> {
  const since = new Date(now.getTime() - 14 * 86_400_000)
  const sinceDay = since.toISOString().slice(0, 10)
  const [enrollments, checkins, workouts] = await Promise.all([
    prisma.vipProgramEnrollment.findMany({
      where: { userId, status: { in: ['ACTIVE', 'PAUSED'] } },
      select: { status: true, startedAt: true, program: { select: { title: true, level: true } } },
      orderBy: { startedAt: 'desc' },
      take: 3,
    }),
    prisma.vipCheckin.findMany({
      where: { userId, date: { gte: sinceDay } },
      select: { sleepHours: true, waterMl: true, steps: true, mood: true, energy: true, workoutDone: true },
    }),
    prisma.vipWorkoutLog.count({ where: { userId, finishedAt: { gte: since } } }),
  ])
  const lines: string[] = []
  for (const e of enrollments) {
    const weeks = Math.max(1, Math.ceil((now.getTime() - e.startedAt.getTime()) / (7 * 86_400_000)))
    lines.push(`- Program: ${e.program.title}${e.program.level ? ` (${e.program.level})` : ''}, ${e.status === 'PAUSED' ? 'paused' : `week ${weeks}`}`)
  }
  if (checkins.length) {
    const avg = (xs: (number | null)[]) => {
      const v = xs.filter((x): x is number => typeof x === 'number')
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
    }
    const sleep = avg(checkins.map((c) => c.sleepHours))
    const water = avg(checkins.map((c) => c.waterMl))
    const steps = avg(checkins.map((c) => c.steps))
    const mood = avg(checkins.map((c) => c.mood))
    const energy = avg(checkins.map((c) => c.energy))
    const parts = [
      `${checkins.length} check-ins`,
      sleep !== null ? `average sleep ${sleep.toFixed(1)} h` : null,
      water !== null ? `water ${Math.round(water)} ml/day` : null,
      steps !== null ? `${Math.round(steps).toLocaleString('en-US')} steps/day` : null,
      mood !== null ? `mood ${mood.toFixed(1)}/5` : null,
      energy !== null ? `energy ${energy.toFixed(1)}/5` : null,
    ].filter(Boolean)
    lines.push(`- Last 14 days: ${parts.join(', ')}`)
  }
  if (workouts) lines.push(`- Workouts finished in the last 14 days: ${workouts}`)
  if (!lines.length) return ''
  return [
    `About the member you are talking to${firstName ? ` (${firstName})` : ''}, from their own Clubhouse logs. Use it only to make general wellness suggestions more relevant; do not repeat it back unless asked:`,
    ...lines,
  ].join('\n')
}
