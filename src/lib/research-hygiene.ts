/**
 * Research hygiene: public education pages on BOTH sites (owner request
 * 2026-12-17). One source of truth for the copy:
 *
 *   vitalityproject.vip     /research-hygiene[/slug]        (src/app/vip/research-hygiene)
 *   vitalityproject.global  /learn/research-hygiene[/slug]  (src/app/(store)/learn/research-hygiene)
 *
 * Educational and non-medical: lab hygiene, sterile technique for handling
 * research materials, storage and safe sharps disposal. No amounts, no
 * administration, nothing about use on a person, no health claims, no
 * manufacturer or lab names. The clubhouse copy guard scans this file
 * (test/vip/seed-and-copy.test.ts, SUPPLIES_SURFACE).
 */

export interface HygieneSection {
  heading: string
  paragraphs: string[]
  bullets?: string[]
}

export interface HygieneArticle {
  slug: string
  title: string
  /** Meta description (~150 characters). */
  description: string
  kicker: string
  readMinutes: number
  published: string
  updated: string
  /** One-paragraph lede shown under the title. */
  lede: string
  sections: HygieneSection[]
  /** Short "what to take away" list. */
  takeaways: string[]
}

export const HYGIENE_HUB = {
  /** Path on the clubhouse (.vip). */
  path: '/research-hygiene',
  /** Path on the store (.global). */
  globalPath: '/learn/research-hygiene',
  title: 'Research hygiene',
  seoTitle: 'Research Hygiene: Sterile Technique, Storage & Sharps Disposal',
  description:
    'Plain-English guides to clean research handling: aseptic technique, sterile single-use supplies, clean storage, safe sharps disposal and reading a certificate of analysis.',
  kicker: 'Learn',
  intro:
    'Good research starts with a clean bench. These guides cover the habits that keep research materials uncontaminated and the people around them safe, from wiping down a work surface to closing up a full sharps container.',
} as const

export const RUO_DISCLAIMER =
  'For research use only. Products sold at vitalityproject.global are not intended for human consumption and have not been evaluated by the FDA. These guides describe laboratory hygiene, safe handling and safe disposal. They are not medical advice or instructions for use on a person.'

export const HYGIENE_PUBLISHER = 'The Vitality Project'

