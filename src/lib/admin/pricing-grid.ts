import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidateCatalog } from "@/lib/catalog-cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { derivedProductPrice, ensureDefaultVariant, recordPriceChanges, writeDerivedPrices, type Actor, type PriceChange } from "@/lib/product-price";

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
  // Five small reads in parallel rather than one nested query (which Prisma
  // runs as five sequential round trips): the sheet reloads after every save.
  const [base, categories, images, variants, economics] = await Promise.all([
    prisma.product.findMany({
      orderBy: [{ status: "asc" }, { name: "asc" }],
      select: { id: true, name: true, slug: true, sku: true, status: true, price: true, memberPrice: true, categoryId: true },
    }),
    prisma.category.findMany({ select: { id: true, name: true } }),
    prisma.productImage.findMany({
      where: { variantId: null },
      orderBy: { position: "asc" },
      select: { productId: true, url: true },
    }),
    prisma.productVariant.findMany({
      orderBy: { price: "asc" },
      select: { id: true, productId: true, name: true, sku: true, price: true, memberPrice: true },
    }),
    prisma.productEconomics.findMany(),
  ]);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const group = <T extends { productId: string }>(xs: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of xs) m.set(x.productId, [...(m.get(x.productId) ?? []), x]);
    return m;
  };
  const imgBy = group(images);
  const varBy = group(variants);
  const econBy = group(economics);
  const products = base.map((p) => ({
    ...p,
    category: p.categoryId ? { name: catName.get(p.categoryId) ?? "" } : null,
    images: (imgBy.get(p.id) ?? []).slice(0, 1),
    variants: varBy.get(p.id) ?? [],
    economics: econBy.get(p.id) ?? [],
  }));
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
const econValue = z.union([cents, z.string().trim().max(40)]).nullable();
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
        /**
         * Stale-form check: for each field being changed, the value the sheet
         * showed when it was loaded. A row whose stored value differs now was
         * saved by someone else in between, and is refused (not overwritten).
         */
        expected: z.record(z.string(), econValue).optional(),
      }),
    )
    .min(1)
    .max(2000),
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

export interface PricingChange {
  key: string;
  field: string;
  from: number | string | null;
  to: number | string | null;
}
export interface PricingRefusal {
  key: string;
  label: string;
  fields: string[];
  reason: string;
}
export interface PricingChunkResult {
  /** 1-based row numbers of the request this chunk covered. */
  fromRow: number;
  toRow: number;
  changed: number;
  ok: boolean;
  error?: string;
}
export interface PricingResult {
  changed: number;
  changes: PricingChange[];
  /** Rows refused because someone saved them after the sheet was opened. */
  refused: PricingRefusal[];
  /** One entry per committed (or previewed) batch of up to CHUNK_ROWS rows. */
  chunks: PricingChunkResult[];
}

/** Rows per transaction. Each chunk is all-or-nothing on its own. */
export const PRICING_CHUNK_ROWS = 100;
/**
 * Safety net only: a whole chunk is a fixed handful of statements, but a cold
 * database or a busy pool must never turn a valid save into a P2028.
 */
export const PRICING_TX_OPTIONS = { timeout: 60_000, maxWait: 15_000 } as const;

export const STALE_ROW_MESSAGE = "changed since you opened it — reload";

const ECON_FIELDS = [
  "supplierCost",
  "supplierRef",
  "marketMedian",
  "wholesalePrice",
] as const;
type EconField = (typeof ECON_FIELDS)[number];
type EconRow = Record<EconField, number | string | null>;

const sameValue = (a: unknown, b: unknown) =>
  (a === undefined || a === "" ? null : a) === (b === undefined || b === "" ? null : b);

/**
 * Validate business rules and apply the rows. Each chunk of up to
 * PRICING_CHUNK_ROWS rows is one transaction (all or nothing) made of a fixed
 * number of statements — every row is read up front in two queries, the
 * result is worked out in memory, and the writes go out as a few batched
 * statements — so a 100-row save costs the same handful of round trips as a
 * 1-row save. Every row is validated before ANY chunk is written, so a bad
 * price never leaves a half-applied sheet. `dryRun` runs the same writes and
 * rolls them back, so a preview is exactly what saving would do.
 */
