import type { ContentBlock, ContentField } from '@/lib/site-content-defs'

/**
 * Page copy blocks for the store's info pages (FAQ, About, Contact, Research).
 * Listed in CONTENT_BLOCKS (lib/site-content-defs.ts). The Research Use Only
 * notices on these pages are rendered by the pages and are not editable.
 */

/** The fields every article-style page has: search title/description, header, sections. */
export function articleFields(opts: { sections?: boolean } = {}): ContentField[] {
  return [
    { key: 'seoTitle', label: 'Browser tab / search title', kind: 'text', max: 70 },
    { key: 'seoDesc', label: 'Search description', kind: 'text', max: 170, optional: true },
    { key: 'kicker', label: 'Small label above the title', kind: 'text', max: 60, optional: true },
    { key: 'title', label: 'Title', kind: 'text', max: 100 },
    { key: 'intro', label: 'Intro paragraph', kind: 'textarea', max: 800, optional: true },
    ...(opts.sections === false
      ? []
      : [
          {
            key: 'sections',
            label: 'Sections',
            kind: 'sections',
            maxItems: 20,
            headingMax: 100,
            bodyMax: 4000,
            hint: 'Text formatting: a blank line starts a new paragraph, lines starting with "- " make a bullet list, **bold**, [link text](/page).',
          } satisfies ContentField,
        ]),
  ]
}

