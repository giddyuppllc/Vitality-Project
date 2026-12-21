import { beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { parseCsv } from '@/lib/csv'
import { GET as exportGET } from '@/app/api/admin/orders/export/route'
import { nextSort, orderFilterParams, orderOrderBy, parseOrderFilters } from '@/lib/admin/order-filters'
import { makeUser, req, setSession } from '../helpers'

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

describe('admin orders column sort', () => {
  let admin: { id: string; email: string }
  beforeAll(async () => {
    admin = await makeUser({ tag: 'sort-admin', role: 'ADMIN' })
  })

  it('parses sort + direction safely, defaults to newest first', () => {
    expect(parseOrderFilters({})).toMatchObject({ sort: 'date', dir: 'desc' })
    expect(parseOrderFilters({ sort: 'total', dir: 'asc' })).toMatchObject({ sort: 'total', dir: 'asc' })
    expect(parseOrderFilters({ sort: 'cost; drop', dir: 'sideways' })).toMatchObject({ sort: 'date', dir: 'desc' })
    expect(orderOrderBy({ sort: 'customer', dir: 'asc' })[0]).toEqual({ email: 'asc' })
    expect(orderOrderBy({ sort: 'status', dir: 'desc' })[0]).toEqual({ status: 'desc' })
  })

  it('sort rides along in links (pagination/export) only when not the default', () => {
    expect(orderFilterParams(parseOrderFilters({ status: 'PAID' }))).not.toHaveProperty('sort')
    expect(orderFilterParams(parseOrderFilters({ sort: 'total', dir: 'desc', q: 'x' }))).toMatchObject({ sort: 'total', dir: 'desc', q: 'x' })
    expect(orderFilterParams(parseOrderFilters({ sort: 'date', dir: 'asc' }))).toMatchObject({ sort: 'date', dir: 'asc' })
    expect(nextSort({ sort: 'total', dir: 'desc' }, 'total')).toEqual({ sort: 'total', dir: 'asc' })
    expect(nextSort({ sort: 'date', dir: 'desc' }, 'customer')).toEqual({ sort: 'customer', dir: 'asc' })
  })

  it('the CSV export follows the chosen sort', async () => {
    setSession({ ...admin, role: 'ADMIN' })
    const tag = uniq()
    for (const total of [300, 100, 200]) {
      await prisma.order.create({ data: { orderNumber: `ZZ-SORT-${tag}-${total}`, email: `zz-sort-${tag}-${total}@example.invalid`, subtotal: total, total } })
    }
    const rows = parseCsv(await (await exportGET(req(`http://localhost/api/admin/orders/export?q=ZZ-SORT-${tag}&sort=total&dir=asc`))).text())
    expect(rows.map((r) => r.total_cents)).toEqual(['100', '200', '300'])
    const desc = parseCsv(await (await exportGET(req(`http://localhost/api/admin/orders/export?q=ZZ-SORT-${tag}&sort=total&dir=desc`))).text())
    expect(desc.map((r) => r.total_cents)).toEqual(['300', '200', '100'])
  })
})