export async function applyPricing(
  patches: PricingPatch[],
  opts: { dryRun?: boolean; actor?: Actor; source?: string } = {},
): Promise<PricingResult> {
  // One patch per row (a later entry for the same row wins field by field).
  const merged = new Map<string, PricingPatch>();
  for (const p of patches) {
    const key = `${p.productId}:${p.variantId ?? ""}`;
    const prev = merged.get(key);
    merged.set(
      key,
      prev
        ? { ...prev, ...p, expected: { ...prev.expected, ...p.expected } }
        : p,
    );
  }
  const rows = [...merged.values()];

  // More than one chunk: validate every row first (one read, no writes), so
  // a bad price on row 230 never leaves rows 1–200 saved. A single chunk
  // validates inside its own transaction before writing anything.
  if (rows.length > PRICING_CHUNK_ROWS)
    await planChunk(prisma, rows, { validateOnly: true });

  const result: PricingResult = { changed: 0, changes: [], refused: [], chunks: [] };
  const actor = opts.actor ?? {};
  for (let i = 0; i < rows.length; i += PRICING_CHUNK_ROWS) {
    const chunk = rows.slice(i, i + PRICING_CHUNK_ROWS);
    const range = { fromRow: i + 1, toRow: i + chunk.length };
    let planned: Awaited<ReturnType<typeof planChunk>> | null = null;
    try {
      await prisma.$transaction(async (tx) => {
        planned = await planChunk(tx, chunk, { actor, source: opts.source });
        if (opts.dryRun) throw new DryRunRollback();
      }, PRICING_TX_OPTIONS);
    } catch (e) {
      if (!(e instanceof DryRunRollback)) {
        // Earlier chunks are committed; say exactly which rows were not.
        if (result.chunks.length && !opts.dryRun) {
          result.chunks.push({
            ...range,
            changed: 0,
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
          if (result.changed) revalidateCatalog();
          throw new PricingPartialError(result, e);
        }
        throw e;
      }
    }
    const p = planned as Awaited<ReturnType<typeof planChunk>> | null;
    if (p) {
      result.changes.push(...p.changes);
      result.refused.push(...p.refused);
      result.changed += p.changes.length;
      result.chunks.push({ ...range, changed: p.changes.length, ok: true });
    }
  }
  // Committed (not a dry run): the store must show the new prices at once.
  if (!opts.dryRun && result.changed) revalidateCatalog();
  return result;
}

/** Some chunks committed, a later one failed: carries what did save. */
export class PricingPartialError extends Error {
  constructor(
    public readonly partial: PricingResult,
    cause: unknown,
  ) {
    const done = partial.chunks.filter((c) => c.ok);
    const failed = partial.chunks.find((c) => !c.ok);
    super(
      `Saved rows 1–${done[done.length - 1]?.toRow ?? 0} (${partial.changed} change${partial.changed === 1 ? "" : "s"}); rows ${failed?.fromRow}–${failed?.toRow} were NOT saved: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

type EconState = {
  id: string;
  productId: string;
  variantKey: string;
  supplierCost: number | null;
  supplierRef: string | null;
  marketMedian: number | null;
  wholesalePrice: number | null;
};
type ProductState = {
  id: string;
  name: string;
  price: number;
  memberPrice: number | null;
  variants: Array<{ id: string; name: string; price: number; memberPrice: number | null }>;
  econ: EconState[];
};

/**
 * Everything a chunk needs, in ONE query: the products, their sizes and
 * their economics. Inside the save's transaction the product rows are locked
 * (FOR UPDATE), so two saves of the same products queue instead of reading
 * the same "before" and overwriting each other.
 */
async function readPricingState(
  db: Tx | typeof prisma,
  productIds: string[],
  opts: { lock: boolean },
): Promise<{ products: ProductState[]; econRows: EconState[] }> {
  if (!productIds.length) return { products: [], econRows: [] };
  const lock = opts.lock ? Prisma.sql`FOR UPDATE OF p` : Prisma.empty;
  const products = await db.$queryRaw<ProductState[]>`
    SELECT p.id, p.name, p.price, p."memberPrice",
      COALESCE((SELECT json_agg(json_build_object('id', v.id, 'name', v.name, 'price', v.price, 'memberPrice', v."memberPrice") ORDER BY v.price)
                  FROM product_variants v WHERE v."productId" = p.id), '[]'::json) AS variants,
      COALESCE((SELECT json_agg(json_build_object('id', e.id, 'productId', e."productId", 'variantKey', e."variantKey",
                  'supplierCost', e."supplierCost", 'supplierRef', e."supplierRef", 'marketMedian', e."marketMedian", 'wholesalePrice', e."wholesalePrice"))
                  FROM product_economics e WHERE e."productId" = p.id), '[]'::json) AS econ
      FROM products p
     WHERE p.id IN (${Prisma.join(productIds)})
     ${lock}`;
  return { products, econRows: products.flatMap((p) => p.econ) };
}

/**
 * Work out (and, unless validateOnly, write) one chunk. Reads: products with
 * their sizes, and economics — 2 queries. Writes: one UPDATE for sizes, one
 * upsert for economics, the derived Product.price sync (3), one audit insert.
 */
async function planChunk(
  db: Tx | typeof prisma,
  rows: PricingPatch[],
  opts: { validateOnly?: boolean; actor?: Actor; source?: string },
): Promise<{ changes: PricingChange[]; refused: PricingRefusal[] }> {
  const productIds = [...new Set(rows.map((r) => r.productId))];
  const { products, econRows } = await readPricingState(db, productIds, {
    lock: !opts.validateOnly,
  });
  const productById = new Map(products.map((p) => [p.id, p]));
  const econByKey = new Map(econRows.map((e) => [`${e.productId}:${e.variantKey}`, e]));

  const changes: PricingChange[] = [];
  const refused: PricingRefusal[] = [];
  const sizeUpdates: Array<{
    id: string;
    productId: string;
    setPrice: boolean;
    price: number;
    setMember: boolean;
    member: number | null;
  }> = [];
  const econUpserts: Array<{
    productId: string;
    variantKey: string;
    variantId: string | null;
    existingId: string | null;
    data: EconRow;
  }> = [];
  const needsDefaultSize: string[] = [];
  const sizeOf = new Map<string, string | null>();

  for (const r of rows) {
    const product = productById.get(r.productId);
    if (!product)
      throw new PricingError(
        "A product in the sheet no longer exists. Reload and try again.",
      );
    const key = `${r.productId}:${r.variantId ?? ""}`;
    const label = product.name;
    let variantId: string | null = r.variantId;
    let cur: { price: number; memberPrice: number | null };
    if (r.variantId) {
      const v = product.variants.find((x) => x.id === r.variantId);
      if (!v)
        throw new PricingError(
          `${label}: that size no longer exists. Reload and try again.`,
        );
      cur = v;
    } else {
      if (product.variants.length)
        throw new PricingError(`${label} is sold in sizes — price each size.`);
      // A product with no size gets its "Standard" size first: the size price
      // is the only price (lib/product-price). Rare since 009b. Until it is
      // created the row's current price is the product's own.
      cur = { price: product.price, memberPrice: product.memberPrice };
      variantId = null;
      needsDefaultSize.push(r.productId);
    }
    const econKeyNow = `${r.productId}:${r.variantId ?? ""}`;
    const existing = econByKey.get(econKeyNow) ?? null;

    // Stale-form check: the sheet's view of each field it is changing.
    if (r.expected) {
      const now: Record<string, unknown> = {
        price: cur.price,
        memberPrice: cur.memberPrice,
        supplierCost: existing?.supplierCost ?? null,
        supplierRef: existing?.supplierRef ?? null,
        marketMedian: existing?.marketMedian ?? null,
        wholesalePrice: existing?.wholesalePrice ?? null,
      };
      const stale = Object.keys(r.expected).filter(
        (f) => f in now && !sameValue(now[f], r.expected![f]),
      );
      if (stale.length) {
        const size = product.variants.find((v) => v.id === r.variantId)?.name;
        refused.push({
          key,
          label: size ? `${label} ${size}` : label,
          fields: stale,
          reason: STALE_ROW_MESSAGE,
        });
        continue;
      }
    }

    const price = r.price ?? cur.price;
    const member = r.memberPrice === undefined ? cur.memberPrice : r.memberPrice;
    if (price <= 0)
      throw new PricingError(`${label}: the regular price must be above $0.`);
    if (member != null && member > 0 && member >= price)
      throw new PricingError(
        `${label}: the member price must be below the regular price.`,
      );

    const setPrice = r.price !== undefined && r.price !== cur.price;
    const setMember =
      r.memberPrice !== undefined && (r.memberPrice || null) !== cur.memberPrice;
    if (setPrice) changes.push({ key, field: "price", from: cur.price, to: r.price! });
    if (setMember)
      changes.push({
        key,
        field: "memberPrice",
        from: cur.memberPrice,
        to: r.memberPrice || null,
      });
    if ((setPrice || setMember) && variantId)
      sizeUpdates.push({
        id: variantId,
        productId: r.productId,
        setPrice,
        price: r.price ?? cur.price,
        setMember,
        member: r.memberPrice || null,
      });
    sizeOf.set(key, variantId);

    if (ECON_FIELDS.some((f) => r[f] !== undefined)) {
      const data = {} as EconRow;
      let touched = false;
      for (const f of ECON_FIELDS) {
        const prev = (existing?.[f] ?? null) as number | string | null;
        if (r[f] === undefined) {
          data[f] = prev;
          continue;
        }
        const next = r[f] === "" ? null : (r[f] as number | string | null);
        data[f] = next;
        if (next !== prev) {
          touched = true;
          changes.push({ key, field: f, from: prev, to: next });
        }
      }
      if (touched)
        econUpserts.push({
          productId: r.productId,
          variantKey: variantId ?? "",
          variantId,
          existingId: existing?.id ?? null,
          data,
        });
    }
    if (!variantId && (setPrice || setMember))
      // Priced once the Standard size exists (below).
      sizeUpdates.push({
        id: `__default:${r.productId}`,
        productId: r.productId,
        setPrice,
        price: r.price ?? cur.price,
        setMember,
        member: r.memberPrice || null,
      });
  }
  if (opts.validateOnly) return { changes, refused };

  // Products with no size: create their Standard size (rare; one-off each).
  const defaultIds = new Map<string, string>();
  for (const pid of new Set(needsDefaultSize)) {
    const vid = await ensureDefaultVariant(pid, db);
    defaultIds.set(pid, vid);
  }
  const resolve = (id: string) =>
    id.startsWith("__default:") ? defaultIds.get(id.slice(10))! : id;
  for (const [key, v] of sizeOf)
    if (v === null) sizeOf.set(key, defaultIds.get(key.split(":")[0]) ?? null);
  for (const e of econUpserts)
    if (!e.variantId && defaultIds.has(e.productId)) {
      e.variantId = defaultIds.get(e.productId)!;
      e.variantKey = e.variantId;
    }

  // 1. Size prices — one statement.
  if (sizeUpdates.length) {
    const values = Prisma.join(
      sizeUpdates.map(
        (u) =>
          Prisma.sql`(${resolve(u.id)}::text, ${u.setPrice}::boolean, ${u.price}::int, ${u.setMember}::boolean, ${u.member}::int)`,
      ),
    );
    await db.$executeRaw`
      UPDATE product_variants AS v
         SET price = CASE WHEN d.set_price THEN d.price ELSE v.price END,
             "memberPrice" = CASE WHEN d.set_member THEN d.member ELSE v."memberPrice" END
        FROM (VALUES ${values}) AS d(id, set_price, price, set_member, member)
       WHERE v.id = d.id`;
  }

  // 2. Admin-only economics — one upsert.
  if (econUpserts.length) {
    const values = Prisma.join(
      econUpserts.map(
        (e) =>
          Prisma.sql`(${e.existingId ?? `econ_${randomUUID().replace(/-/g, "")}`}::text, ${e.productId}::text, ${e.variantKey}::text, ${e.variantId}::text,
            ${e.data.supplierCost as number | null}::int, ${e.data.supplierRef as string | null}::text, ${e.data.marketMedian as number | null}::int, ${e.data.wholesalePrice as number | null}::int, now())`,
      ),
    );
    await db.$executeRaw`
      INSERT INTO product_economics (id, "productId", "variantKey", "variantId", "supplierCost", "supplierRef", "marketMedian", "wholesalePrice", "updatedAt")
      VALUES ${values}
      ON CONFLICT ("productId", "variantKey") DO UPDATE SET
        "variantId" = COALESCE(EXCLUDED."variantId", product_economics."variantId"),
        "supplierCost" = EXCLUDED."supplierCost",
        "supplierRef" = EXCLUDED."supplierRef",
        "marketMedian" = EXCLUDED."marketMedian",
        "wholesalePrice" = EXCLUDED."wholesalePrice",
        "updatedAt" = now()`;
  }

  // 3. Product.price follows its sizes: worked out in memory from the sizes
  // read above (locked, so nobody changed them since) plus this chunk's
  // writes — the same rule as syncProductPrice — and written in one UPDATE.
  const actor = opts.actor ?? {};
  const finalPrice = new Map(sizeUpdates.map((u) => [resolve(u.id), u.price]));
  const derived: PriceChange[] = [];
  for (const pid of new Set(sizeUpdates.map((u) => u.productId))) {
    const product = productById.get(pid)!;
    const sizes = product.variants.length
      ? product.variants.map((v) => finalPrice.get(v.id) ?? v.price)
      : [finalPrice.get(defaultIds.get(pid)!) ?? product.price];
    const to = derivedProductPrice(sizes);
    if (to != null && to !== product.price)
      derived.push({ productId: pid, variantId: null, field: "price", from: product.price, to, source: "derived from sizes" });
  }
  await writeDerivedPrices(db, derived);

  // 4. Price history: one AuditLog row per change, one insert.
  await recordPriceChanges(
    db,
    [
      ...changes.map((c) => ({
        productId: c.key.split(":")[0],
        variantId: sizeOf.get(c.key) ?? null,
        field: c.field,
        from: c.from,
        to: c.to,
      })),
      ...derived,
    ],
    actor,
    opts.source ?? "pricing sheet",
  );
  return { changes, refused };
}

/** Margin % of a price over cost, or null. */
export const marginPct = (price: number | null, cost: number | null) =>
  price && cost != null && price > 0
    ? Math.round(((price - cost) / price) * 1000) / 10
    : null;
/** Markup % of a price over cost, or null. */
export const markupPct = (price: number | null, cost: number | null) =>
  price && cost ? Math.round(((price - cost) / cost) * 1000) / 10 : null;
