import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

// Server actions call revalidatePath, which needs a Next request store.
vi.mock('next/cache', async (orig) => ({
  ...(await orig<typeof import('next/cache')>()),
  revalidatePath: vi.fn(),
}))
import { NextRequest, NextResponse } from 'next/server'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { prisma } from '@/lib/prisma'
import { GET as settingsGET, POST as settingsPOST } from '@/app/api/admin/settings/route'
import { DELETE as taxDELETE, GET as taxGET, POST as taxPOST, PUT as taxPUT } from '@/app/api/admin/tax/route'
import { POST as affiliateApply } from '@/app/api/affiliate/apply/route'
import { addAffiliateManually } from '@/app/admin/affiliates/add-affiliate-action'
import { GET as refGET } from '@/app/r/[code]/route'
import { proxy } from '@/proxy'
import { setMaintenanceSnapshot, isMaintenanceExempt, loadMaintenance } from '@/lib/maintenance'
import { getSiteConfig, resolveSiteConfig, siteConfigSnapshot, SITE_CONFIG_KEYS } from '@/lib/site-settings'
import { defaultReplyTo } from '@/lib/email'
import { adminEmailAddress } from '@/lib/notify'
import { calculateTaxAsync, STATE_TAX_RATES } from '@/lib/tax'
import { wholesaleOrderReceived } from '@/lib/email-templates'
import { mintSessionToken } from '@/lib/vip/session'
import { SESSION_COOKIE_NAME } from '@/lib/auth'
import { makeUser, params, req, setSession } from '../helpers'

const ENV_KEYS = ['ADMIN_EMAIL', 'OWNER_SMS_NUMBER', 'FULFILLMENT_EMAIL', 'EMAIL_REPLY_TO', 'COMPANY_ADDRESS', 'AFFILIATE_COOKIE_DAYS']
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
function restoreEnv() {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
}

async function clearSettings() {
  await prisma.siteSetting.deleteMany({ where: { key: { in: [...SITE_CONFIG_KEYS] } } })
  await prisma.siteSetting.deleteMany({ where: { OR: [{ key: { startsWith: 'taxRate.' } }, { key: 'taxB2BExempt' }] } })
  setMaintenanceSnapshot(false, '')
}

let admin: { id: string; email: string }
const asAdmin = () => setSession({ ...admin, role: 'ADMIN' })
const save = (body: Record<string, unknown>) =>
  settingsPOST(req('http://localhost/api/admin/settings', { method: 'POST', body }))

beforeAll(async () => {
  admin = await makeUser({ tag: 'sw-admin', role: 'ADMIN' })
  await clearSettings()
})
afterEach(() => {
  restoreEnv()
  setSession(null)
})
afterAll(async () => {
  await clearSettings()
  restoreEnv()
})

