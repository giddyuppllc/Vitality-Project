import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as settingsPOST, GET as settingsGET } from '@/app/api/admin/settings/route'
import { getSiteConfig, resolveSiteConfig } from '@/lib/site-settings'
import { runStockNotifications } from '@/lib/notify/jobs'
import { makeUser, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('low-stock alert level setting', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'ls-admin', role: 'ADMIN' })
  })
  afterAll(async () => {
    await prisma.siteSetting.deleteMany({ where: { key: 'lowStockThreshold' } })
  })
  const save = (body: Record<string, unknown>) => settingsPOST(req('http://localhost/api/admin/settings', { method: 'POST', body }))

  it('defaults to 5 and ignores junk', () => {
    expect(resolveSiteConfig({}).lowStockThreshold).toBe(5)
    expect(resolveSiteConfig({ lowStockThreshold: 'x' }).lowStockThreshold).toBe(5)
    expect(resolveSiteConfig({ lowStockThreshold: '0' }).lowStockThreshold).toBe(0)
  })

  it('is saved from Settings, validated, shown as a default, and drives the stock job', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    expect((await save({ lowStockThreshold: '-3' })).status).toBe(400)
    expect((await save({ lowStockThreshold: '2000' })).status).toBe(400)
    expect((await (await settingsGET()).json()).__defaults.lowStockThreshold).toBe('5')

    expect((await save({ lowStockThreshold: '20' })).status).toBe(200)
    expect((await getSiteConfig()).lowStockThreshold).toBe(20)
    // Same level, only our product moves across it: the low count moves by exactly one.
    const p = await prisma.product.create({ data: { name: `ZZ LS ${uniq()}`, slug: `zz-ls-${uniq()}`, description: 'x', price: 1000, status: 'ACTIVE', inventory: 21 } })
    const above = await runStockNotifications()
    await prisma.product.update({ where: { id: p.id }, data: { inventory: 20 } })
    const at = await runStockNotifications()
    expect(at.lowSkus).toBe(above.lowSkus + 1)
    await prisma.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } })
  })
})
