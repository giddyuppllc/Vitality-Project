/**
 * The original stacks (Recovery, Longevity) that were hard-coded in lib/stacks.ts before stacks moved
 * into the database (admin: /admin/stacks). Real store content, copied into
 * the `stacks` table ONCE — by prisma/migrations-manual/020_admin_merch.sql or,
 * if that was not run, by ensureStacksBootstrapped() on first use. After that
 * the database is the only source; editing this list changes nothing live.
 */
export interface LegacyStackDef {
  slug: string
  name: string
  shortDesc: string
  description: string
  accentClass: string
  components: Array<{ productSlug: string; defaultVariantName?: string; blurb: string }>
}

export const LEGACY_STACKS: LegacyStackDef[] = [
  {
    slug: "recovery",
    name: "Recovery Stack",
    shortDesc: "Tissue repair + soft-tissue mobility, side-by-side.",
    description:
      "BPC-157 and TB-500 are the two most-studied recovery research peptides. Used together, they pair complementary repair pathways — angiogenesis and gut/tendon biology from BPC, muscle fiber and inflammatory modulation from TB-500. Pick the strength of each that fits your protocol.",
    accentClass: "from-emerald-500/20 to-teal-500/10",
    components: [
      { productSlug: "bpc-157", blurb: "Body Protective Compound — 15-aa peptide for tissue repair pathways" },
      { productSlug: "tb-500", blurb: "Synthetic Thymosin β4 — muscle fiber + soft tissue research" },
    ],
  },
  {
    slug: "longevity",
    name: "Longevity Stack",
    shortDesc: "Mitochondria + telomere + cellular cleanup.",
    description:
      "Three complementary longevity research pillars in one stack. NAD+ for mitochondrial function and DNA repair, MOTS-c for metabolic homeostasis, Epithalon for telomerase activation and circadian regulation. Pick a dose for each.",
    accentClass: "from-violet-500/20 to-fuchsia-500/10",
    components: [
      { productSlug: "nad-plus", defaultVariantName: "500 mg", blurb: "Coenzyme central to mitochondrial function and DNA repair" },
      { productSlug: "mots-c", blurb: "Mitochondrial-derived peptide — metabolic homeostasis" },
      { productSlug: "epithalon", blurb: "Tetrapeptide bioregulator — telomerase research" },
    ],
  },
]
