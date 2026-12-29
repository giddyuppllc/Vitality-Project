import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { invalidateStacks } from '@/lib/stacks'
import { MAX_STACK_PCT } from '@/lib/stack-pricing'

/**
 * Admin writes for stacks & bundles (/admin/stacks, /api/admin/stacks).
 * Every rule the cart engine relies on (lib/stack-pricing dealIsPriceable)
 * is enforced here, so a stack that saves is a stack that prices.
 */

export const STACK_ACCENTS = [
  { value: 'from-emerald-500/20 to-teal-500/10', label: 'Emerald' },
  { value: 'from-violet-500/20 to-fuchsia-500/10', label: 'Violet' },
  { value: 'from-sky-500/20 to-cyan-500/10', label: 'Sky' },
  { value: 'from-amber-500/20 to-orange-500/10', label: 'Amber' },
  { value: 'from-rose-500/20 to-pink-500/10', label: 'Rose' },
  { value: 'from-white/[0.06] to-white/[0.02]', label: 'Neutral' },
] as const

const optText = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => (v && v.trim() ? v.trim() : null))

export const stackInputSchema = z.object({
  name: z.string().trim().min(2, 'Give the stack a name').max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'The web address needs at least 2 characters')
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Web address: lower-case letters, numbers and single dashes only'),
  shortDesc: z.string().trim().max(200).default(''),
  description: z.string().trim().max(4000).default(''),
  imageUrl: optText(500),
  accentClass: z
    .string()
    .nullish()
    .refine((v) => !v || STACK_ACCENTS.some((a) => a.value === v), 'Pick one of the colours'),
  pricing: z.enum(['VOLUME', 'PERCENT', 'FIXED']),
  discountPct: z.number().int().min(1).max(MAX_STACK_PCT).nullish(),
  setPriceCents: z.number().int().min(1).max(10_000_000).nullish(),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
  seoTitle: optText(70),
  seoDescription: optText(170),
  components: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().min(1).nullish(),
        lockSize: z.boolean().default(false),
        quantity: z.number().int().min(1).max(10).default(1),
        blurb: optText(200),
      }),
    )
    .min(2, 'A stack needs at least two products')
    .max(12),
})

export type StackInput = z.infer<typeof stackInputSchema>

export class StackInputError extends Error {}

/** Cross-field checks against the live catalogue. Throws StackInputError. */
async function checkAgainstCatalogue(input: StackInput) {
  const ids = input.components.map((c) => c.productId)
  if (new Set(ids).size !== ids.length) throw new StackInputError('Each product can be in a stack once (use "units per set" for more).')
  const products = await prisma.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, variants: { select: { id: true, name: true, price: true } } },
  })
  const byId = new Map(products.map((p) => [p.id, p]))
  let lockedValue = 0
  for (const c of input.components) {
    const p = byId.get(c.productId)
    if (!p) throw new StackInputError('One of the products no longer exists. Remove it and save again.')
    if (c.variantId) {
      const v = p.variants.find((x) => x.id === c.variantId)
      if (!v) throw new StackInputError(`The size picked for ${p.name} is not one of its sizes.`)
      lockedValue += v.price * c.quantity
    }
    if (c.lockSize && !c.variantId) throw new StackInputError(`Pick the size to lock for ${p.name}.`)
  }
  if (input.pricing === 'PERCENT' && !input.discountPct) throw new StackInputError('Enter the % off for each complete set.')
  if (input.pricing === 'FIXED') {
    if (!input.setPriceCents) throw new StackInputError('Enter the set price.')
    const unlocked = input.components.filter((c) => !c.lockSize || !c.variantId)
    if (unlocked.length) throw new StackInputError('A set price is for set sizes: lock the size of every product.')
    if (input.setPriceCents >= lockedValue) {
      throw new StackInputError(
        `The set price must be below the products bought separately ($${(lockedValue / 100).toFixed(2)}), or there is no saving.`,
      )
    }
  }
}

function data(input: StackInput) {
  return {
    name: input.name,
    slug: input.slug,
    shortDesc: input.shortDesc,
    description: input.description,
    imageUrl: input.imageUrl,
    accentClass: input.accentClass ?? null,
    pricing: input.pricing,
    discountPct: input.pricing === 'PERCENT' ? (input.discountPct ?? null) : null,
    setPriceCents: input.pricing === 'FIXED' ? (input.setPriceCents ?? null) : null,
    active: input.active,
    sortOrder: input.sortOrder,
    seoTitle: input.seoTitle,
    seoDescription: input.seoDescription,
  }
}

const componentRows = (input: StackInput) =>
  input.components.map((c, position) => ({
    productId: c.productId,
    variantId: c.variantId ?? null,
    lockSize: !!c.lockSize && !!c.variantId,
    quantity: c.quantity,
    blurb: c.blurb,
    position,
  }))

const slugTaken = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'

export async function createStack(input: StackInput) {
  await checkAgainstCatalogue(input)
  try {
    const created = await prisma.stack.create({
      data: { ...data(input), components: { create: componentRows(input) } },
      include: { components: true },
    })
    invalidateStacks()
    return created
  } catch (err) {
    if (slugTaken(err)) throw new StackInputError('Another stack already uses that web address.')
    throw err
  }
}

export async function updateStack(id: string, input: StackInput, expectedUpdatedAt?: string | null) {
  await checkAgainstCatalogue(input)
  const before = await prisma.stack.findUnique({ where: { id }, include: { components: { orderBy: { position: 'asc' } } } })
  if (!before) return null
  // Stale-form guard: someone else saved this stack after this form loaded.
  if (expectedUpdatedAt && new Date(expectedUpdatedAt).getTime() !== before.updatedAt.getTime()) {
    throw new StackInputError('This stack was changed by someone else since you opened it. Reload the page to see their changes.')
  }
  try {
    const after = await prisma.$transaction(async (tx) => {
      await tx.stackComponent.deleteMany({ where: { stackId: id } })
      return tx.stack.update({
        where: { id },
        data: { ...data(input), components: { create: componentRows(input) } },
        include: { components: { orderBy: { position: 'asc' } } },
      })
    })
    invalidateStacks()
    return { before, after }
  } catch (err) {
    if (slugTaken(err)) throw new StackInputError('Another stack already uses that web address.')
    throw err
  }
}

export async function deleteStack(id: string) {
  const before = await prisma.stack.findUnique({ where: { id }, include: { components: true } })
  if (!before) return null
  await prisma.stack.delete({ where: { id } })
  invalidateStacks()
  return before
}

/** Field-by-field changes for the audit log (component list as a summary). */
export function stackChanges(
  before: Record<string, unknown> & { components: Array<{ productId: string; variantId: string | null; lockSize: boolean; quantity: number }> },
  after: Record<string, unknown> & { components: Array<{ productId: string; variantId: string | null; lockSize: boolean; quantity: number }> },
) {
  const keys = ['name', 'slug', 'shortDesc', 'description', 'imageUrl', 'accentClass', 'pricing', 'discountPct', 'setPriceCents', 'active', 'sortOrder', 'seoTitle', 'seoDescription']
  const out: Record<string, { from: unknown; to: unknown }> = {}
  for (const k of keys) if (before[k] !== after[k]) out[k] = { from: before[k], to: after[k] }
  const sig = (cs: typeof before.components) => cs.map((c) => `${c.productId}:${c.variantId ?? ''}:${c.lockSize ? 'L' : ''}:${c.quantity}`).join(',')
  if (sig(before.components) !== sig(after.components)) out.components = { from: sig(before.components), to: sig(after.components) }
  return out
}
