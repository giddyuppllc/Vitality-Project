import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { seedClubhouse, firstOccurrence } from '../../scripts/vip/seed-core'
import { COURSES, EVENTS, SPACES, TEAM_POSTS } from '../../scripts/vip/starter-content'
import { ACADEMY_COURSES, TRACKS } from '../../scripts/vip/starter-academy'
import { makeUser } from '../helpers'

const db = new PrismaClient()

describe('production seed (scripts/seed-vip-clubhouse.ts)', () => {
  it('is insert-only and idempotent; never touches existing rows; creates no members', async () => {
    const admin = await makeUser({ tag: 'seed-admin', role: 'ADMIN' })
    // an existing space with the same slug, edited by an admin, must survive untouched
    await db.vipSpace.upsert({ where: { slug: 'training-lab' }, update: { name: 'ZZ Edited Name' }, create: { slug: 'training-lab', name: 'ZZ Edited Name', sortOrder: 99 } })
    const usersBefore = await db.user.count()

    const dry = await seedClubhouse(db, { authorEmail: admin.email, dryRun: true, now: new Date('2026-10-01T12:00:00Z') })
    expect(dry.created.length).toBeGreaterThan(0)
    expect(await db.vipCourse.count({ where: { slug: 'performance-reset' } })).toBe(0) // dry run wrote nothing

    const first = await seedClubhouse(db, { authorEmail: admin.email, now: new Date('2026-10-01T12:00:00Z') })
    const second = await seedClubhouse(db, { authorEmail: admin.email, now: new Date('2026-10-01T12:00:00Z') })
    expect(first.created.length).toBeGreaterThan(10)
    expect(second.created).toEqual([])
    expect(await db.user.count()).toBe(usersBefore)
    expect((await db.vipSpace.findUniqueOrThrow({ where: { slug: 'training-lab' } })).name).toBe('ZZ Edited Name')

    const courses = await db.vipCourse.findMany({ where: { slug: { in: COURSES.map((c) => c.slug) } }, include: { modules: { include: { lessons: true } } } })
    expect(courses.map((c) => [c.slug, c.minTier]).sort()).toEqual([
      ['clubhouse-orientation', 'CLUB'],
      ['foundations', 'PLUS'],
      ['performance-reset', 'PREMIUM'],
    ])
    for (const c of courses) {
      expect(c.modules.length).toBeGreaterThanOrEqual(2)
      for (const m of c.modules) {
        expect(m.lessons.length).toBeGreaterThanOrEqual(2)
        expect(m.lessons.length).toBeLessThanOrEqual(4)
        for (const l of m.lessons) expect(l.body.length).toBeGreaterThan(400)
      }
    }
    const pinned = await db.vipPost.findMany({ where: { authorId: admin.id, pinned: true } })
    expect(pinned).toHaveLength(2)
    const events = await db.vipEvent.findMany({ where: { title: { in: EVENTS.map((e) => e.title) } } })
    expect(events).toHaveLength(3)
    expect(events.every((e) => e.repeatMonthly && e.joinUrl === null && e.startsAt > new Date('2026-10-01T12:00:00Z'))).toBe(true)
    expect(await db.vipTierReward.count()).toBeGreaterThanOrEqual(3)
  })

  it('skips team posts unless the author is an existing ADMIN', async () => {
    const member = await makeUser({ tag: 'seed-notadmin', tier: 'CLUB' })
    const r = await seedClubhouse(db, { authorEmail: member.email, dryRun: true })
    expect(r.warnings.join(' ')).toContain('not an ADMIN')
  })

  it('first occurrences land on the right weekday-of-month in the member time zone', () => {
    const qa = firstOccurrence(new Date('2026-10-01T12:00:00Z'), EVENTS[0].rule, 'America/New_York')
    expect(qa.toISOString()).toBe('2026-11-06T00:00:00.000Z') // Thu Nov 5, 7pm EST (Oct 1 is too soon)
  })
})

