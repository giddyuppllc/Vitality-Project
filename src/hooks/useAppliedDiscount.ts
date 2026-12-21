'use client'

import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

/**
 * The discount code a shopper applied on the cart, carried to checkout.
 *
 * Only the CODE is kept (sessionStorage, this tab) — never an amount. The
 * checkout re-checks it with /api/cart/discount on load and the order route
 * validates it again when the order is placed.
 */
interface AppliedDiscountState {
  code: string | null
  setCode: (code: string | null) => void
}

export const useAppliedDiscount = create<AppliedDiscountState>()(
  persist(
    (set) => ({
      code: null,
      setCode: (code) => set({ code: code?.trim().toUpperCase() || null }),
    }),
    {
      name: 'vp_discount_code',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ code: s.code }),
    },
  ),
)
