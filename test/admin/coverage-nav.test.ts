import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Every store admin page (src/app/admin, not the clubhouse admin) is reachable:
 * top-level pages from the sidebar, deeper pages from a link somewhere in the
 * admin (parent page or component). Dynamic [id] pages are opened from lists.
 */
const ROOT = path.join(process.cwd(), 'src/app/admin')

function pages(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) {
      if (p === path.join(ROOT, 'vip')) continue
      pages(p, out)
    } else if (name === 'page.tsx') out.push(p)
  }
  return out
}

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) sources(p, out)
    else if (/\.tsx?$/.test(name)) out.push(readFileSync(p, 'utf8'))
  }
  return out
}

describe('admin navigation', () => {
  const sidebar = readFileSync(path.join(process.cwd(), 'src/components/admin/sidebar.tsx'), 'utf8')
  const all = [...sources(ROOT), ...sources(path.join(process.cwd(), 'src/components/admin'))].join('\n')
  const routes = pages(ROOT)
    .map((p) => '/admin' + path.dirname(p).slice(ROOT.length).replace(/\\/g, '/'))
    .filter((r) => !r.includes('['))

  it('every top-level admin page is in the sidebar', () => {
    const top = routes.filter((r) => r.split('/').length === 3)
    const missing = top.filter((r) => !sidebar.includes(`'${r}'`))
    expect(missing).toEqual([])
  })

  it('every deeper admin page has a link to it', () => {
    const deep = routes.filter((r) => r.split('/').length > 3)
    const missing = deep.filter((r) => !all.includes(`"${r}"`) && !all.includes(`'${r}'`) && !all.includes(`\`${r}\``) && !all.includes(`${r}?`))
    expect(missing).toEqual([])
  })
})
