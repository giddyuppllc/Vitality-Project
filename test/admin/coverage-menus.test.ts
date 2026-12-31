import { beforeAll, describe, expect, it } from 'vitest'
import { PUT as contentPUT, DELETE as contentDELETE } from '@/app/api/admin/content/[id]/route'
import { getContent } from '@/lib/site-content'
import { contentBlock, menuGroups, menuList, MENU_CATEGORIES } from '@/lib/site-content-defs'
import { makeUser, params, req, setSession } from '../helpers'

const put = (id: string, values: unknown) => contentPUT(req('http://localhost/x', { method: 'PUT', body: { values } }), params({ id }))

describe('editable menus (top menu and footer links)', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'menu-admin', role: 'ADMIN' })
  })

  it('the shipped menus are the links the store had', () => {
    const nav = menuGroups(menuList(contentBlock('site.navMenu')!.defaults, 'items'))
    expect(nav.map((g) => g.group || g.items[0].label)).toEqual(['Shop', 'Learn', 'Membership', 'Blog', 'About'])
    expect(nav[0].items.map((i) => i.href)).toEqual(['/products', '/stacks', MENU_CATEGORIES])
    const foot = menuGroups(menuList(contentBlock('site.footerMenu')!.defaults, 'items'))
    expect(foot.map((g) => g.group)).toEqual(['Shop', 'Learn', 'Company'])
    expect(foot[2].items.map((i) => i.href)).toContain('/terms')
  })

  it('saves order, groups, hidden links and the highlight; validates links', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const items = [
      { label: 'ZZ Partners', href: '/partners', group: '' , accent: true },
      { label: 'ZZ Shop all', href: '/products', group: 'ZZ Shop' },
      { label: 'Categories', href: '@categories', group: 'ZZ Shop' },
      { label: 'ZZ Old', href: '/old', group: '', hidden: true },
      { label: 'ZZ Elsewhere', href: 'https://vitalityproject.vip/', group: 'ZZ More' },
    ]
    expect((await put('site.navMenu', { items })).status).toBe(200)
    const saved = menuList(await getContent('site.navMenu'), 'items')
    expect(saved.map((i) => i.label)).toEqual(items.map((i) => i.label))
    const groups = menuGroups(saved)
    expect(groups.map((g) => g.group || g.items[0].label)).toEqual(['ZZ Partners', 'ZZ Shop', 'ZZ More']) // hidden link left out
    expect(groups[0].items[0].accent).toBe(true)

    for (const bad of ['javascript:alert(1)', '//evil.example', 'http://insecure.invalid', '']) {
      expect((await put('site.navMenu', { items: [{ label: 'ZZ', href: bad, group: '' }] })).status, bad).toBe(400)
    }
    expect((await put('site.navMenu', { items: [{ label: 'x'.repeat(41), href: '/a', group: '' }] })).status).toBe(400)
    // the footer has no highlight option: it is dropped, not stored
    expect((await put('site.footerMenu', { items: [{ label: 'ZZ A', href: '/a', group: 'Col', accent: true }] })).status).toBe(200)
    expect(menuList(await getContent('site.footerMenu'), 'items')[0].accent).toBeUndefined()

    await contentDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id: 'site.navMenu' }))
    await contentDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id: 'site.footerMenu' }))
    expect(menuList(await getContent('site.navMenu'), 'items')).toEqual(menuList(contentBlock('site.navMenu')!.defaults, 'items'))
  })
})
