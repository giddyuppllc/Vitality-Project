'use client'

import Link from 'next/link'
import Image from 'next/image'
import { ShoppingCart, User, Menu, X, ChevronDown, Search } from 'lucide-react'
import { useCart, useCartItemCount, useCartHydrated } from '@/hooks/useCart'
import { useSession, signOut } from 'next-auth/react'
import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { buttonClasses } from '@/components/ui/button'
import { SearchBar } from '@/components/store/search-bar'
import { useAccountPortals } from '@/components/store/account-portals'
import { portalLinks } from '@/lib/account-portals-shared'

import { contentBlock, menuGroups, menuList, MENU_CATEGORIES, type ContentMenuItem } from '@/lib/site-content-defs'

type NavLink = { href: string; label: string; accent?: boolean; lead?: boolean }

/**
 * The menu's links come from admin → Page copy → Every page → Top menu (the
 * shipped menu when not passed); "@categories" expands to the categories
 * with something on sale (store layout).
 */
function buildMenu(items: ContentMenuItem[], categories: { slug: string; name: string }[]) {
  return menuGroups(items).map(({ group, items }) => {
    const hasCategories = items.some((i) => i.href === MENU_CATEGORIES)
    const links: NavLink[] = items.flatMap((i, idx) =>
      i.href === MENU_CATEGORIES
        ? categories.map((c) => ({ href: `/products?category=${encodeURIComponent(c.slug)}`, label: c.name }))
        : [{ href: i.href, label: i.label, accent: i.accent, lead: hasCategories && idx === 0 }],
    )
    return { group, links }
  })
}

function MenuLink({ link, className, onClick }: { link: NavLink; className: string; onClick?: () => void }) {
  return link.href.startsWith('https://') ? (
    <a href={link.href} className={className} onClick={onClick}>{link.label}</a>
  ) : (
    <Link href={link.href} className={className} onClick={onClick}>{link.label}</Link>
  )
}

