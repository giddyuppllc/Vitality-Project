import { beforeAll, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { PUT as contentPUT, DELETE as contentDELETE } from '@/app/api/admin/content/[id]/route'
import FaqPage, { generateMetadata as faqMeta } from '@/app/(store)/faq/page'
import AboutPage from '@/app/(store)/about/page'
import ResearchPage from '@/app/(store)/research/page'
import { RichText } from '@/components/store/rich-text'
import { makeUser, params, req, setSession } from '../helpers'

const put = (id: string, values: unknown) => contentPUT(req('http://localhost/x', { method: 'PUT', body: { values } }), params({ id }))
const html = async (p: Promise<ReactElement> | ReactElement) => renderToStaticMarkup(await p)

describe('editable info pages (FAQ, About, Research, Contact)', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'info-admin', role: 'ADMIN' })
  })

  it('with nothing saved the pages show their shipped copy', async () => {
    const faq = await html(FaqPage())
    expect(faq).toContain('Frequently Asked')
    expect(faq).toContain('Why no credit card processing?')
    expect(await html(AboutPage())).toContain('Built for serious researchers.')
    const research = await html(ResearchPage())
    expect(research).toContain('Research Landscape')
    expect(research).toContain('not approved for human use') // the fixed notice
  })

  it('FAQ questions save in order under their groups; the metadata follows', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const faqs = [
      { group: 'ZZ Second', q: 'ZZ Q2?', a: 'ZZ A2 with a [link](/membership).' },
      { group: 'ZZ First', q: 'ZZ Q1?', a: 'ZZ A1\n\n- one\n- two' },
      { group: 'ZZ Second', q: 'ZZ Q3?', a: 'ZZ A3' },
    ]
    expect((await put('page.faq', { faqs, seoTitle: 'ZZ FAQ title' })).status).toBe(200)
    const out = await html(FaqPage())
    expect(out.indexOf('ZZ Second')).toBeLessThan(out.indexOf('ZZ First'))
    expect(out.indexOf('ZZ Q3?')).toBeLessThan(out.indexOf('ZZ First')) // grouped with its heading
    expect(out).toMatch(/<a[^>]*href="\/membership"/)
    expect(out).toContain('<li>one</li>')
    expect((await faqMeta()).title).toBe('ZZ FAQ title')
    expect((await put('page.faq', { faqs: [{ group: '', q: 'ZZ only a question', a: '' }] })).status).toBe(400)
    expect((await put('page.faq', { faqs: [{ group: '', q: 'ZZ?', a: '[x](javascript:alert(1))' }] })).status).toBe(400)
    await contentDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id: 'page.faq' }))
  })

  it('About sections are edited, reordered and removed', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    expect((await put('page.about', { sections: [{ heading: 'ZZ Two', body: 'ZZ second' }, { heading: 'ZZ One', body: '**ZZ** first' }] })).status).toBe(200)
    const out = await html(AboutPage())
    expect(out).not.toContain('Who We Serve')
    expect(out.indexOf('ZZ Two')).toBeLessThan(out.indexOf('ZZ One'))
    expect(out).toContain('<strong')
    await contentDELETE(req('http://localhost/x', { method: 'DELETE' }), params({ id: 'page.about' }))
  })

  it('rich text never renders HTML from the copy', () => {
    const out = renderToStaticMarkup(RichText({ text: '<script>alert(1)</script> [bad](javascript:x)' }))
    expect(out).not.toContain('<script>')
    expect(out).not.toContain('javascript:')
  })
})

describe('education pages read their Page copy block', () => {
  const slugs = ['what-are-peptides', 'how-peptides-work', 'peptides-safety', 'peptides-benefits', 'peptides-legality', 'peptide-signaling-explained', 'synthetic-vs-natural-peptides', 'bioactive-peptides']
  it('each renders its shipped title, keeps a fixed research-use notice, and has metadata', async () => {
    const { contentBlock, str } = await import('@/lib/site-content-defs')
    for (const slug of slugs) {
      const mod = (await import(`@/app/(store)/${slug}/page`)) as { default: () => Promise<ReactElement>; generateMetadata: () => Promise<{ title?: unknown }> }
      const block = contentBlock(`learn.${slug}`)
      expect(block, slug).toBeDefined()
      const out = await html(mod.default())
      expect(out, slug).toContain(str(block!.defaults, 'title').replace(/&/g, '&amp;').replace(/'/g, '&#x27;'))
      expect(out, slug).toMatch(/research|not (medical|legal) advice/i)
      expect((await mod.generateMetadata()).title, slug).toBe(str(block!.defaults, 'seoTitle'))
    }
  })
})
