'use client'

import { createContext, useContext, useState } from 'react'

/**
 * The size picked on a product page, shared by the size picker (add to cart)
 * and the photo, so the photo follows the size when that size has its own.
 */
const Ctx = createContext<{ variantId: string | null; setVariantId: (id: string | null) => void } | null>(null)

export function SelectedSizeProvider({ initial, children }: { initial: string | null; children: React.ReactNode }) {
  const [variantId, setVariantId] = useState<string | null>(initial)
  return <Ctx.Provider value={{ variantId, setVariantId }}>{children}</Ctx.Provider>
}

/** null outside a product page (the picker then keeps its own state). */
export const useSelectedSize = () => useContext(Ctx)