export const HYGIENE_ARTICLES: HygieneArticle[] = [
  {
    slug: 'aseptic-technique',
    title: 'Aseptic technique for research handling',
    description:
      'How to keep research materials free of contamination: a clean work area, hand hygiene, alcohol wipe-downs, untouched sterile surfaces and single-use supplies.',
    kicker: 'Sterile technique',
    readMinutes: 5,
    published: '2026-12-17',
    updated: '2026-12-17',
    lede:
      'Aseptic technique is the set of habits that stops microbes, dust and residue from getting into something that is meant to stay clean. None of it is complicated, but every step matters, because contamination is invisible until it has already spoiled the work.',
    sections: [
      {
        heading: 'Start with the space',
        paragraphs: [
          'Choose a work area that is uncluttered, low-traffic and out of drafts from fans, vents and open windows. Moving air carries dust and microbes, and a crowded bench makes it easy to brush a clean item against a dirty one.',
          'Clear the surface completely, then wipe it with 70% isopropyl alcohol and let it air-dry. Seventy percent works better than stronger alcohol because the water in it helps the alcohol get into cells, and the few seconds it takes to evaporate are part of how it works. Wiping it dry with a towel cuts that short.',
        ],
      },
      {
        heading: 'Hands and gloves',
        paragraphs: [
          'Wash your hands with soap and water before you begin, and put on clean disposable gloves if you use them. Gloves only help if they stay clean: once a glove touches your phone, your face or the outside of a shipping box, change it.',
        ],
      },
      {
        heading: 'Protect the sterile parts',
        paragraphs: [
          'Sterile supplies have parts that must never touch anything: the tip of a needle, the inside of a cap, the rubber stopper after it has been wiped. Open packaging only when you are ready to use the item, and peel it back so the sterile part comes out without brushing the wrapper.',
          'Before a stopper is punctured, wipe it with a fresh alcohol pad and let it dry. If a sterile part touches the bench, your glove or the air of a sneeze, treat it as contaminated and replace it.',
        ],
        bullets: [
          'One sterile needle per puncture of a container. Reusing one carries whatever it picked up into the next container.',
          'Recap nothing by hand. Used sharps go straight into a sharps container.',
          'Keep containers closed whenever you are not actively working with them.',
        ],
      },
      {
        heading: 'Label and finish clean',
        paragraphs: [
          'Label every container with what it holds, its lot number and the date it was opened. When you are done, put materials back into proper storage, dispose of single-use items, and wipe the bench down again.',
        ],
      },
    ],
    takeaways: [
      'Clean, still, uncluttered work area wiped with 70% isopropyl alcohol and left to air-dry.',
      'Clean hands or fresh gloves, changed whenever they touch something non-sterile.',
      'Sterile parts touch nothing; anything that does is replaced.',
      'Label, store and wipe down when you finish.',
    ],
  },
  {
    slug: 'sterile-single-use-supplies',
    title: 'Why sterile, single-use supplies matter',
    description:
      'What "sterile" and "single-use" really mean on a label, how to check packaging before you open it, and why reusing a disposable item puts a whole experiment at risk.',
    kicker: 'Supplies',
    readMinutes: 4,
    published: '2026-12-17',
    updated: '2026-12-17',
    lede:
      'A sterile, single-use item is the cheapest insurance in any research setting. It costs very little next to the materials it protects, and it removes a whole category of things that can go wrong.',
    sections: [
      {
        heading: 'What "sterile" means on a label',
        paragraphs: [
          'A sterile product has been through a validated sterilisation process, commonly gamma irradiation or ethylene oxide, and sealed in packaging that keeps it sterile until it is opened. The guarantee depends on that seal: once the package is open or damaged, the item is only as clean as everything it has touched since.',
        ],
        bullets: [
          'Check the seal is intact, with no tears, punctures or moisture inside.',
          'Check the expiry date. Packaging materials age, and the sterility claim ends on that date.',
          'Check the lot number is printed, so a recall can be traced.',
        ],
      },
      {
        heading: 'What "single-use" means',
        paragraphs: [
          'Single-use means the item was designed, tested and sterilised to be used once. It is not built to survive cleaning or re-sterilisation, and fine needles dull after a single puncture. A dull point is more likely to push a fragment of rubber stopper into a container, which is called coring.',
          'Reuse also moves residue from one container to the next. In a research setting that cross-contamination can make results meaningless, and nobody can tell from looking.',
        ],
      },
      {
        heading: 'Contamination you cannot see',
        paragraphs: [
          'Bacteria and fungi are the obvious risks, but they are not the only ones. Endotoxins, fragments of bacterial cell walls, survive many cleaning methods and interfere with biological research even when nothing is alive. Particles shed from reused or damaged supplies are another. Sterile, single-use supplies from sealed packaging avoid all three.',
        ],
      },
      {
        heading: 'Keep a small, clean stock',
        paragraphs: [
          'Store unopened supplies in a clean, dry, closed box away from heat and sunlight, and use the oldest stock first. Running out is what tempts people to reuse, so keep a few days more than you expect to need.',
        ],
      },
    ],
    takeaways: [
      'Sterile lasts only as long as the seal: check it, and the expiry date, before opening.',
      'Single-use items are used once, then go into the right disposal container.',
      'Reuse risks coring, residue carry-over and contamination you cannot see.',
    ],
  },
  {
    slug: 'storage-and-cleanliness',
    title: 'Storing research materials cleanly',
    description:
      'How to store research materials so they stay stable and uncontaminated: temperature, light and moisture, condensation, labelling, logs and when to discard.',
    kicker: 'Storage',
    readMinutes: 5,
    published: '2026-12-17',
    updated: '2026-12-17',
    lede:
      'Most research materials degrade from the same four things: heat, light, moisture and contamination. Good storage keeps all four away and makes it obvious what each container is and how long it has been open.',
    sections: [
      {
        heading: 'Follow the specification first',
        paragraphs: [
          'Every material has its own storage requirements, printed on the label or its certificate of analysis. Those come first. As a general pattern, freeze-dried (lyophilised) powders are the most stable form and keep best cold, dry and dark; once a material is in solution it is usually far less stable and needs refrigeration and a shorter window.',
        ],
      },
      {
        heading: 'Heat, light and moisture',
        paragraphs: [
          'Keep materials in a dedicated, clean refrigerator or freezer, not a kitchen fridge shared with food. Avoid the door shelves, where the temperature swings every time it opens. Amber containers or a closed box keep light out.',
          'Moisture is the quiet one. A cold container opened in warm air collects condensation on and inside it. Let it come up to room temperature, still closed, before opening it, and close it again promptly.',
        ],
        bullets: [
          'Avoid repeated freeze-thaw cycles; split material into smaller portions if it will be used over time.',
          'Keep a cheap min/max thermometer in the storage unit and glance at it each time.',
          'Store away from food, drink and household chemicals.',
        ],
      },
      {
        heading: 'Labels and a simple log',
        paragraphs: [
          'Label every container with the material, its lot number, the date received and the date opened. A one-page log of what went in, what came out and when makes it easy to trace a problem back to its source, and to match each container to its certificate of analysis.',
        ],
      },
      {
        heading: 'Know when to discard',
        paragraphs: [
          'Discard anything past its stated stability window, anything stored outside its required temperature, and any solution that should be clear but is cloudy, discoloured or has visible particles. When in doubt, throw it out: a questionable material produces questionable results.',
        ],
      },
    ],
    takeaways: [
      'The label or certificate of analysis sets the storage conditions.',
      'Cold, dry, dark and closed; warm cold containers before opening.',
      'Label with lot and dates, keep a simple log, discard anything questionable.',
    ],
  },
  {
    slug: 'sharps-disposal',
    title: 'Safe sharps disposal',
    description:
      'How to handle and dispose of used needles and other sharps safely: puncture-resistant containers, the fill line, sealing, and finding your local disposal options.',
    kicker: 'Safety',
    readMinutes: 4,
    published: '2026-12-17',
    updated: '2026-12-17',
    lede:
      'A used needle loose in a bin is a hazard to everyone who handles the trash after you. Safe disposal takes one container and a few habits, and it is required by law in many places.',
    sections: [
      {
        heading: 'Use a proper sharps container',
        paragraphs: [
          'A sharps container is rigid, puncture-resistant, leak-resistant and has a lid that closes for good. The U.S. Food and Drug Administration recommends using an FDA-cleared sharps container. If one is not available, a heavy-duty plastic household container with a tight screw-on lid, such as a laundry detergent bottle, is the commonly accepted stand-in, clearly labelled as sharps.',
        ],
      },
      {
        heading: 'Habits at the bench',
        paragraphs: [
          'Keep the container within arm’s reach, so a used sharp goes straight in. Most needle-stick injuries happen in the moments between use and disposal.',
        ],
        bullets: [
          'Never recap, bend or break a used needle by hand.',
          'Drop sharps in point-first; never push down on the contents.',
          'Stop filling at the fill line, or about three-quarters full.',
          'Keep the container upright and out of reach of children and pets.',
        ],
      },
      {
        heading: 'Closing and disposing',
        paragraphs: [
          'When the container reaches the line, close and lock the lid and do not open it again. Disposal rules are set locally and differ from place to place. Common options include supervised drop-off sites such as pharmacies, hospitals and household hazardous waste facilities, mail-back programmes, and residential special-waste pickup. Your local health department or waste authority can tell you which apply where you are.',
          'Never put loose sharps in household trash or recycling, and never flush them.',
        ],
      },
    ],
    takeaways: [
      'Rigid, puncture-resistant container within arm’s reach.',
      'No recapping, bending or breaking; stop at the fill line.',
      'Seal it and follow your local disposal rules; never loose in the trash or recycling.',
    ],
  },
  {
    slug: 'reading-a-certificate-of-analysis',
    title: 'How to read a certificate of analysis',
    description:
      'What a certificate of analysis (COA) shows for a research material, the fields to check, how to match it to your lot, and the red flags that mean it cannot be trusted.',
    kicker: 'Quality',
    readMinutes: 5,
    published: '2026-12-17',
    updated: '2026-12-17',
    lede:
      'A certificate of analysis (COA) is a laboratory’s report of what it found when it tested a specific batch of material. Read well, it tells you what you have and how pure it is. Read badly, or not at all, it is just a reassuring piece of paper.',
    sections: [
      {
        heading: 'The fields that matter',
        paragraphs: ['A trustworthy COA identifies the sample, the method and the result, and it is traceable to a real laboratory.'],
        bullets: [
          'Material name and lot (batch) number. The lot must match the one printed on your container.',
          'Test date, and the name and contact details of the testing laboratory.',
          'Identity result: usually mass spectrometry, confirming the measured molecular mass matches the expected one.',
          'Purity result: usually HPLC (high-performance liquid chromatography), given as a percentage with the method used.',
          'Specification and pass/fail: the result next to the limit it had to meet.',
          'A signature or approval from the person who reviewed the results.',
        ],
      },
      {
        heading: 'Match it to your container',
        paragraphs: [
          'A COA describes one lot, not a product in general. Check the lot number on your container against the certificate every time. A certificate for a different lot, or one with no lot number at all, says nothing about what you are holding.',
        ],
      },
      {
        heading: 'Red flags',
        paragraphs: ['Treat a certificate with caution if you see any of these.'],
        bullets: [
          'No lot number, or a lot number that does not match your container.',
          'No method named for purity or identity.',
          'No laboratory name, address or way to contact it.',
          'Results that look templated: identical numbers across different lots, or suspiciously round figures.',
          'Edited-looking text, mismatched fonts or a missing date.',
        ],
      },
      {
        heading: 'Independent testing',
        paragraphs: [
          'Results from an independent third-party laboratory carry more weight than a supplier’s own testing, because the lab has no stake in the result. Accreditation to ISO/IEC 17025, the international standard for testing laboratories, is a further sign the lab’s methods are checked. Where a certificate gives a verification code or contact, use it.',
        ],
      },
    ],
    takeaways: [
      'A COA covers one lot: match the lot number every time.',
      'Look for identity (mass spec), purity (HPLC), the specification and a real lab.',
      'Missing lots, missing methods and templated numbers are red flags.',
    ],
  },
]

