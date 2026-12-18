import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import library from '../../src/content/peptide-library.json'
import {
  ART,
  PEPTIDE_ART,
  artForArticle,
  artForCategory,
  artForChallenge,
  artForCourse,
  artForEvent,
  artForPeptide,
  artForProgram,
} from '../../src/lib/vip/art'
import { EVENTS } from '../../scripts/vip/starter-content'

const root = path.resolve(__dirname, '../..')
const artDir = path.join(root, 'src/components/vip/art')
const manifestSources = [
  readFileSync(path.join(root, 'src/lib/vip/art.ts'), 'utf8'),
  readFileSync(path.join(root, 'src/components/vip/peptides/art.ts'), 'utf8'),
].join('\n')
const entries = library as Array<{ slug: string; category: string }>

describe('clubhouse art manifest (src/lib/vip/art.ts)', () => {
  it('every picture in src/components/vip/art is imported by the manifest', () => {
    const files = readdirSync(artDir).filter((f) => f.endsWith('.webp'))
    expect(files.length).toBeGreaterThanOrEqual(57)
    const missing = files.filter((f) => !manifestSources.includes(`@/components/vip/art/${f}'`))
    expect(missing).toEqual([])
  })

  it('every entry has descriptive alt text', () => {
    for (const [key, a] of [...Object.entries(ART), ...Object.entries(PEPTIDE_ART)]) {
      expect(a.src, key).toBeTruthy()
      expect(a.alt.length, key).toBeGreaterThan(20)
    }
  })

  it('every library research area has its own tile', () => {
    const banner = ART['hdr-peptides']
    for (const c of new Set(entries.map((e) => e.category))) expect(artForCategory(c), c).not.toBe(banner)
    expect(artForCategory('Unknown area')).toBe(banner)
  })

  it('every library entry resolves to its own art, or its research-area tile when it has none', () => {
    for (const e of entries) {
      const own = PEPTIDE_ART[e.slug]
      expect(artForPeptide(e.slug, e.category), e.slug).toBe(own ?? artForCategory(e.category))
    }
    // Every library entry now has its own picture.
    for (const e of entries) expect(PEPTIDE_ART[e.slug], e.slug).toBeTruthy()
    // An unknown slug still falls back to its research-area tile.
    expect(artForPeptide('not-in-library', 'Growth hormone axis')).toBe(ART['cat-gh-axis'])
  })

  it('starter courses and the monthly event series get their own pictures', () => {
    expect(artForCourse({ slug: 'clubhouse-orientation' })).toBe(ART['course-orientation'])
    expect(artForCourse({ title: 'Foundations: Sleep, Training, Fuel' })).toBe(ART['course-foundations'])
    expect(artForCourse({ title: 'The 12-Week Performance Reset' })).toBe(ART['course-reset'])
    expect(artForCourse({ slug: 'x', title: 'Something new' })).toBe(ART['hdr-classroom'])
    const byKey = Object.fromEntries(EVENTS.map((e) => [e.key, artForEvent({ title: e.title, kind: null })]))
    expect(byKey).toEqual({ qa: ART['event-qa'], kickoff: ART['event-kickoff'], roundtable: ART['event-roundtable'] })
    expect(artForEvent({ title: 'Mobility class', kind: 'CLASS' })).toBe(ART['hdr-fitness'])
    expect(artForEvent({ title: 'Something new', kind: 'WORKSHOP' })).toBe(ART['event-roundtable'])
    expect(artForEvent({ title: 'Something new', kind: null })).toBe(ART['hdr-events'])
  })

  it('fitness fallbacks follow category, then the section banner', () => {
    expect(artForArticle({ category: 'SLEEP' })).toBe(ART['life-sleep'])
    expect(artForArticle({ category: 'NUTRITION' })).toBe(ART['life-nutrition'])
    expect(artForArticle({ category: 'MINDSET' })).toBe(ART['life-mindset'])
    expect(artForArticle({ category: 'RECOVERY' })).toBe(ART['life-recovery'])
    expect(artForArticle({ category: null })).toBe(ART['hdr-lifestyle'])
    expect(artForProgram({ title: 'Kettlebell conditioning' })).toBe(ART['life-conditioning'])
    expect(artForProgram({})).toBe(ART['hdr-programs'])
    expect(artForChallenge({})).toBe(ART['hdr-challenges'])
    expect(artForChallenge({ title: 'Twelve sessions', metric: 'WORKOUTS' })).toBe(ART['hdr-programs'])
    // No keyword: a stable pick from the training pictures, the same on every call.
    const a = artForProgram({ slug: 'strength-base', title: 'Strength base' })
    expect(artForProgram({ slug: 'strength-base', title: 'Strength base' })).toBe(a)
    expect(Object.values(ART)).toContain(a)
  })
})
