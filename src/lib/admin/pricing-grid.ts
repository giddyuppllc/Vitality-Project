import { revalidateCatalog } from "@/lib/catalog-cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ensureDefaultVariant, recordPriceChanges, syncProductPrice, type Actor } from "@/lib/product-price";

/**
 * Admin pricing grid: one row per sellable unit (each size, or the product
 * itself when it has no sizes). Retail and member prices live on the product /
 * size; cost, market median and wholesale live in ProductEconomics (admin-only).
 * All money in cents.
 */
export interface PricingRow {
  key: string; // `${productId}:${variantId ?? ''}`
  productId: string;
  variantId: string | null;
  productName: string;
  slug: string;
  size: string | null;
  sku: string | null;
  status: string;
  category: string | null;
  image: string | null;
  price: number;
  memberPrice: number | null;
  supplierCost: number | null;
  supplierRef: string | null;
  marketMedian: number | null;
  wholesalePrice: number | null;
}

export async function loadPricingRows(): Promise<PricingRow[]> {
  const products = await prisma.product.findMany({
    orderBy: [{ status: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      slug: true,
      sku: true,
      status: true,
      price: true,
      memberPrice: true,
      category: { select: { name: true } },
      images: { take: 1, orderBy: { position: "asc" }, select: { url: true } },
      variants: {
        orderBy: { price: "asc" },
        select: {
          id: true,
          name: true,
          sku: true,
          price: true,
          memberPrice: true,
        },
      },
      economics: true,
    },
  });
  const rows: PricingRow[] = [];
  for (const p of products) {
    const econ = new Map(p.economics.map((e) => [e.variantKey, e]));
    const units = p.variants.length
      ? p.variants.map((v) => ({
          variantId: v.id,
          size: v.name,
          sku: v.sku,
          price: v.price,
          memberPrice: v.memberPrice,
        }))
      : [
          {
            variantId: null,
            size: null,
            sku: p.sku,
            price: p.price,
            memberPrice: p.memberPrice,
          },
        ];
    for (const u of units) {
      const e = econ.get(u.variantId ?? "");
      rows.push({
        key: `${p.id}:${u.variantId ?? ""}`,
        productId: p.id,
        variantId: u.variantId,
        productName: p.name,
        slug: p.slug,
        size: u.size,
        sku: u.sku,
        status: p.status,
        category: p.category?.name ?? null,
        image: p.images[0]?.url ?? null,
        price: u.price,
        memberPrice: u.memberPrice,
        supplierCost: e?.supplierCost ?? null,
        supplierRef: e?.supplierRef ?? null,
        marketMedian: e?.marketMedian ?? null,
        wholesalePrice: e?.wholesalePrice ?? null,
      });
    }
  }
  return rows;
}

const cents = z.number().int().min(0).max(10_000_000);
export const pricingPatchSchema = z.object({
  rows: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().min(1).nullable(),
        price: cents.optional(),
        memberPrice: cents.nullable().optional(),
        supplierCost: cents.nullable().optional(),
        supplierRef: z.string().trim().max(40).nullable().optional(),
        marketMedian: cents.nullable().optional(),
        wholesalePrice: cents.nullable().optional(),
      }),
    )
    .min(1)
    .max(1000),
  /** Preview only: run the same writes, roll them back, return what would change. */
  dryRun: z.boolean().optional(),
});
export type PricingPatch = z.infer<typeof pricingPatchSchema>["rows"][number];

export class PricingError extends Error {
  constructor(message: string) {
    super(message);
  }
}

class DryRunRollback extends Error {}

/**
 * Validate business rules and apply every row in one transaction (all or
 * nothing). Returns what changed. `dryRun` runs the same writes and rolls
 * them back, so a preview is exactly what saving would do.
 */