export const INFO_BLOCKS: ContentBlock[] = [
  {
    id: 'page.faq',
    page: 'Info pages',
    path: '/faq',
    title: 'FAQ',
    description: 'The questions and answers on /faq, grouped under their headings in the order listed.',
    fields: [
      ...articleFields({ sections: false }),
      {
        key: 'faqs',
        label: 'Questions',
        kind: 'qa',
        maxItems: 60,
        qMax: 200,
        aMax: 2000,
        hint: 'Questions with the same group heading are listed together. Answers use the same formatting as sections.',
      },
    ],
    defaults: {
      seoTitle: 'FAQ',
      seoDesc: 'Frequently asked questions about ordering, shipping, and our research compounds.',
      kicker: 'Questions',
      title: 'Frequently Asked',
      intro: '',
      faqs: [
        {
          group: 'Ordering & Products',
          q: 'What does "Research Use Only" mean?',
          a: 'All products sold by The Vitality Project are strictly intended for in vitro laboratory research. They are not approved for human consumption, clinical use, or veterinary application. By purchasing, you confirm you are a qualified researcher using these compounds for lawful scientific study.',
        },
        {
          group: 'Ordering & Products',
          q: 'How do I know the quality is legitimate?',
          a: 'Every compound is sourced from verified synthesis laboratories and third-party tested for purity and identity. We require a minimum of 98% purity on all products. Certificates of Analysis are available upon request after purchase.',
        },
        {
          group: 'Ordering & Products',
          q: 'Are your products lyophilized (freeze-dried)?',
          a: 'Peptide products are supplied in lyophilized powder form in sealed, sterile glass vials. This format is standard for research-grade peptide compounds and ensures maximum shelf stability.',
        },
        {
          group: 'Ordering & Products',
          q: 'Do you carry products for specific research areas?',
          a: 'Our catalog is organized by research category: Repair & Recovery, Body Composition, Longevity & Aesthetics, and Neuro & Mood. Browse the Shop to find compounds relevant to your area of study.',
        },
        {
          group: 'Payment',
          q: 'Why no credit card processing?',
          a: "We accept payment via Zelle and wire transfer only. This keeps our customers' financial data off third-party processing networks and avoids the merchant account complications common in the research compound industry.",
        },
        {
          group: 'Payment',
          q: 'How does payment work?',
          a: "Place your order and you'll receive payment instructions immediately on the confirmation page. Send payment with your order number in the memo/reference field. Orders are fulfilled once payment is confirmed, typically within 1 business day.",
        },
        { group: 'Payment', q: 'Is there a minimum order?', a: 'No minimum order requirement. You can order a single vial.' },
        {
          group: 'Shipping & Privacy',
          q: 'How is my order packaged?',
          a: 'All orders ship in plain, unmarked outer packaging with no company branding, product names, or other identifying information on the exterior. Packing materials are standard and discreet.',
        },
        {
          group: 'Shipping & Privacy',
          q: 'How long does shipping take?',
          a: 'Domestic orders typically ship within 1–2 business days of payment confirmation and arrive within 3–7 business days depending on your location. Expedited options are available at checkout.',
        },
        {
          group: 'Shipping & Privacy',
          q: 'Do you ship internationally?',
          a: 'We currently ship within the United States only. International shipping may be added in the future.',
        },
        {
          group: 'Shipping & Privacy',
          q: 'Is my personal data shared with anyone?',
          a: 'No. We operate on private infrastructure and do not share customer information with third-party platforms, advertising networks, or data brokers. See our Privacy Policy for full details.',
        },
        {
          group: 'Accounts & Affiliates',
          q: 'Do I need an account to order?',
          a: 'You can check out as a guest. Creating an account lets you track orders and view your order history.',
        },
        {
          group: 'Accounts & Affiliates',
          q: 'How does the affiliate program work?',
          a: 'Approved affiliates receive a unique referral link. When a customer places an order through your link, you earn a commission credited to your account. Apply on the Affiliates page.',
        },
      ],
    },
  },
  {
    id: 'page.about',
    page: 'Info pages',
    path: '/about',
    title: 'About',
    description: 'The /about page.',
    fields: articleFields(),
    defaults: {
      seoTitle: 'About',
      seoDesc: 'Our mission, values, and commitment to research-grade quality.',
      kicker: 'Our Story',
      title: 'Built for serious researchers.',
      intro:
        "The Vitality Project was founded on a simple premise: access to research-grade compounds shouldn't require navigating a maze of gray-market vendors with no accountability.",
      sections: [
        {
          heading: 'Who We Serve',
          body: 'Our customers are fitness researchers, independent scientists, longevity enthusiasts, and practitioners who need reliable access to high-purity compounds for controlled study. Whether you are investigating tissue repair mechanisms, exploring body composition research, studying cellular longevity pathways, or examining neuro-modulatory peptides — we source with the rigor your work demands.',
        },
        {
          heading: 'Quality Without Compromise',
          body: 'Every compound we carry is sourced from verified synthesis facilities and tested by independent third-party laboratories. We require a minimum of 98% purity and provide Certificates of Analysis upon request. We do not blend, dilute, or misrepresent what is in each vial.',
        },
        {
          heading: 'Privacy First',
          body: 'We run on private infrastructure. Your order data, contact information, and purchase history are never shared with third-party platforms, advertising networks, or data brokers. We ship discreetly with no identifying brand information on exterior packaging.',
        },
        {
          heading: 'Research Use Only',
          body: 'All products sold by The Vitality Project are strictly for in vitro research and laboratory study. They are not for human or animal consumption, diagnostic use, or therapeutic application, and have not been evaluated by the FDA. We take compliance seriously and expect our customers to as well.',
        },
      ],
    },
  },
  {
    id: 'page.contact',
    page: 'Info pages',
    path: '/contact',
    title: 'Contact',
    description: 'The words around the contact form on /contact.',
    fields: [
      { key: 'title', label: 'Title', kind: 'text', max: 80 },
      { key: 'intro', label: 'Line under the title', kind: 'textarea', max: 300, optional: true },
      { key: 'button', label: 'Send button', kind: 'text', max: 30 },
      { key: 'sentHeading', label: 'After sending: heading', kind: 'text', max: 80 },
      { key: 'sentBody', label: 'After sending: text', kind: 'textarea', max: 300 },
    ],
    defaults: {
      title: 'Contact Us',
      intro: 'Questions about a product, an order, or the research? Send us a note.',
      button: 'Send Message',
      sentHeading: 'We got your message',
      sentBody: 'A real person will respond within one business day. Check your inbox for a confirmation.',
    },
  },
  {
    id: 'page.research',
    page: 'Info pages',
    path: '/research',
    title: 'Research landscape',
    description: 'The /research page. The research-use notice under the header stays fixed.',
    fields: [
      ...articleFields(),
      { key: 'closingHeading', label: 'Closing box heading', kind: 'text', max: 80, optional: true },
      { key: 'closingBody', label: 'Closing box text', kind: 'textarea', max: 400, optional: true },
    ],
    defaults: {
      seoTitle: 'Research',
      seoDesc: 'An overview of the research landscape surrounding peptides and performance compounds.',
      kicker: 'The Science',
      title: 'Research Landscape',
      intro:
        'An overview of the academic and preclinical research areas our product catalog supports. All information below is derived from published scientific literature and is presented for educational purposes only.',
      sections: [
        {
          heading: 'Tissue Repair & Recovery',
          body: 'A significant body of preclinical research has examined synthetic peptides derived from naturally occurring growth factors and body-protective proteins. Studies published in peer-reviewed journals have investigated mechanisms related to tendon and ligament fibroblast activity, gastrointestinal mucosal integrity, and angiogenesis. Compounds in this category have shown activity in rodent models across a range of connective tissue contexts.',
        },
        {
          heading: 'Body Composition & Metabolic Research',
          body: 'Growth hormone secretagogues and GHRH analogues represent an active area of endocrinology research. Academic interest centers on pulsatile GH release patterns, IGF-1 axis modulation, and downstream effects on lean mass, adipose tissue, and insulin sensitivity. This research area has historically attracted both pharmaceutical and academic investigation.',
        },
        {
          heading: 'Cellular Longevity & Skin Biology',
          body: 'Tripeptide-copper complexes occur naturally in human plasma and have been studied extensively for their role in extracellular matrix remodeling, collagen biosynthesis stimulation, and antioxidant enzyme upregulation. Research interest spans wound healing biology, dermatology, and hair follicle science. Independent groups have published findings across multiple tissue types.',
        },
        {
          heading: 'Neuromodulation & Cognitive Research',
          body: 'Anxiolytic peptides with tuftsin-derived structures have been studied primarily in Eastern European research institutions for their modulation of GABAergic and serotonergic pathways. Research applications have explored anxiety-related behavioral models, working memory paradigms, and immune-neurological crosstalk without the sedative profiles associated with classical anxiolytics.',
        },
      ],
      closingHeading: 'Certificate of Analysis',
      closingBody: 'Third-party CoA documentation is available for all products upon request. Contact us after placing your order.',
    },
  },
]