describe('maintenance mode (store only)', () => {
  const STORE = 'vitalityproject.global'
  const call = (host: string, pathname: string, headers: Record<string, string> = {}) =>
    Promise.resolve(proxy(new NextRequest(new URL(pathname, `http://${host}`), { headers: { host, ...headers } })))
  const isPassthrough = (res: Response) => res.headers.get('x-middleware-next') === '1'
  const adminCookie = async (role: string) =>
    `${SESSION_COOKIE_NAME}=${await mintSessionToken({ id: `zz-sw-${role}`, email: `zz-sw-${role}@example.invalid`, name: null, role })}`

  afterAll(async () => {
    asAdmin()
    await save({ maintenanceMode: '' })
  })

  it('off: the store passes straight through (synchronously, no database)', async () => {
    asAdmin()
    await save({ maintenanceMode: '' })
    const res = proxy(new NextRequest(new URL('/', `http://${STORE}`), { headers: { host: STORE } }))
    expect(res).toBeInstanceOf(NextResponse)
    expect(isPassthrough(res as NextResponse)).toBe(true)
  })

  it('on: visitors get a 503 noindex page; store APIs a 503 JSON', async () => {
    asAdmin()
    expect((await save({ maintenanceMode: 'true', siteName: 'ZZ Vitality' })).status).toBe(200)
    expect(await loadMaintenance()).toBe(true)

    const page = await call(STORE, '/products')
    expect(page.status).toBe(503)
    expect(page.headers.get('x-robots-tag')).toContain('noindex')
    expect(page.headers.get('cache-control')).toBe('no-store')
    const html = await page.text()
    expect(html).toContain('back shortly')
    expect(html).toContain('ZZ Vitality')
    expect(html).toContain('noindex')

    const api = await call(STORE, '/api/checkout')
    expect(api.status).toBe(503)
    expect((await api.json()).error).toMatch(/maintenance/i)

    // a customer session is still gated
    expect((await call(STORE, '/', { cookie: await adminCookie('CUSTOMER') })).status).toBe(503)
  })

  it('on: a signed-in admin still sees the store', async () => {
    setMaintenanceSnapshot(true)
    const res = await call(STORE, '/products', { cookie: await adminCookie('ADMIN') })
    expect(res.status).not.toBe(503)
    expect(isPassthrough(res)).toBe(true)
  })

  it('on: admin, sign-in, health, cron, webhooks and static files keep working', async () => {
    setMaintenanceSnapshot(true)
    for (const p of ['/auth/login', '/api/auth/session', '/api/admin/settings', '/api/health', '/api/cron/daily', '/api/webhooks/resend', '/logo-white.png', '/manifest.json']) {
      const res = await call(STORE, p)
      expect(res.status, p).not.toBe(503)
    }
    // /admin pages: the normal admin guard (login redirect), not the maintenance page
    const adminPage = await call(STORE, '/admin/settings')
    expect(adminPage.status).not.toBe(503)
    expect(adminPage.headers.get('location')).toContain('/auth/login')
    expect(isMaintenanceExempt('/admin')).toBe(true)
    expect(isMaintenanceExempt('/administrator')).toBe(false)
    expect(isMaintenanceExempt('/shop')).toBe(false)
  })

  it('on: the .vip clubhouse is not affected', async () => {
    setMaintenanceSnapshot(true)
    const res = await call('vitalityproject.vip', '/')
    expect(res.status).not.toBe(503)
  })

  it('turning it off lifts the page at once', async () => {
    asAdmin()
    await save({ maintenanceMode: '' })
    expect((await call(STORE, '/products')).status).not.toBe(503)
  })
})

describe('affiliate cookie days', () => {
  it('precedence: admin setting → AFFILIATE_COOKIE_DAYS → 30', () => {
    delete process.env.AFFILIATE_COOKIE_DAYS
    expect(resolveSiteConfig({}).affiliateCookieDays).toBe(30)
    process.env.AFFILIATE_COOKIE_DAYS = '45'
    expect(resolveSiteConfig({}).affiliateCookieDays).toBe(45)
    expect(resolveSiteConfig({ affiliateCookieDays: '7' }).affiliateCookieDays).toBe(7)
    expect(resolveSiteConfig({ affiliateCookieDays: 'abc' }).affiliateCookieDays).toBe(45)
    expect(resolveSiteConfig({ affiliateCookieDays: '0' }).affiliateCookieDays).toBe(45)
  })

  it('the referral link sets cookies for the saved number of days', async () => {
    const user = await makeUser({ tag: 'sw-aff-cookie' })
    const code = `ZZCK${Date.now().toString(36).toUpperCase()}`
    await prisma.affiliate.create({ data: { userId: user.id, code, status: 'ACTIVE' } })
    asAdmin()
    expect((await save({ affiliateCookieDays: '12' })).status).toBe(200)
    const res = await refGET(req(`http://vitalityproject.global/r/${code}`), params({ code }))
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('aff_code='))
    expect(cookie).toContain(`Max-Age=${12 * 86400}`)
    await save({ affiliateCookieDays: '' })
  })

  it('rejects out-of-range days', async () => {
    asAdmin()
    expect((await save({ affiliateCookieDays: '400' })).status).toBe(400)
    expect((await save({ affiliateCookieDays: '2.5' })).status).toBe(400)
  })
})

