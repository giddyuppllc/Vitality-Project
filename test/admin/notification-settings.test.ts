import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { GET, PUT } from '@/app/api/admin/notifications/settings/route'
import { isNotificationEnabled } from '@/lib/notify'
import { NOTIFICATIONS } from '@/lib/notify/catalog'
import NotificationSettingsPage from '@/app/admin/notifications/settings/page'
import { makeUser, req, setSession } from '../helpers'

const put = (body: unknown) => PUT(req('http://localhost/api/admin/notifications/settings', { method: 'PUT', body }))

describe('admin notification settings', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'nset-admin', role: 'ADMIN' })
  })
  afterAll(async () => {
    await prisma.siteSetting.deleteMany({ where: { key: { in: ['notify.order.shipped.email', 'notify.admin.order_new.inapp', 'notify.stuckOrderDays'] } } })
    setSession(null)
  })

  it('lists every notification with a switch per channel', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const body = await (await GET()).json()
    expect(body.notifications).toHaveLength(NOTIFICATIONS.length)
    const expected = NOTIFICATIONS.reduce((n, d) => n + d.channels.length, 0)
    expect(Object.keys(body.toggles)).toHaveLength(expected)
    expect(body.toggles['notify.order.shipped.email']).toBe(true)
    expect(body.toggles['notify.order.processing.email']).toBe(false) // default off
    expect(body.stuckOrderDays).toBe(3)
  })

  it('switches a type off per channel, takes effect at once, and is audit-logged', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const res = await put({ toggles: { 'notify.order.shipped.email': false, 'notify.admin.order_new.inapp': false }, stuckOrderDays: 5 })
    expect(res.status).toBe(200)
    expect(await isNotificationEnabled('order.shipped', 'email')).toBe(false)
    expect(await isNotificationEnabled('admin.order_new', 'inapp')).toBe(false)
    expect(await isNotificationEnabled('admin.order_new', 'email')).toBe(true)
    expect((await (await GET()).json()).stuckOrderDays).toBe(5)
    const log = await prisma.auditLog.findFirst({ where: { action: 'settings.notifications', userId: admin.id }, orderBy: { createdAt: 'desc' } })
    expect(JSON.stringify(log?.metadata)).toContain('notify.order.shipped.email')

    await put({ toggles: { 'notify.order.shipped.email': true } })
    expect(await isNotificationEnabled('order.shipped', 'email')).toBe(true)
  })

  it('refuses anything that is not a notification switch', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    expect((await put({ toggles: { zelleEmail: false } })).status).toBe(400)
    expect((await put({ toggles: { 'notify.order.shipped.inapp': false } })).status).toBe(400) // no such channel
    expect((await put({ stuckOrderDays: 0 })).status).toBe(400)
    expect((await put({})).status).toBe(400)
  })

  it('customers cannot read or change it', async () => {
    const customer = await makeUser({ tag: 'nset-cust' })
    setSession(customer)
    expect((await GET()).status).toBe(401)
    expect((await put({ toggles: { 'notify.order.shipped.email': false } })).status).toBe(401)
  })

  it('the settings page renders for an admin', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const el = await NotificationSettingsPage()
    expect(el).toBeTruthy()
  })
})