// ── Brand + content guard (Edward's standing rules) ────────────────────────
const root = path.resolve(__dirname, '../..')
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|svg)$/.test(f) ? [p] : []
  })
}
const CLUBHOUSE_SOURCES = [
  ...files(path.join(root, 'src/app/vip')),
  ...files(path.join(root, 'src/components/vip')),
  ...files(path.join(root, 'src/lib/vip')),
  path.join(root, 'scripts/vip/starter-content.ts'),
  path.join(root, 'scripts/vip/starter-courses.ts'),
  path.join(root, 'scripts/vip/starter-academy.ts'),
  // Rendered on the clubhouse's public research-hygiene pages (shared with .global).
  path.join(root, 'src/lib/research-hygiene.ts'),
  ...files(path.join(root, 'src/components/research-hygiene')),
]
// Surfaces the clubhouse must never carry: product/peptide sales, dosing,
// treatment claims, supplier / manufacturer / third-party brand names, AI model names.
const FORBIDDEN = /\b(peptides?|dos(e|es|ing|age)|inject(ion|able)?s?|reconstitut\w*|vials?|syringes?|BPC|TB-?500|agerecode|chromate|juventix|hacksmith|lance|cures?|treats? (disease|illness)|diagnos\w*|claude|gpt|openai|anthropic)\b/i

// The peptide library (owner request 2026-12-17) is the one clubhouse surface
// that names compounds and shows the store's products. It still may not carry
// dosing, administration, supplies, supplier/lab names, cure/treat claims or
// AI model names.
const LIBRARY_SURFACE = (f: string) =>
  /src\/(app\/vip\/\(club\)\/peptides|components\/vip\/peptides)\//.test(f.replace(/\\/g, '/')) ||
  /src\/lib\/vip\/(peptides|nav)\.ts$/.test(f.replace(/\\/g, '/'))
const FORBIDDEN_LIBRARY = /\b(dos(e|es|ing|age)|inject(ion|able)?s?|reconstitut\w*|syringes?|agerecode|chromate|lingke|juventix|hacksmith|lance|cures?|treats? (disease|illness)|diagnos\w*|claude|gpt|openai|anthropic)\b/i

// Supplies + research hygiene (owner request 2026-12-17): the Supplies list
// names the supplies it links to (syringes, the containers they go into) and
// the hygiene guides describe clean handling of sealed containers, so these
// surfaces alone may say "syringe(s)" and "vial(s)", and use the single
// category label "Reconstitution supplies". Everything else stays banned,
// with a stricter inject* match: no peptides, no amounts or administration,
// no supplier/lab names, no claims, no AI model names.
const SUPPLIES_SURFACE = (f: string) =>
  /src\/(app\/vip\/\(club\)\/supplies|app\/vip\/research-hygiene|components\/vip\/supplies|components\/research-hygiene)\//.test(f.replace(/\\/g, '/')) ||
  /src\/lib\/(vip\/supplies|research-hygiene)\.ts$/.test(f.replace(/\\/g, '/'))
const FORBIDDEN_SUPPLIES = /\b(peptides?|dos(e|es|ing|age)|inject\w*|reconstitut(?!ion supplies\b)\w*|BPC|TB-?500|agerecode|chromate|lingke|juventix|hacksmith|lance|IPS|cures?|treats? (disease|illness)|diagnos\w*|claude|gpt|openai|anthropic)\b/i

