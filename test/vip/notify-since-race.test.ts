import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { notifySince } from '@/lib/vip/notification-center'

const KEY = 'vip.notify.since'

describe('notification centre first run', () => {
  // Leave the shared watermark exactly as found (other files' sweeps read it).
  let saved: { value: string } | null = null
  beforeAll(async () => {
    saved = await prisma.siteSetting.findUnique({ where: { key: KEY }, select: { value: true } })
  })
  afterAll(async () => {
    if (saved) await prisma.siteSetting.upsert({ where: { key: KEY }, update: { value: saved.value }, create: { key: KEY, value: saved.value } })
    else await prisma.siteSetting.deleteMany({ where: { key: KEY } })
  })

  it('simultaneous first runs never throw and agree on one watermark', async () => {
    await prisma.siteSetting.deleteMany({ where: { key: KEY } })
    const t0 = Date.now()
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => notifySince(new Date(t0 + i))))
    const distinct = new Set(results.map((d) => d.toISOString()))
    expect(distinct.size).toBe(1)
    expect(await prisma.siteSetting.count({ where: { key: KEY } })).toBe(1)
    // Later calls read the stored value.
    expect((await notifySince(new Date(t0 + 86_400_000))).toISOString()).toBe([...distinct][0])
  })
})
