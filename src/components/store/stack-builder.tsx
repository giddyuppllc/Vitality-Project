"use client";

// Stack Builder.
//
// Drives customers to complete stacks:
//
//   1. A banner with the stack's deal: the set price (PERCENT / FIXED stacks,
//      admin: /admin/stacks) or the volume ladder (VOLUME stacks), with a
//      glowing check on the rung reached.
//   2. Live total + savings preview as sizes change (regular prices; member
//      pricing is applied in the cart).
//   3. Size pickers per component (a locked size shows as fixed).
//   4. "Add stack to cart" adds each component as its own cart line; the cart
//      engine (lib/pricing → lib/stack-pricing) recognises the complete set
//      and prices it — no code, no refresh.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ShoppingCart, Zap, Sparkles, ArrowRight, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCart } from "@/hooks/useCart";
import { previewSetPrice } from "@/lib/stack-pricing";

interface StackComponent {
  productId: string;
  productSlug: string;
  productName: string;
  blurb?: string | null;
  variants: Array<{ id: string; name: string; price: number; inventory: number }>;
  defaultVariantId: string | null;
  lockSize: boolean;
  quantity: number;
  /** Counts toward the volume tiers (its category qualifies). */
  qualifies: boolean;
}

interface Props {
  stackName: string;
  stackSlug: string;
  pricing: "VOLUME" | "PERCENT" | "FIXED";
  discountPct: number | null;
  setPriceCents: number | null;
  tiers: Array<{ count: number; pct: number; label: string; top: boolean }>;
  components: StackComponent[];
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function StackBuilder({ stackName, pricing, discountPct, setPriceCents, tiers, components }: Props) {
  const router = useRouter();
  const addItem = useCart((s) => s.addItem);
  const [picks, setPicks] = useState<Record<string, string>>(
    Object.fromEntries(
      components
        .map((c) => [c.productId, c.defaultVariantId ?? c.variants[0]?.id ?? ""])
        .filter(([, v]) => v),
    ),
  );
  const [added, setAdded] = useState(false);

  const selected = useMemo(() => {
    return components.map((c) => {
      const variantId = picks[c.productId];
      const variant = c.variants.find((v) => v.id === variantId) ?? c.variants[0];
      return { component: c, variant };
    });
  }, [components, picks]);

  const setDeal = pricing !== "VOLUME";
  const unitCount = components.reduce((n, c) => n + c.quantity, 0);
  const subtotalCents = selected.reduce((s, x) => s + (x.variant?.price ?? 0) * x.component.quantity, 0);

  // Volume ladder: only units whose category qualifies count.
  const volumeUnits = components.filter((c) => c.qualifies).reduce((n, c) => n + c.quantity, 0);
  const volumeBase = selected.filter((x) => x.component.qualifies).reduce((s, x) => s + (x.variant?.price ?? 0) * x.component.quantity, 0);
  const tier = setDeal ? null : tiers.slice().reverse().find((t) => volumeUnits >= t.count) ?? null;
  const nextTier = setDeal ? null : tier ? tiers.find((t) => t.count > tier.count) : tiers[0];
  const toNext = nextTier ? Math.max(0, nextTier.count - volumeUnits) : 0;

  const savedCents = setDeal
    ? previewSetPrice({ pricing, discountPct, setPriceCents }, subtotalCents).offCents
    : tier
      ? Math.round(volumeBase * (tier.pct / 100))
      : 0;
  const finalCents = subtotalCents - savedCents;
  const dealLabel =
    pricing === "PERCENT" && discountPct
      ? `${discountPct}% off the set`
      : pricing === "FIXED" && setPriceCents
        ? `Set price ${money(setPriceCents)}`
        : tier?.label ?? null;

  const handleAddStackToCart = () => {
    for (const { component, variant } of selected) {
      if (!variant) continue;
      // Price intentionally omitted — cart stores refs only; /api/cart
      // is the single source of truth for line totals.
      addItem({
        productId: component.productId,
        variantId: variant.id,
        name: `${component.productName} — ${variant.name}`,
        slug: component.productSlug,
        quantity: component.quantity,
      });
    }
    setAdded(true);
    setTimeout(() => {
      setAdded(false);
      router.push("/cart");
    }, 1100);
  };

  return (
    <div className="space-y-6">
      {/* ── Deal banner ──────────────────────────────────────────── */}
      {setDeal ? (
        <div className="rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/[0.08] via-teal-500/[0.04] to-transparent p-5" data-testid="stack-set-deal">
          <div className="flex items-center gap-2 mb-2">
            <Zap className="w-4 h-4 text-emerald-300" />
            <p className="text-xs uppercase tracking-[0.14em] text-emerald-300 font-semibold">Stack price</p>
          </div>
          <p className="text-2xl font-semibold text-emerald-200">{dealLabel}</p>
          <p className="mt-2 text-xs text-white/55 leading-relaxed">
            Applied automatically in your cart to every complete {stackName}
            {pricing === "FIXED" ? " in the sizes shown" : ""}. Member pricing still applies; you always pay the lower price.
          </p>
        </div>
      ) : tiers.length > 0 ? (
        <div className="rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/[0.08] via-teal-500/[0.04] to-transparent p-5">
          <div className="flex items-center gap-2 mb-3">
            <Zap className="w-4 h-4 text-emerald-300" />
            <p className="text-xs uppercase tracking-[0.14em] text-emerald-300 font-semibold">
              Auto-applied bundle discount
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {tiers.map((t) => {
              const hit = volumeUnits >= t.count;
              const isCurrent = tier?.count === t.count;
              return (
                <div
                  key={t.count}
                  className={`rounded-xl border p-3 transition-all ${
                    hit
                      ? "border-emerald-400/60 bg-emerald-500/10"
                      : "border-white/[0.08] bg-white/[0.02]"
                  } ${isCurrent ? "shadow-[0_0_24px_rgba(52,211,153,0.18)] scale-[1.02]" : ""}`}
                >
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center ${
                        hit ? "bg-emerald-500 text-white" : "bg-white/[0.06] text-white/40 border border-white/10"
                      }`}
                    >
                      {hit ? <Check className="w-3 h-3" /> : <span className="text-[10px] font-bold">{t.count}</span>}
                    </div>
                    <p className={`text-xs font-medium ${hit ? "text-emerald-200" : "text-white/55"}`}>
                      {t.count}{t.top ? "+" : ""} peptide{t.count === 1 ? "" : "s"}
                    </p>
                  </div>
                  <p className={`text-lg font-semibold ${hit ? "text-emerald-200" : "text-white/45"}`}>
                    {t.label}
                  </p>
                </div>
              );
            })}
          </div>
          {toNext > 0 && nextTier && (
            <p className="mt-3 text-xs text-emerald-200/85 flex items-center gap-1.5">
              <ArrowRight className="w-3 h-3 shrink-0" />
              Add {toNext} more peptide{toNext === 1 ? "" : "s"} (separately at /shop) to unlock {nextTier.label}.
            </p>
          )}
          {!nextTier && tier && (
            <p className="mt-3 text-xs text-emerald-200/85 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 shrink-0" />
              Locked in: maximum bundle discount.
            </p>
          )}
        </div>
      ) : null}

      {/* ── Component size pickers ───────────────────────────────── */}
      <div className="space-y-4">
        {components.map((c, idx) => {
          const picked = picks[c.productId];
          const pickedVariant = c.variants.find((v) => v.id === picked) ?? c.variants[0];
          const shown = c.lockSize ? c.variants.filter((v) => v.id === pickedVariant?.id) : c.variants;
          return (
            <div
              key={c.productId}
              className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.025] to-white/[0.01] p-5"
            >
              <div className="flex items-start justify-between gap-3 mb-1">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-center text-emerald-300 text-xs font-semibold shrink-0">
                    {idx + 1}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-white">
                      {c.productName}
                      {c.quantity > 1 && <span className="ml-2 text-sm font-normal text-white/55">× {c.quantity}</span>}
                    </h3>
                    {c.blurb && <p className="text-xs text-white/45 mt-0.5 leading-relaxed">{c.blurb}</p>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Selected</p>
                  <p className="text-sm font-semibold text-white tabular-nums">
                    {(pickedVariant?.price ?? 0) < 100 ? "—" : money((pickedVariant?.price ?? 0) * c.quantity)}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {shown.map((v) => {
                  const isPicked = v.id === picked || (c.lockSize && v.id === pickedVariant?.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={c.lockSize}
                      onClick={() => setPicks((p) => ({ ...p, [c.productId]: v.id }))}
                      className={`relative rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
                        isPicked
                          ? "border-emerald-400/60 bg-emerald-500/10 text-white"
                          : "border-white/[0.08] bg-white/[0.02] text-white/65 hover:border-white/25 hover:text-white"
                      } ${c.lockSize ? "cursor-default" : ""}`}
                      data-testid={`stack-variant-${c.productSlug}-${v.id}`}
                    >
                      {isPicked && (c.lockSize ? (
                        <Lock className="absolute top-1.5 right-1.5 w-3 h-3 text-emerald-300" />
                      ) : (
                        <Check className="absolute top-1.5 right-1.5 w-3 h-3 text-emerald-300" />
                      ))}
                      <div className="font-semibold">{v.name}</div>
                      <div className="text-xs text-white/55 mt-0.5 tabular-nums">{money(v.price)}</div>
                    </button>
                  );
                })}
              </div>
              {c.lockSize && <p className="mt-2 text-[11px] text-white/40">This stack&apos;s price is for this size.</p>}
            </div>
          );
        })}
      </div>

      {/* ── Total + CTA ──────────────────────────────────────────── */}
      <div className="sticky bottom-4 z-10 rounded-2xl border-2 border-emerald-400/40 bg-[#0a0d12]/95 backdrop-blur-md p-5 shadow-[0_20px_60px_rgba(52,211,153,0.18)]">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-baseline gap-3 flex-wrap">
              <p className="text-xs uppercase tracking-[0.12em] text-emerald-300/80 font-semibold">
                Stack total
              </p>
              {dealLabel && savedCents > 0 && (
                <span className="text-[10px] font-semibold text-emerald-200 bg-emerald-500/15 border border-emerald-400/30 rounded-full px-2 py-0.5">
                  {dealLabel} applied
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <p className="text-3xl font-bold text-white tabular-nums" data-testid="stack-total">
                {money(finalCents)}
              </p>
              {savedCents > 0 && (
                <>
                  <p className="text-base text-white/35 line-through tabular-nums">
                    {money(subtotalCents)}
                  </p>
                  <p className="text-sm font-semibold text-emerald-300 tabular-nums">
                    save {money(savedCents)}
                  </p>
                </>
              )}
            </div>
            <p className="mt-1 text-[11px] text-white/40">
              {unitCount} item{unitCount === 1 ? "" : "s"} · discount auto-applied at checkout · pay via Zelle
            </p>
          </div>

          <Button onClick={handleAddStackToCart} size="lg" className="shrink-0 min-w-[180px]">
            {added ? (
              <>
                <Check className="w-4 h-4" /> Added — going to cart
              </>
            ) : (
              <>
                <ShoppingCart className="w-4 h-4" /> Add stack to cart
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