describe('default commission rate', () => {
  it('new affiliates start at the saved default; existing ones keep their rate', async () => {
    const existingUser = await makeUser({ tag: 'sw-aff-old' })
    const existing = await prisma.affiliate.create({
      data: { userId: existingUser.id, code: `ZZOLD${Date.now().toString(36).toUpperCase()}`, commissionRate: 0.2 },
    })
    asAdmin()
    expect((await save({ defaultCommissionRate: '12.5' })).status).toBe(200)

    // self-serve application
    const applicant = await makeUser({ tag: 'sw-aff-new' })
    setSession(applicant)
    expect((await affiliateApply(req('http://localhost/api/affiliate/apply', { body: { paypalEmail: null } }))).status).toBe(200)
    const created = await prisma.affiliate.findUniqueOrThrow({ where: { userId: applicant.id } })
    expect(created.commissionRate).toBeCloseTo(0.125)

    // admin adds one by hand
    const manual = await makeUser({ tag: 'sw-aff-manual' })
    asAdmin()
    const fd = new FormData()
    fd.set('email', manual.email)
    const out = await addAffiliateManually(null, fd)
    expect(out?.ok).toBe(true)
    expect(out?.message).toContain('12.5%')
    expect((await prisma.affiliate.findUniqueOrThrow({ where: { userId: manual.id } })).commissionRate).toBeCloseTo(0.125)

    expect((await prisma.affiliate.findUniqueOrThrow({ where: { id: existing.id } })).commissionRate).toBe(0.2)
    await save({ defaultCommissionRate: '' })
    expect((await getSiteConfig()).defaultCommissionRate).toBe(0.1)
  })

  it('rejects a percent outside 0–100', async () => {
    asAdmin()
    expect((await save({ defaultCommissionRate: '150' })).status).toBe(400)
    expect((await save({ defaultCommissionRate: '-1' })).status).toBe(400)
  })
})

