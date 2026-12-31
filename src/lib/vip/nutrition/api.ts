import { resolveTimeZone, todayIn } from '@/lib/vip/fitness/profile'

export { readBody, fitnessRateLimit as nutritionRateLimit, fitnessError as nutritionError } from '@/lib/vip/fitness/api'

/** The member's "today" (their own zone; a zone the browser reports is remembered). */
export async function memberToday(userId: string, tz?: unknown): Promise<string> {
  return todayIn(await resolveTimeZone(userId, tz))
}
