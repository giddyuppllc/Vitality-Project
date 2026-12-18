import { describe, it, expect } from 'vitest'
import { publicProductProps } from '@/lib/public-product'

describe('publicProductProps', () => {
  it('drops cost and barcode so they never reach the page HTML', () => {
    const row = { id: 'p1', name: 'X', price: 9500, cost: 2200, barcode: '123', variants: [{ id: 'v', price: 9500 }] }
    const out = publicProductProps(row) as Record<string, unknown>
    expect(out).not.toHaveProperty('cost')
    expect(out).not.toHaveProperty('barcode')
    expect(JSON.stringify(out)).not.toContain('2200')
    expect(out).toMatchObject({ id: 'p1', name: 'X', price: 9500 })
  })
})