export function Navbar({ categories = [], menu }: { categories?: { slug: string; name: string }[]; menu?: ContentMenuItem[] }) {
  const entries = buildMenu(menu ?? menuList(contentBlock('site.navMenu')!.defaults, 'items'), categories)
  // Derived, not stored — see useCart.ts. Reading a stored count is what
  // pinned this badge at 0.
  const itemCount = useCartItemCount()
  const hydrated = useCartHydrated((s) => s.hydrated)
  const { data: session } = useSession()
  const portals = portalLinks(useAccountPortals())
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const pathname = usePathname()
  // Something just landed in the cart: bump re-keys the badge + icon so their
  // pop animation plays (only on an increase after hydration, never on load).
  const [bump, setBump] = useState(0)
  const prevCount = useRef<number | null>(null)
  useEffect(() => {
    if (!hydrated) return
    if (prevCount.current !== null && itemCount > prevCount.current) setBump((b) => b + 1)
    prevCount.current = itemCount
  }, [itemCount, hydrated])

  return (
    <nav aria-label="Main" className="store-nav relative w-full glass-elevated !rounded-none !border-x-0 !border-t-0 border-b border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20 md:h-44">

          {/* Logo */}
          <Link href="/" className="flex items-center shrink-0">
            <Image
              src="/logo-edited.png"
              alt="The Vitality Project"
              width={900}
              height={900}
              className="h-20 md:h-40 w-auto object-contain -my-1 md:my-0"
              style={{ filter: 'invert(1) hue-rotate(180deg) brightness(1.15)' }}
              priority
            />
          </Link>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-6">
            {entries.map((entry, ei) =>
              entry.group ? (
                <div key={`g-${entry.group}-${ei}`} className="relative group">
                  <button type="button" aria-haspopup="true" className="flex items-center gap-1 text-sm text-white/60 hover:text-white transition-colors py-2">
                    {entry.group} <ChevronDown className="w-3.5 h-3.5 mt-0.5 transition-transform duration-300 group-hover:rotate-180 group-focus-within:rotate-180" />
                  </button>
                  <div className="store-menu absolute left-0 top-full pt-2 invisible group-hover:visible group-focus-within:visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                    <div className="glass rounded-xl py-1.5 w-56 shadow-xl shadow-black/40">
                      {entry.links.map((link) => (
                        <MenuLink
                          key={link.href}
                          link={link}
                          className={`block px-4 py-2 text-sm transition-colors hover:bg-white/5 ${
                            link.lead ? 'text-white font-medium border-b border-white/10 mb-1' : 'text-white/60 hover:text-white'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                entry.links.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={pathname === link.href ? 'page' : undefined}
                    className={
                      link.accent
                        ? 'store-nav-link py-2 text-sm text-brand-300 hover:text-brand-200 transition-colors font-medium flex items-center gap-1.5'
                        : 'store-nav-link py-2 text-sm text-white/60 hover:text-white aria-[current=page]:text-white transition-colors'
                    }
                  >
                    {link.label}
                  </Link>
                ))
              ),
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1 sm:gap-2">
            {/* Search */}
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className="w-11 h-11 flex items-center justify-center rounded-full text-white/60 hover:text-white hover:bg-white/5 transition-colors"
              aria-label="Search"
              aria-expanded={searchOpen}
            >
              <Search className="w-5 h-5" />
            </button>

            {/* Cart */}
            <Link
              href="/cart"
              aria-label={hydrated && itemCount > 0 ? `Cart, ${itemCount} item${itemCount === 1 ? '' : 's'}` : 'Cart'}
              className="relative w-11 h-11 flex items-center justify-center rounded-full text-white/60 hover:text-white hover:bg-white/5 transition-colors"
            >
              <ShoppingCart key={`c${bump}`} className={`w-5 h-5 ${bump ? 'store-cart-nudge' : ''}`} />
              {hydrated && itemCount > 0 && (
                <span
                  key={`b${bump}`}
                  className={`absolute top-0 right-0 min-w-5 h-5 px-1 bg-brand-500 rounded-full text-xs flex items-center justify-center text-white font-bold shadow-[0_0_12px_rgba(98,112,242,0.8)] ${bump ? 'store-badge' : ''}`}
                >
                  {itemCount > 9 ? '9+' : itemCount}
                </span>
              )}
            </Link>

            {/* Account */}
            {session ? (
              <div className="relative group">
                <button type="button" aria-label="Account menu" aria-haspopup="true" className="w-11 h-11 flex items-center justify-center rounded-full text-white/60 hover:text-white hover:bg-white/5 transition-colors">
                  <User className="w-5 h-5" />
                </button>
                <div className="store-menu absolute right-0 top-full mt-2 w-48 glass rounded-xl p-2 invisible group-hover:visible group-focus-within:visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                  <Link href="/account" className="block px-3 py-2 text-sm text-white/70 hover:text-white hover:bg-white/5 rounded-lg">My Account</Link>
                  <Link href="/account/orders" className="block px-3 py-2 text-sm text-white/70 hover:text-white hover:bg-white/5 rounded-lg">Orders</Link>
                  {portals.map((p) =>
                    p.plain ? (
                      // /clubhouse mints a one-time sign-in token: never prefetched.
                      <a key={p.key} href={p.href} className="block px-3 py-2 text-sm text-white/70 hover:text-white hover:bg-white/5 rounded-lg">{p.label}</a>
                    ) : (
                      <Link key={p.key} href={p.href} className="block px-3 py-2 text-sm text-white/70 hover:text-white hover:bg-white/5 rounded-lg">{p.label}</Link>
                    ),
                  )}
                  {session.user.role === 'ADMIN' && (
                    <Link href="/admin" className="block px-3 py-2 text-sm text-brand-400 hover:text-brand-300 hover:bg-white/5 rounded-lg">Admin Panel</Link>
                  )}
                  <button
                    onClick={() => signOut()}
                    className="w-full text-left px-3 py-2 text-sm text-red-400 hover:text-red-300 hover:bg-white/5 rounded-lg"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <Link href="/auth/login" className={buttonClasses({ size: 'sm', variant: 'outline' })}>
                Sign In
              </Link>
            )}

            {/* Mobile toggle */}
            <button
              type="button"
              className="md:hidden w-11 h-11 -mr-2 flex items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/5"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Search drawer */}
      {searchOpen && (
        <div className="store-drop border-t border-white/10 bg-[#0d0f22]/95 backdrop-blur-xl px-4 py-3">
          <div className="max-w-2xl mx-auto">
            <SearchBar autoFocus variant="full" onClose={() => setSearchOpen(false)} />
          </div>
        </div>
      )}

      {/* Mobile nav */}
      {mobileOpen && (
        <div className="store-drop md:hidden border-t border-white/10 bg-[#0d0f22]/95 backdrop-blur-xl px-4 py-4 space-y-1 max-h-[75dvh] overflow-y-auto overscroll-contain shadow-[0_30px_60px_-20px_rgba(0,0,0,0.9)]">
          {entries.map((entry, ei) => (
            <div key={`m-${entry.group}-${ei}`}>
              {ei > 0 && (entry.group || entries[ei - 1].group) && <div className="border-t border-white/10 pt-2 mt-2" />}
              {entry.group && <p className="text-xs font-medium text-white/30 uppercase tracking-wider px-3 pb-1">{entry.group}</p>}
              {entry.links.map((link) => (
                <MenuLink
                  key={link.href}
                  link={link}
                  onClick={() => setMobileOpen(false)}
                  className={
                    link.accent
                      ? 'px-3 py-2 text-brand-300 font-medium hover:text-brand-200 transition-colors rounded-lg hover:bg-white/5 flex items-center gap-2'
                      : 'block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5'
                  }
                />
              ))}
            </div>
          ))}
          {session && (
            <>
              <div className="border-t border-white/10 pt-2 mt-2" />
              <Link
                href="/account"
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
              >
                My Account
              </Link>
              <Link
                href="/account/orders"
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
              >
                Orders
              </Link>
              {portals.map((p) =>
                p.plain ? (
                  <a
                    key={p.key}
                    href={p.href}
                    className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
                  >
                    {p.label}
                  </a>
                ) : (
                  <Link
                    key={p.key}
                    href={p.href}
                    onClick={() => setMobileOpen(false)}
                    className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
                  >
                    {p.label}
                  </Link>
                ),
              )}
              <button
                type="button"
                onClick={() => signOut()}
                className="block w-full text-left px-3 py-2 text-red-400 hover:text-red-300 transition-colors rounded-lg hover:bg-white/5"
              >
                Sign Out
              </button>
            </>
          )}
        </div>
      )}
    </nav>
  )
}
