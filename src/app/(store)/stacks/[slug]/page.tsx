// /stacks/[slug] — single stack detail with per-component variant picker.

import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { MIN_STACK_COMPONENTS, componentProblem, sellableIndex } from "@/lib/stack-availability";
import { getProductsBySlugs } from "@/lib/catalog";
import { getStackBySlug } from "@/lib/stacks";
import { getVolumeConfig, ladder } from "@/lib/volume-tiers";
import { EXCLUDED_CATEGORY_SLUGS } from "@/lib/bundle-discount";
import { StackBuilder } from "@/components/store/stack-builder";

// Stacks are edited in admin and availability follows the live catalogue.
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const s = await getStackBySlug(slug);
  if (!s) return { title: "Stack not found" };
  return {
    title: s.seoTitle || `${s.name}`,
    description: s.seoDescription || s.shortDesc,
  };
}

async function loadStack(slug: string) {
  const def = await getStackBySlug(slug);
  if (!def) return null;

  const [productsRaw, volume, sellable] = await Promise.all([
    getProductsBySlugs(def.components.map((c) => c.productSlug)),
    getVolumeConfig(),
    sellableIndex([def]),
  ]);
  const products = productsRaw.map((p) => ({
    ...p,
    // $0 sizes are refused by the cart (pricing 'price-unset'); never offer them.
    variants: p.variants.filter((v) => v.price > 0),
  }));

  // A set price needs every component on sale (lib/stack-availability).
  if (def.pricing !== "VOLUME" && def.components.some((c) => componentProblem(c, sellable) !== null)) return null;

  // Pre-compute the per-component product + default size id (in def order)
  const components = def.components
    .map((c) => {
      if (componentProblem(c, sellable) !== null) return null;
      const product = products.find((p) => p.id === c.productId);
      if (!product) return null;
      if (product.variants.length === 0 && !(product.price > 0)) return null;
      const variants = product.variants.map((v) => ({
        id: v.id,
        name: v.name,
        price: v.price,
        inventory: v.inventory,
      }));
      const defaultId = (c.variantId && variants.find((v) => v.id === c.variantId)?.id) || variants[0]?.id || null;
      const cat = product.category?.slug ?? "";
      return {
        productId: product.id,
        productSlug: product.slug,
        productName: product.name,
        blurb: c.blurb,
        variants,
        defaultVariantId: defaultId,
        lockSize: c.lockSize,
        quantity: c.quantity,
        qualifies:
          !!cat &&
          !(EXCLUDED_CATEGORY_SLUGS as readonly string[]).includes(cat) &&
          volume.qualifyingCategorySlugs.includes(cat),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Fewer than two buyable components is not a stack (and cannot earn the
  // bundle discount its card promised) — see lib/stack-availability.
  if (components.length < MIN_STACK_COMPONENTS) return null;

  return { def, components, tiers: ladder(volume) };
}

export default async function StackDetailPage({ params }: Props) {
  const { slug } = await params;
  const stack = await loadStack(slug);
  if (!stack) notFound();
  const { def, components, tiers } = stack;

  return (
    <div className="min-h-screen text-white">
      <div className="mx-auto max-w-5xl px-6 py-12">
        {/* Breadcrumb */}
        <nav className="text-xs text-white/40 mb-4">
          <Link href="/stacks" className="hover:text-white/70">Stacks</Link>
          <span className="mx-2">/</span>
          <span className="text-white/70">{def.name}</span>
        </nav>

        {/* Hero */}
        <div className={`rounded-3xl border border-white/[0.06] bg-gradient-to-br ${def.accentClass ?? "from-white/[0.06] to-transparent"} p-8 md:p-10 mb-8`}>
          <div className="grid grid-cols-1 md:grid-cols-[1fr_240px] gap-8 items-center">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-emerald-300/80 font-semibold">
                {components.length}-peptide stack
              </p>
              <h1 className="mt-2 text-3xl md:text-4xl font-semibold">{def.name}</h1>
              <p className="mt-3 text-white/65 leading-relaxed">{def.description}</p>
            </div>
            <div className="hidden md:flex items-center justify-center">
              <Image
                src={def.imageUrl || "/products/vial-default.png"}
                alt={def.name}
                width={220}
                height={220}
                className="object-contain opacity-90"
              />
            </div>
          </div>
        </div>

        {/* Builder (client component) */}
        <StackBuilder
          stackName={def.name}
          stackSlug={def.slug}
          pricing={def.pricing}
          discountPct={def.discountPct}
          setPriceCents={def.setPriceCents}
          tiers={tiers}
          components={components}
        />
      </div>
    </div>
  );
}
