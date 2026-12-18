import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { notifySince } from '@/lib/vip/notification-center'

describe('notification centre first run', () => {
  it('simultaneous first runs never throw and agree on one watermark', async () => {
    await prisma.siteSetting.deleteMany({ where: { key: 'vip.notify.since' } })
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => notifySince(new Date(Date.UTC(2026, 0, 1, 0, 0, i)))))
    const distinct = new Set(results.map((d) => d.toISOString()))
    expect(distinct.size).toBe(1)
    expect(await prisma.siteSetting.count({ where: { key: 'vip.notify.since' } })).toBe(1)
    // Later calls read the stored value.
    expect((await notifySince(new Date(Date.UTC(2030, 0, 1)))).toISOString()).toBe([...distinct][0])
  })
})