export async function applyPricing(
  patches: PricingPatch[],
  opts: { dryRun?: boolean; actor?: Actor; source?: string } = {},
): Promise<{
  changed: number;
  changes: Array<{
    key: string;
    field: string;
    from: number | string | null;
    to: number | string | null;
  }>;
}> {
  const changes: Array<{
    key: string;
    field: string;
    from: number | string | null;
    to: number | string | null;
  }> = [];
  try {
    await prisma.$transaction(async (tx) => {
      const sizeOf = new Map<string, string | null>();
      for (let r of patches) {
        const product = await tx.product.findUnique({
          where: { id: r.productId },
          select: {
            id: true,
            name: true,
            price: true,
            memberPrice: true,
            variants: { select: { id: true } },
          },
        });
        if (!product)
          throw new PricingError(
            "A product in the sheet no longer exists. Reload and try again.",
          );
        const key = `${r.productId}:${r.variantId ?? ""}`;
        const label = product.name;
        let cur: { price: number; memberPrice: number | null };
        if (r.variantId) {
          const v = await tx.productVariant.findFirst({
            where: { id: r.variantId, productId: r.productId },
            select: { price: true, memberPrice: true },
          });
          if (!v)
            throw new PricingError(
              `${label}: that size no longer exists. Reload and try again.`,
            );
          cur = v;
        } else {
          if (product.variants.length)
            throw new PricingError(
              `${label} is sold in sizes — price each size.`,
            );
          // A product with no size gets its "Standard" size first: the size
          // price is the only price (lib/product-price). The row is then
          // priced as that size.
          const vid = await ensureDefaultVariant(r.productId, tx);
          r = { ...r, variantId: vid };
          const v = await tx.productVariant.findUniqueOrThrow({
            where: { id: vid },
            select: { price: true, memberPrice: true },
          });
          cur = v;
        }
        sizeOf.set(key, r.variantId);
        const price = r.price ?? cur.price;
        const member =
          r.memberPrice === undefined ? cur.memberPrice : r.memberPrice;
        if (price <= 0)
          throw new PricingError(
            `${label}: the regular price must be above $0.`,
          );
        if (member != null && member > 0 && member >= price)
          throw new PricingError(
            `${label}: the member price must be below the regular price.`,
          );

        const sizeData: { price?: number; memberPrice?: number | null } = {};
        if (r.price !== undefined && r.price !== cur.price) {
          sizeData.price = r.price;
          changes.push({ key, field: "price", from: cur.price, to: r.price });
        }
        if (r.memberPrice !== undefined && r.memberPrice !== cur.memberPrice) {
          sizeData.memberPrice = r.memberPrice || null;
          changes.push({
            key,
            field: "memberPrice",
            from: cur.memberPrice,
            to: r.memberPrice || null,
          });
        }
        if (Object.keys(sizeData).length) {
          // Always a size (every row resolved to one above); Product.price
          // is derived by syncProductPrice below.
          await tx.productVariant.update({
            where: { id: r.variantId! },
            data: sizeData,
          });
        }

        const econFields = [
          "supplierCost",
          "supplierRef",
          "marketMedian",
          "wholesalePrice",
        ] as const;
        if (econFields.some((f) => r[f] !== undefined)) {
          const variantKey = r.variantId ?? "";
          const existing = await tx.productEconomics.findUnique({
            where: {
              productId_variantKey: { productId: r.productId, variantKey },
            },
          });
          const data: Record<string, number | string | null> = {};
          for (const f of econFields) {
            if (r[f] === undefined) continue;
            const next = r[f] === "" ? null : (r[f] as number | string | null);
            const prev = (existing?.[f] ?? null) as number | string | null;
            if (next !== prev) {
              data[f] = next;
              changes.push({ key, field: f, from: prev, to: next });
            }
          }
          if (Object.keys(data).length) {
            await tx.productEconomics.upsert({
              where: {
                productId_variantKey: { productId: r.productId, variantKey },
              },
              create: {
                productId: r.productId,
                variantKey,
                variantId: r.variantId,
                ...data,
              },
              update: data,
            });
          }
        }
      }
      // Product.price follows its sizes (one helper, same transaction), and
      // every change lands in the price history.
      const actor = opts.actor ?? {};
      for (const id of new Set(patches.map((p) => p.productId)))
        await syncProductPrice(id, tx, actor);
      await recordPriceChanges(
        tx,
        changes.map((c) => ({
          productId: c.key.split(":")[0],
          variantId: sizeOf.get(c.key) ?? null,
          field: c.field,
          from: c.from,
          to: c.to,
        })),
        actor,
        opts.source ?? "pricing sheet",
      );
      if (opts.dryRun) throw new DryRunRollback();
    });
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e;
  }
  // Committed (not a dry run): the store must show the new prices at once.
  if (!opts.dryRun && changes.length) revalidateCatalog();
  return { changed: changes.length, changes };
}

/** Margin % of a price over cost, or null. */
export const marginPct = (price: number | null, cost: number | null) =>
  price && cost != null && price > 0
    ? Math.round(((price - cost) / price) * 1000) / 10
    : null;
/** Markup % of a price over cost, or null. */
export const markupPct = (price: number | null, cost: number | null) =>
  price && cost ? Math.round(((price - cost) / cost) * 1000) / 10 : null;
