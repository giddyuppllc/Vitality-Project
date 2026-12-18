import type { StaticImageData } from 'next/image'
import hdrPeptides from '@/components/vip/art/hdr-peptides.webp'
import catRecovery from '@/components/vip/art/cat-recovery.webp'
import catGhAxis from '@/components/vip/art/cat-gh-axis.webp'
import catSleep from '@/components/vip/art/cat-sleep.webp'
import catLongevity from '@/components/vip/art/cat-longevity.webp'
import catSkin from '@/components/vip/art/cat-skin.webp'
import catAntioxidant from '@/components/vip/art/cat-antioxidant.webp'
import catSexualHealth from '@/components/vip/art/cat-sexual-health.webp'
import catNeuro from '@/components/vip/art/cat-neuro.webp'
import catMetabolic from '@/components/vip/art/cat-metabolic.webp'
import pepBpc157 from '@/components/vip/art/pep-bpc-157.webp'
import pepCjcNoDac from '@/components/vip/art/pep-cjc-1295-no-dac.webp'
import pepCjcIpamorelin from '@/components/vip/art/pep-cjc-1295-ipamorelin.webp'
import pepDsip from '@/components/vip/art/pep-dsip.webp'
import pepEpithalon from '@/components/vip/art/pep-epithalon.webp'
import pepGhkCu from '@/components/vip/art/pep-ghk-cu.webp'
import pepGlutathione from '@/components/vip/art/pep-glutathione.webp'
import pepIpamorelin from '@/components/vip/art/pep-ipamorelin.webp'
import pepKpv from '@/components/vip/art/pep-kpv.webp'
import pepMotsC from '@/components/vip/art/pep-mots-c.webp'
import pepNadPlus from '@/components/vip/art/pep-nad-plus.webp'
import pepPt141 from '@/components/vip/art/pep-pt-141.webp'
import pepPinealon from '@/components/vip/art/pep-pinealon.webp'
import pepRetatrutide from '@/components/vip/art/pep-retatrutide.webp'
import pepSs31 from '@/components/vip/art/pep-ss-31.webp'
import pepSelank from '@/components/vip/art/pep-selank.webp'
import pepSemax from '@/components/vip/art/pep-semax.webp'
import pepTb500 from '@/components/vip/art/pep-tb-500.webp'
import pepTesamorelin from '@/components/vip/art/pep-tesamorelin.webp'

/**
 * The peptide library's artwork: its banner, one tile per research area and
 * one picture per entry (keyed by the slug in src/content/peptide-library.json).
 * Lives under components/vip/peptides because the copy guard allows compound
 * names only on the library surface (test/vip/seed-and-copy.test.ts). Merged
 * into the clubhouse manifest, src/lib/vip/art.ts.
 *
 * An entry with no artwork of its own falls back to its research-area tile
 * (artForCategory).
 */
export interface PeptideArt {
  src: StaticImageData
  alt: string
}

export const LIBRARY_ART = {
  'hdr-peptides': { src: hdrPeptides, alt: 'Laboratory glassware beside a microscope in cool blue light' },
  'cat-recovery': { src: catRecovery, alt: 'Abstract artwork: woven tissue fibres with points of light where they cross' },
  'cat-gh-axis': { src: catGhAxis, alt: 'Abstract artwork: a branching network of signalling cells lit in gold' },
  'cat-sleep': { src: catSleep, alt: 'Abstract artwork: soft waves of light beneath a crescent moon' },
  'cat-longevity': { src: catLongevity, alt: 'Abstract artwork: a glowing mitochondrion among smaller ones' },
  'cat-skin': { src: catSkin, alt: 'Abstract artwork: braided copper-coloured collagen strands' },
  'cat-antioxidant': { src: catAntioxidant, alt: 'Abstract artwork: a cell inside a shimmering protective sphere' },
  'cat-sexual-health': { src: catSexualHealth, alt: 'Abstract artwork: gold and blue ribbons of light twisting together' },
  'cat-neuro': { src: catNeuro, alt: 'Abstract artwork: a network of nerve cells with glowing connections' },
  'cat-metabolic': { src: catMetabolic, alt: 'Abstract artwork: proteins linked by threads of gold energy' },
} as const satisfies Record<string, PeptideArt>

