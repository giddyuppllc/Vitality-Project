import { createHash } from 'node:crypto'
import { markSeen, notify, unseen } from './notification-center'
import { sweepOpts } from './notification-events'
import { sweepRewards } from './notification-sweeps'
import { GLOBAL_LINKS } from './links'
import { formatEventTime } from './emails'

/**
 * Inline triggers called from API routes. Each one is best-effort and never
 * throws; the 15-minute sweep (cron vip-lifecycle) delivers anything an
 * inline call missed, and the delivery keys stop it twice.
 */

export { notifyRsvpActivity, notifyEventActivity, notifyEventUpdated } from './notification-events'

/** After a member redeems or the team handles a redemption. */
export async function notifyRewardsActivity(userId?: string): Promise<void> {
  try {
    await sweepRewards(await sweepOpts(), userId ? { userId } : {})
  } catch (err) {
    console.error('[vip/notify] rewards activity failed:', err)
  }
}

/** "Chrome on macOS" from a user-agent string (coarse on purpose). */
export function describeDevice(ua: string): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser'
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'an unknown system'
  return `${browser} on ${os}`
}

/**
 * Sign-in from a browser/device the member has not used on the clubhouse
 * before. The first sign-in after go-live only records the device.
 */
export async function notifyNewDevice(userId: string, userAgent: string | null, now = new Date()): Promise<'known' | 'baseline' | 'notified'> {
  try {
    const device = describeDevice(userAgent ?? '')
    const print = createHash('sha256').update(`${userId}:${device}`).digest('hex').slice(0, 24)
    const kind = `device:${userId}`
    const fresh = await unseen(kind, [print])
    if (!fresh.length) {
      return 'known'
    }
    await markSeen(kind, [print])
    const tz = 'America/New_York'
    await notify({
      type: 'security.new_device',
      userId,
      scope: print,
      inApp: { title: 'New sign-in to your account', body: `${device}, ${formatEventTime(now, tz)}.`, href: '/settings' },
      email: () => ({
        subject: 'New sign-in to your Clubhouse account',
        heading: 'New sign-in.',
        paragraphs: [
          `Your Clubhouse account was just signed in to from ${device}.`,
          'If this was you, there is nothing to do. If it was not, reset your password now and reply to this email.',
        ],
        rows: [['When', formatEventTime(now, tz)], ['Device', device]],
        cta: { label: 'Reset your password', href: GLOBAL_LINKS.resetPassword() },
      }),
    })
    return 'notified'
  } catch (err) {
    console.error('[vip/notify] new device failed:', err)
    return 'known'
  }
}
