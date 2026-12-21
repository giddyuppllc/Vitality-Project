/**
 * Shared (browser-safe) half of lib/account-portals.ts.
 *
 * Which portals a signed-in shopper can open, for the account menu (the
 * account sidebar and the header's account dropdown). Each rule is the same
 * check the portal itself makes, so a link is shown exactly when it works:
 *
 *   business  — any OrgMember row (owner or staff)      src/app/business/layout.tsx
 *   member    — Membership tier ≠ NONE and ACTIVE       src/app/clubhouse/route.ts
 *   wholesale — WholesaleAccount linked to this login
 *               (userId) and APPROVED                   lib/wholesale.ts getWholesaleAccess
 */
export interface PortalFlags {
  business: boolean
  member: boolean
  wholesale: boolean
}

export const NO_PORTALS: PortalFlags = { business: false, member: false, wholesale: false }

export interface PortalLink {
  href: string
  label: string
  key: 'membership' | 'clubhouse' | 'business' | 'wholesale'
  /**
   * Render as a plain <a>, never a prefetching <Link>: /clubhouse mints a
   * single-use sign-in token for the .vip site on every request.
   */
  plain?: boolean
}

/** The portal links a signed-in shopper sees, in menu order. */
export function portalLinks(flags: PortalFlags): PortalLink[] {
  const out: PortalLink[] = [{ key: 'membership', href: '/account/membership', label: 'Membership' }]
  if (flags.member) out.push({ key: 'clubhouse', href: '/clubhouse', label: 'Clubhouse', plain: true })
  if (flags.business) out.push({ key: 'business', href: '/business', label: 'Business portal' })
  if (flags.wholesale) out.push({ key: 'wholesale', href: '/wholesale/portal', label: 'Wholesale portal' })
  return out
}

export function isPortalFlags(v: unknown): v is PortalFlags {
  const p = v as PortalFlags | null
  return !!p && typeof p.business === 'boolean' && typeof p.member === 'boolean' && typeof p.wholesale === 'boolean'
}