/** Research-area tiles, keyed by the category strings in the library JSON. */
const CATEGORY_ART: Record<string, keyof typeof LIBRARY_ART> = {
  'Recovery & tissue research': 'cat-recovery',
  'Growth hormone axis': 'cat-gh-axis',
  Sleep: 'cat-sleep',
  'Longevity & mitochondrial': 'cat-longevity',
  'Skin & collagen': 'cat-skin',
  'Antioxidant & cellular': 'cat-antioxidant',
  'Sexual health research': 'cat-sexual-health',
  'Neuro & cognitive': 'cat-neuro',
  'Metabolic research': 'cat-metabolic',
}

/** A research area's tile; the library banner for an unknown area. */
export function artForCategory(category: string | null | undefined): PeptideArt {
  const key = category ? CATEGORY_ART[category] : undefined
  return LIBRARY_ART[key ?? 'hdr-peptides']
}

export const PEPTIDE_ART: Record<string, PeptideArt> = {
  'cjc-1295-no-dac': { src: pepCjcNoDac, alt: 'Abstract artwork for CJC-1295 (no DAC): a ribbon of light pulsing toward a glowing gland' },
  'bpc-157': { src: pepBpc157, alt: 'Abstract artwork for BPC-157: a glowing chain of beads drawn over soft tissue fibres' },
  'cjc-1295-ipamorelin': { src: pepCjcIpamorelin, alt: 'Abstract artwork for CJC-1295 with Ipamorelin: a gold molecular ribbon wound around a pale blue one' },
  dsip: { src: pepDsip, alt: 'Abstract artwork for DSIP: soft blue waves of light over a sleeping city at night' },
  epithalon: { src: pepEpithalon, alt: 'Abstract artwork for Epithalon: chromosomes with glowing gold tips' },
  'ghk-cu': { src: pepGhkCu, alt: 'Abstract artwork for GHK-Cu: a copper-lit molecule among twisted collagen strands' },
  glutathione: { src: pepGlutathione, alt: 'Abstract artwork for Glutathione: a bright shield of light inside a cell' },
  ipamorelin: { src: pepIpamorelin, alt: 'Abstract artwork for Ipamorelin: a beam of gold light reaching a receptor in a cell membrane' },
  kpv: { src: pepKpv, alt: 'Abstract artwork for KPV: a small three-part molecule floating above a calm tissue surface' },
  'mots-c': { src: pepMotsC, alt: 'Abstract artwork for MOTS-c: a mitochondrion sending a glowing signal toward a cell nucleus' },
  'nad-plus': { src: pepNadPlus, alt: 'Abstract artwork for NAD+: rivers of gold energy flowing between mitochondria' },
  'pt-141': { src: pepPt141, alt: 'Abstract artwork for PT-141: warm rose-coloured nerve pathways lighting up' },
  pinealon: { src: pepPinealon, alt: 'Abstract artwork for Pinealon: a small glowing pine cone held in a web of nerve cells' },
  retatrutide: { src: pepRetatrutide, alt: 'Abstract artwork for Retatrutide: one molecule linking three receptors in gold, blue and green light' },
  'ss-31': { src: pepSs31, alt: 'Abstract artwork for SS-31: a molecule settling onto the folded inner membrane of a mitochondrion' },
  selank: { src: pepSelank, alt: 'Abstract artwork for Selank: a calm line of nerve cells reflected in still water' },
  semax: { src: pepSemax, alt: 'Abstract artwork for Semax: a bright gold nerve pathway branching through a neural network' },
  'tb-500': { src: pepTb500, alt: 'Abstract artwork for TB-500: glowing cells travelling along fibres across tissue' },
  tesamorelin: { src: pepTesamorelin, alt: 'Abstract artwork for Tesamorelin: a molecular chain reaching a cluster of glowing cells' },
}

/** Artwork for one library entry, or null when it has none of its own. */
export function ownPeptideArt(slug: string): PeptideArt | null {
  return Object.prototype.hasOwnProperty.call(PEPTIDE_ART, slug) ? PEPTIDE_ART[slug] : null
}

/**
 * Artwork for one library entry: its own when it has one, else its research
 * area's tile (pass the entry's category), else the library banner.
 */
export function artForPeptide(slug: string, category?: string | null): PeptideArt {
  return ownPeptideArt(slug) ?? artForCategory(category)
}
