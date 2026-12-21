'use client'

import Link from 'next/link'
import Image from 'next/image'
import { ShoppingCart, User, Menu, X, ChevronDown, Search } from 'lucide-react'
import { useCart, useCartItemCount, useCartHydrated } from '@/hooks/useCart'
import { useSession, signOut } from 'next-auth/react'
import { useState } from 'react'
import { buttonClasses } from '@/components/ui/button'
import { SearchBar } from '@/components/store/search-bar'
import { useAccountPortals } from '@/components/store/account-portals'
import { portalLinks } from '@/lib/account-portals-shared'

/** Fixed links above the categories; the categories come from the database (store layout). */
const shopLinks = [
  { href: '/products', label: 'All Products' },
  { href: '/stacks', label: 'Stacks' },
]

const learnLinks = [
  { href: '/what-are-peptides', label: 'The Biological Blueprint' },
  { href: '/how-peptides-work', label: 'How Peptides Work' },
  { href: '/peptides-benefits', label: 'Research Applications' },
  { href: '/peptides-safety', label: 'Safety & Quality' },
  { href: '/learn/research-hygiene', label: 'Research Hygiene' },
  { href: '/peptides-legality', label: 'Legality' },
]

export function Navbar({ categories = [] }: { categories?: { slug: string; name: string }[] }) {
  const shopCategories = [
    ...shopLinks,
    ...categories.map((c) => ({ href: `/products?category=${encodeURIComponent(c.slug)}`, label: c.name })),
  ]
  // Derived, not stored — see useCart.ts. Reading a stored count is what
  // pinned this badge at 0.
  const itemCount = useCartItemCount()
  const hydrated = useCartHydrated((s) => s.hydrated)
  const { data: session } = useSession()
  const portals = portalLinks(useAccountPortals())
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

  return (
    <nav className="fixed top-0 w-full z-50 glass-elevated border-b border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20 md:h-44">

          {/* Logo */}
          <Link href="/" className="flex items-center shrink-0">
            <Image
              src="/logo-edited.png"
              alt="The Vitality Project"
              width={900}
              height={900}
              className="h-16 md:h-40 w-auto object-contain"
              style={{ filter: 'invert(1) hue-rotate(180deg) brightness(1.15)' }}
              priority
            />
          </Link>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-6">
            {/* Shop dropdown */}
            <div className="relative group">
              <button type="button" aria-haspopup="true" className="flex items-center gap-1 text-sm text-white/60 hover:text-white transition-colors py-2">
                Shop <ChevronDown className="w-3.5 h-3.5 mt-0.5" />
              </button>
              <div className="absolute left-0 top-full pt-2 invisible group-hover:visible group-focus-within:visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-all duration-150">
                <div className="glass rounded-xl py-1.5 w-52 shadow-xl">
                  {shopCategories.map((cat) => (
                    <Link
                      key={cat.href}
                      href={cat.href}
                      className={`block px-4 py-2 text-sm transition-colors hover:bg-white/5 ${
                        cat.label === 'All Products'
                          ? 'text-white font-medium border-b border-white/10 mb-1'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {cat.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            {/* Learn dropdown */}
            <div className="relative group">
              <button type="button" aria-haspopup="true" className="flex items-center gap-1 text-sm text-white/60 hover:text-white transition-colors py-2">
                Learn <ChevronDown className="w-3.5 h-3.5 mt-0.5" />
              </button>
              <div className="absolute left-0 top-full pt-2 invisible group-hover:visible group-focus-within:visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-all duration-150">
                <div className="glass rounded-xl py-1.5 w-56 shadow-xl">
                  {learnLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className="block px-4 py-2 text-sm text-white/60 hover:text-white transition-colors hover:bg-white/5"
                    >
                      {link.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            <Link
              href="/membership"
              className="text-sm text-brand-300 hover:text-brand-200 transition-colors font-medium flex items-center gap-1.5"
            >
              Membership
            </Link>

            <Link
              href="/blog"
              className="text-sm text-white/60 hover:text-white transition-colors"
            >
              Blog
            </Link>

            <Link
              href="/about"
              className="text-sm text-white/60 hover:text-white transition-colors"
            >
              About
            </Link>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-3">
            {/* Search */}
            <button
              onClick={() => setSearchOpen((v) => !v)}
              className="p-2 text-white/60 hover:text-white transition-colors"
              aria-label="Search"
            >
              <Search className="w-5 h-5" />
            </button>

            {/* Cart */}
            <Link
              href="/cart"
              aria-label={hydrated && itemCount > 0 ? `Cart, ${itemCount} item${itemCount === 1 ? '' : 's'}` : 'Cart'}
              className="relative p-2 text-white/60 hover:text-white transition-colors"
            >
              <ShoppingCart className="w-5 h-5" />
              {hydrated && itemCount > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 bg-brand-500 rounded-full text-xs flex items-center justify-center text-white font-bold">
                  {itemCount > 9 ? '9+' : itemCount}
                </span>
              )}
            </Link>

            {/* Account */}
            {session ? (
              <div className="relative group">
                <button type="button" aria-label="Account menu" aria-haspopup="true" className="flex items-center gap-2 p-2 text-white/60 hover:text-white transition-colors">
                  <User className="w-5 h-5" />
                </button>
                <div className="absolute right-0 top-full mt-2 w-48 glass rounded-xl p-2 invisible group-hover:visible group-focus-within:visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-all">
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
              className="md:hidden p-2 text-white/60 hover:text-white"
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
        <div className="border-t border-white/10 bg-dark-900/70 backdrop-blur px-4 py-3">
          <div className="max-w-2xl mx-auto">
            <SearchBar autoFocus variant="full" onClose={() => setSearchOpen(false)} />
          </div>
        </div>
      )}

      {/* Mobile nav */}
      {mobileOpen && (
        <div className="md:hidden border-t border-white/10 px-4 py-4 space-y-1">
          <p className="text-xs font-medium text-white/30 uppercase tracking-wider px-3 pb-1">Shop</p>
          {shopCategories.map((cat) => (
            <Link
              key={cat.href}
              href={cat.href}
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
            >
              {cat.label}
            </Link>
          ))}
          <div className="border-t border-white/10 pt-2 mt-2" />
          <p className="text-xs font-medium text-white/30 uppercase tracking-wider px-3 pb-1">Learn</p>
          {learnLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
            >
              {link.label}
            </Link>
          ))}
          <div className="border-t border-white/10 pt-2 mt-2" />
          <Link
            href="/membership"
            onClick={() => setMobileOpen(false)}
            className="px-3 py-2 text-brand-300 font-medium hover:text-brand-200 transition-colors rounded-lg hover:bg-white/5 flex items-center gap-2"
          >
            Membership
          </Link>
          <Link
            href="/blog"
            onClick={() => setMobileOpen(false)}
            className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
          >
            Blog
          </Link>
          <Link
            href="/about"
            onClick={() => setMobileOpen(false)}
            className="block px-3 py-2 text-white/70 hover:text-white transition-colors rounded-lg hover:bg-white/5"
          >
            About
          </Link>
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