export function hygieneArticle(slug: string): HygieneArticle | undefined {
  return HYGIENE_ARTICLES.find((a) => a.slug === slug)
}

/** Serialises JSON-LD for a <script> tag (no "</script>" breakout). */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/** Article + BreadcrumbList JSON-LD for one article on one host. */
export function hygieneArticleJsonLd(a: HygieneArticle, opts: { base: string; hubPath: string; homeName: string }) {
  const url = `${opts.base}${opts.hubPath}/${a.slug}`
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: a.title,
      description: a.description,
      datePublished: a.published,
      dateModified: a.updated,
      url,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      author: { '@type': 'Organization', name: HYGIENE_PUBLISHER },
      publisher: { '@type': 'Organization', name: HYGIENE_PUBLISHER },
      isAccessibleForFree: true,
      inLanguage: 'en-US',
    },
    hygieneBreadcrumbJsonLd({ ...opts, article: a }),
  ]
}

export function hygieneBreadcrumbJsonLd(opts: { base: string; hubPath: string; homeName: string; article?: HygieneArticle }) {
  const items = [
    { name: opts.homeName, item: `${opts.base}/` },
    { name: HYGIENE_HUB.title, item: `${opts.base}${opts.hubPath}` },
    ...(opts.article ? [{ name: opts.article.title, item: `${opts.base}${opts.hubPath}/${opts.article.slug}` }] : []),
  ]
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.item })),
  }
}