describe('site email / reply-to', () => {
  it('reply-to precedence: reply-to setting → contact email → EMAIL_REPLY_TO → vital@', async () => {
    delete process.env.EMAIL_REPLY_TO
    expect(await defaultReplyTo()).toBe('vital@vitalityproject.global')
    process.env.EMAIL_REPLY_TO = 'zz-env-reply@example.invalid'
    expect(await defaultReplyTo()).toBe('zz-env-reply@example.invalid')
    asAdmin()
    await save({ siteEmail: 'zz-site@example.invalid' })
    expect(await defaultReplyTo()).toBe('zz-site@example.invalid')
    await save({ emailReplyTo: 'zz-reply@example.invalid' })
    expect(await defaultReplyTo()).toBe('zz-reply@example.invalid')
    await save({ siteEmail: '', emailReplyTo: '' })
    expect(await defaultReplyTo()).toBe('zz-env-reply@example.invalid')
  })

  it('contact email and site name feed the email shell', async () => {
    asAdmin()
    await save({ siteName: 'ZZ Brand Name', siteEmail: 'zz-contact@example.invalid' })
    await getSiteConfig()
    const html = wholesaleOrderReceived({
      orderNumber: 'ZZ-1',
      contactName: 'ZZ',
      businessName: 'ZZ Biz',
      paymentMethod: 'paylink',
      subtotal: 100,
      items: [],
      shippingAddress: { name: 'ZZ', line1: '1 Way', city: 'Tampa', state: 'FL', zip: '33601' },
    }).html
    expect(html).toContain('ZZ BRAND NAME')
    expect(html).toContain('© ')
    expect(html).toContain('ZZ Brand Name. All rights reserved.')
    await save({ siteName: '', siteEmail: '' })
    expect(siteConfigSnapshot().siteName).toBe('The Vitality Project')
  })

  it('rejects an invalid email', async () => {
    asAdmin()
    const res = await save({ siteEmail: 'not-an-email' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('Contact email')
  })
})

describe('bank transfer details (wholesale only)', () => {
  const base = {
    orderNumber: 'ZZ-BANK',
    contactName: 'ZZ',
    businessName: 'ZZ Biz',
    paymentMethod: 'zelle' as const,
    subtotal: 500_000,
    items: [],
    shippingAddress: { name: 'ZZ', line1: '1 Way', city: 'Tampa', state: 'FL', zip: '33601' },
  }

  it('hidden until routing AND account are filled in', () => {
    expect(resolveSiteConfig({ achRouting: '111000025' }).bank.ach).toBeNull()
    expect(resolveSiteConfig({ wireAccount: '9988' }).bank.wire).toBeNull()
    const both = resolveSiteConfig({ achRouting: '111000025', achAccount: '123456789', achBankName: 'ZZ Bank' }).bank
    expect(both.ach).toMatchObject({ routing: '111000025', account: '123456789', bankName: 'ZZ Bank' })
    expect(both.wire).toBeNull()
  })

  it('wholesale order email shows them when filled, nothing when blank', async () => {
    asAdmin()
    await save({ achRouting: '111000025', achAccount: '123456789', achBankName: 'ZZ Bank', wireRouting: '', wireAccount: '' })
    const { bank } = await getSiteConfig()
    const filled = wholesaleOrderReceived({ ...base, bank })
    expect(filled.html).toContain('ACH transfer')
    expect(filled.html).toContain('111000025')
    expect(filled.text).toContain('123456789')
    expect(filled.html).not.toContain('Wire transfer')

    const blank = wholesaleOrderReceived({ ...base, bank: resolveSiteConfig({}).bank })
    expect(blank.html).not.toContain('ACH transfer')
    expect(blank.text).not.toContain('bank transfer')
    await save({ achRouting: '', achAccount: '', achBankName: '' })
  })

  it('retail checkout never reads the bank details', () => {
    const root = path.resolve(__dirname, '../../src')
    for (const f of ['app/api/checkout/route.ts', 'app/api/checkout-zelle/route.ts', 'app/(store)/checkout/page.tsx']) {
      let src = ''
      try {
        src = readFileSync(path.join(root, f), 'utf8')
      } catch {
        continue
      }
      expect(src, f).not.toMatch(/\.bank\b|BankTransferDetails|achRouting|wireRouting/)
    }
  })
})

describe('sales tax screen', () => {
  const st = 'NV'
  it('per-state override: set, used at checkout, validated, removed', async () => {
    asAdmin()
    const builtIn = STATE_TAX_RATES[st]
    expect(await calculateTaxAsync(10_000, st)).toBe(Math.round(10_000 * builtIn))

    const set = await taxPOST(req('http://localhost/api/admin/tax', { method: 'POST', body: { state: 'nv', ratePercent: 7.25 } }))
    expect(set.status).toBe(200)
    expect(await calculateTaxAsync(10_000, st)).toBe(725)

    const listed = await (await taxGET()).json()
    expect(listed.overrides[st]).toBeCloseTo(0.0725)
    expect(listed.defaults[st]).toBe(builtIn)

    for (const bad of [25, -1, 'x', '']) {
      const r = await taxPOST(req('http://localhost/api/admin/tax', { method: 'POST', body: { state: st, ratePercent: bad } }))
      expect(r.status, String(bad)).toBe(400)
    }
    expect((await taxPOST(req('http://localhost/api/admin/tax', { method: 'POST', body: { state: 'ZZ', ratePercent: 5 } }))).status).toBe(400)

    const log = await prisma.auditLog.findFirst({ where: { action: 'settings.update', userId: admin.id }, orderBy: { createdAt: 'desc' } })
    expect(JSON.parse(String(log!.metadata)).changes[0]).toMatchObject({ key: `taxRate.${st}`, to: '7.25%' })

    expect((await taxDELETE(req('http://localhost/api/admin/tax', { method: 'DELETE', body: { state: st } }))).status).toBe(200)
    expect(await calculateTaxAsync(10_000, st)).toBe(Math.round(10_000 * builtIn))
  })

  it('business orders exempt toggle', async () => {
    asAdmin()
    expect(await calculateTaxAsync(10_000, 'FL', { organizationId: 'zz-org' })).toBe(600)
    expect((await taxPUT(req('http://localhost/api/admin/tax', { method: 'PUT', body: { b2bExempt: true } }))).status).toBe(200)
    expect(await calculateTaxAsync(10_000, 'FL', { organizationId: 'zz-org' })).toBe(0)
    expect(await calculateTaxAsync(10_000, 'FL')).toBe(600) // retail still taxed
    expect((await (await taxGET()).json()).b2bExempt).toBe(true)
    await taxPUT(req('http://localhost/api/admin/tax', { method: 'PUT', body: { b2bExempt: false } }))
    expect(await calculateTaxAsync(10_000, 'FL', { organizationId: 'zz-org' })).toBe(600)
  })

  it('admins only', async () => {
    setSession(null)
    expect((await taxGET()).status).toBe(401)
    expect((await taxPUT(req('http://localhost/api/admin/tax', { method: 'PUT', body: { b2bExempt: true } }))).status).toBe(401)
  })
})

describe('alerts & contacts', () => {
  it('with no admin setting, every value equals the env var / old default', () => {
    process.env.ADMIN_EMAIL = 'vital@vitalityproject.global'
    process.env.FULFILLMENT_EMAIL = 'vital@vitalityproject.global'
    delete process.env.OWNER_SMS_NUMBER
    delete process.env.COMPANY_ADDRESS
    const c = resolveSiteConfig({})
    expect(c.adminEmail).toBe('vital@vitalityproject.global')
    expect(c.fulfillmentEmail).toBe('vital@vitalityproject.global')
    expect(c.ownerSmsNumber).toBeNull()
    expect(c.companyAddress).toBe('The Vitality Project · Research-grade peptides · Florida, USA')
    delete process.env.ADMIN_EMAIL
    delete process.env.FULFILLMENT_EMAIL
    expect(resolveSiteConfig({}).adminEmail).toBeNull()
    expect(resolveSiteConfig({}).fulfillmentEmail).toBe('vital@vitalityproject.global')
  })

  it('admin setting beats the env var; blank falls back', async () => {
    process.env.ADMIN_EMAIL = 'zz-env-admin@example.invalid'
    process.env.OWNER_SMS_NUMBER = '+15550100000'
    process.env.FULFILLMENT_EMAIL = 'zz-env-ful@example.invalid'
    process.env.COMPANY_ADDRESS = 'ZZ Env Address'
    expect(await adminEmailAddress()).toBe('zz-env-admin@example.invalid')
    asAdmin()
    const res = await save({
      adminEmail: 'zz-owner@example.invalid',
      ownerSmsNumber: '+1 555 010 0199',
      fulfillmentEmail: 'zz-ful@example.invalid',
      companyAddress: 'ZZ Setting Address',
    })
    expect(res.status).toBe(200)
    expect(await adminEmailAddress()).toBe('zz-owner@example.invalid')
    const c = await getSiteConfig()
    expect(c).toMatchObject({
      ownerSmsNumber: '+1 555 010 0199',
      fulfillmentEmail: 'zz-ful@example.invalid',
      companyAddress: 'ZZ Setting Address',
    })

    const log = await prisma.auditLog.findFirst({ where: { action: 'settings.update', userId: admin.id }, orderBy: { createdAt: 'desc' } })
    expect(JSON.parse(String(log!.metadata)).changes).toContainEqual({ key: 'adminEmail', from: null, to: 'zz-owner@example.invalid' })

    // GET tells the page what blank means
    const got = await (await settingsGET()).json()
    expect(got.adminEmail).toBe('zz-owner@example.invalid')
    expect(got.__defaults.adminEmail).toBe('zz-env-admin@example.invalid')

    await save({ adminEmail: '', ownerSmsNumber: '', fulfillmentEmail: '', companyAddress: '' })
    expect(await adminEmailAddress()).toBe('zz-env-admin@example.invalid')
    expect((await getSiteConfig()).ownerSmsNumber).toBe('+15550100000')
  })

  it('no process.env reads of these left outside the helper', () => {
    const root = path.resolve(__dirname, '../../src')
    const files = [
      'lib/email.ts',
      'lib/sms.ts',
      'lib/fulfillment.ts',
      'lib/email-templates.ts',
      'lib/notify/index.ts',
      'lib/notify/jobs.ts',
      'lib/affiliate-tracking.ts',
      'app/api/affiliate/track/route.ts',
      'app/api/checkout/route.ts',
      'app/api/business/apply/route.ts',
      'app/api/affiliate/apply/route.ts',
    ]
    for (const f of files) {
      const src = readFileSync(path.join(root, f), 'utf8')
      expect(src, f).not.toMatch(/process\.env\.(ADMIN_EMAIL|FULFILLMENT_EMAIL|COMPANY_ADDRESS|AFFILIATE_COOKIE_DAYS)\b/)
    }
  })
})
