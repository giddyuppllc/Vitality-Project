/**
 * Who may do what in the admin console.
 *
 * ADMIN        everything (unchanged — adminSession() still means ADMIN only,
 *              so every route that uses it stays owner-only).
 * FULFILMENT   staff who pack and ship: the order list and order pages,
 *              packing slips, the orders CSV, tracking, the Processing /
 *              Shipped / Delivered statuses and the fulfilments screen.
 *              Never: payment (mark paid), refunds, cancelling, order notes,
 *              settings, pricing, margins, customer records, affiliates…
 *
 * Pure and dependency-free on purpose: the proxy (src/proxy.ts) imports it
 * to decide which /admin pages a staff session may open.
 */

export const STAFF_ROLES = ['ADMIN', 'FULFILMENT'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

export type Permission =
  | 'orders.view' // order list + order page (no customer record, no money actions)
  | 'orders.ship' // tracking + Processing / Shipped / Delivered (one or bulk)
  | 'orders.export' // orders CSV
  | 'orders.slips' // packing slips
  | 'fulfillments.manage' // fulfilments list + ship / status (not cancel)

const FULFILMENT_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  'orders.view',
  'orders.ship',
  'orders.export',
  'orders.slips',
  'fulfillments.manage',
])

export function isStaffRole(role: unknown): role is StaffRole {
  return role === 'ADMIN' || role === 'FULFILMENT'
}

export function can(role: unknown, perm: Permission): boolean {
  if (role === 'ADMIN') return true
  if (role === 'FULFILMENT') return FULFILMENT_PERMISSIONS.has(perm)
  return false
}

/** Where a fulfilment session lands (their /admin home). */
export const FULFILMENT_HOME = '/admin/orders'

/** /admin pages a FULFILMENT session may open (each prefix and below). */
const FULFILMENT_PAGES = ['/admin/orders', '/admin/fulfillments']

/**
 * The page-level rule the proxy applies: 'ok' to render, 'home' to send a
 * staff member to their start page, 'login' for anyone else.
 */
export function adminPageAccess(role: unknown, pathname: string): 'ok' | 'home' | 'login' {
  if (role === 'ADMIN') return 'ok'
  if (role !== 'FULFILMENT') return 'login'
  const path = pathname.replace(/\/+$/, '') || '/'
  if (FULFILMENT_PAGES.some((p) => path === p || path.startsWith(`${p}/`))) return 'ok'
  return 'home'
}

/** Sidebar links a role sees (null = every link, i.e. ADMIN). */
export function visibleAdminLinks(role: unknown): string[] | null {
  if (role === 'ADMIN') return null
  if (role === 'FULFILMENT') return [...FULFILMENT_PAGES]
  return []
}

/** Order PATCH fields + statuses a FULFILMENT session may send. */
export const SHIPPING_STATUSES = ['PROCESSING', 'SHIPPED', 'DELIVERED'] as const
export const SHIPPING_FIELDS = new Set(['status', 'trackingNumber', 'trackingUrl'])