describe('clubhouse copy guard', () => {
  it('no product / dosing / supplier / model wording in any clubhouse source or starter content', () => {
    const hits: string[] = []
    for (const f of CLUBHOUSE_SOURCES) {
      const text = readFileSync(f, 'utf8')
        // comments are developer notes, not rendered copy
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        // module paths are code, not copy
        .replace(/^\s*import [\s\S]*? from '[^']*'$/gm, '')
      const m = text.match(SUPPLIES_SURFACE(f) ? FORBIDDEN_SUPPLIES : LIBRARY_SURFACE(f) ? FORBIDDEN_LIBRARY : FORBIDDEN)
      if (m) hits.push(`${path.relative(root, f)}: ${m[0]}`)
    }
    expect(hits).toEqual([])
  })

  it('the guard itself fires (mutation check)', () => {
    expect(FORBIDDEN.test('Reconstitute the vial')).toBe(true)
    expect(FORBIDDEN.test('AgeREcode')).toBe(true)
    expect(FORBIDDEN.test('Protein first')).toBe(false)
    // the supplies/hygiene exemption is narrow
    expect(FORBIDDEN_SUPPLIES.test('Sterile single-use syringes and sealed vials')).toBe(false)
    expect(FORBIDDEN_SUPPLIES.test('Reconstitution supplies')).toBe(false)
    expect(FORBIDDEN_SUPPLIES.test('Reconstitute the powder')).toBe(true)
    expect(FORBIDDEN_SUPPLIES.test('before injecting')).toBe(true)
    expect(FORBIDDEN_SUPPLIES.test('the right dose')).toBe(true)
    expect(FORBIDDEN_SUPPLIES.test('research peptides')).toBe(true)
    expect(FORBIDDEN_SUPPLIES.test('made by Lingke')).toBe(true)
    // the exemption only covers the supplies + hygiene files
    expect(SUPPLIES_SURFACE(path.join(root, 'src/app/vip/(club)/supplies/page.tsx'))).toBe(true)
    expect(SUPPLIES_SURFACE(path.join(root, 'src/app/vip/(club)/feed/page.tsx'))).toBe(false)
    expect(SUPPLIES_SURFACE(path.join(root, 'src/lib/vip/nav.ts'))).toBe(false)
  })

  it('no paragraph starts with "And"; no copy-needed placeholders remain', () => {
    const texts = [
      ...COURSES.flatMap((c) => [c.summary, ...c.modules.flatMap((m) => m.lessons.map((l) => l.body))]),
      ...TEAM_POSTS.map((p) => p.body),
      ...EVENTS.map((e) => e.description),
      ...SPACES.map((s) => s.description),
      ...TRACKS.map((t) => t.summary),
      ...ACADEMY_COURSES.flatMap((c) => [c.summary, ...c.modules.flatMap((m) => [...m.lessons.map((l) => l.body), ...m.quiz.questions.map((q) => q.explanation)])]),
      readFileSync(path.join(root, 'src/lib/vip/landing-copy.ts'), 'utf8'),
      readFileSync(path.join(root, 'src/lib/vip/copy.ts'), 'utf8'),
      readFileSync(path.join(root, 'src/lib/vip/emails.ts'), 'utf8'),
    ]
    for (const t of texts) {
      for (const para of t.split(/\n\s*\n/)) expect(para.trimStart().startsWith('And ')).toBe(false)
      expect(t).not.toMatch(/copy needed/i)
    }
  })

  it('no gradient text utilities in the clubhouse', () => {
    for (const f of CLUBHOUSE_SOURCES) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/bg-clip-text|text-gradient|text-transparent/)
    }
  })
})

describe('Academy starter content (vip/academy)', () => {
  it('seeds paths, files the starter courses under them and adds a quizzed research-literacy course; insert-only', async () => {
    const admin = await makeUser({ tag: 'seed-acad-admin', role: 'ADMIN' })
    await seedClubhouse(db, { authorEmail: admin.email, now: new Date('2026-10-01T12:00:00Z') })
    const again = await seedClubhouse(db, { authorEmail: admin.email, now: new Date('2026-10-01T12:00:00Z') })
    expect(again.created).toEqual([])
    expect(await db.vipTrack.count({ where: { slug: { in: TRACKS.map((t) => t.slug) } } })).toBe(TRACKS.length)
    const course = await db.vipCourse.findUniqueOrThrow({
      where: { slug: 'reading-the-research' },
      include: { track: true, modules: { include: { lessons: true, quiz: { include: { questions: true } } } } },
    })
    expect(course.track?.slug).toBe('research-literacy')
    for (const m of course.modules) {
      expect(m.lessons.every((l) => l.body.length > 400 && (l.durationMinutes ?? 0) > 0)).toBe(true)
      expect(m.quiz?.published).toBe(true)
      for (const q of m.quiz!.questions) expect(q.correctIndex).toBeLessThan((q.options as string[]).length)
    }
    expect(await db.vipResource.count({ where: { category: 'COA', kind: 'LINK' } })).toBeGreaterThanOrEqual(1)
  })
})
