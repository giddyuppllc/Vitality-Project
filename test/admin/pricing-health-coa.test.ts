import { describe, expect, it } from 'vitest'
import { coaCoversSize, parseStrengths } from '@/lib/admin/pricing-health'

describe('pricing health: CoA strength vs size (no false "No CoA")', () => {
  it('parses strength lists, blends and units', () => {
    expect(parseStrengths('10 mg')).toEqual(['10mg'])
    expect(parseStrengths('2/5/10/20mg')).toEqual(['2mg', '5mg', '10mg', '20mg'])
    expect(parseStrengths('5 / 5 mg')).toEqual(['5mg', '5mg'])
    expect(parseStrengths('5mg + Ipamorelin 5mg')).toEqual(['5mg', '5mg'])
    expect(parseStrengths('1.5 g')).toEqual(['1500mg'])
    expect(parseStrengths('500mcg')).toEqual(['0.5mg'])
    expect(parseStrengths('Standard')).toEqual([])
    expect(parseStrengths('10, 20 mg')).toEqual(['10mg', '20mg'])
  })

  it('a strength list covers each listed size', () => {
    for (const size of ['2 mg', '5 mg', '10 mg', '20 mg', '10mg']) expect(coaCoversSize('2/5/10/20mg', size), size).toBe(true)
    expect(coaCoversSize('2/5/10/20mg', '30 mg')).toBe(false)
    expect(coaCoversSize('5/10/15 mg', '40 mg')).toBe(false)
  })

  it('blends match whatever the spelling', () => {
    expect(coaCoversSize('5 / 5 mg', '5 / 5 mg')).toBe(true)
    expect(coaCoversSize('5mg + 5mg', '5 / 5 mg')).toBe(true)
    expect(coaCoversSize('5mg + Ipamorelin 5mg', '5 / 5 mg')).toBe(true)
    expect(coaCoversSize('5mg + 5mg', '10 / 10 mg')).toBe(false)
  })

  it('units are compared by amount, not text', () => {
    expect(coaCoversSize('1500mg', '1.5 g')).toBe(true)
    expect(coaCoversSize('1000 mg', '1500 mg')).toBe(false)
    expect(coaCoversSize('10', '10 mg')).toBe(true) // a bare number matches on the number
    expect(coaCoversSize('10 iu', '10 mg')).toBe(false)
  })

  it('no strength on either side', () => {
    expect(coaCoversSize(null, '10 mg')).toBe(true) // a CoA for the whole product
    expect(coaCoversSize('', '10 mg')).toBe(true)
    expect(coaCoversSize('Lot 33267', 'Standard')).toBe(true)
    expect(coaCoversSize('Standard', 'Standard')).toBe(true)
  })
})
