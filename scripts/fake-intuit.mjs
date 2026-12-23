// A stand-in for Intuit — OAuth (token + revoke), the accounting calls the
// store makes (company info, customer, item, account, sales/refund receipts)
// and QuickBooks Payments (card tokens, cards on file, charges, refunds) — to
// test membership card billing end to end before real keys exist.
//
// NEVER used in production: the app only talks to it when QBO_TOKEN_URL,
// QBO_REVOKE_URL, QBO_API_BASE and QBO_PAYMENTS_BASE point here.
//
//   node scripts/fake-intuit.mjs 4556
//   QBO_TOKEN_URL=http://127.0.0.1:4556/oauth2/v1/tokens/bearer
//   QBO_REVOKE_URL=http://127.0.0.1:4556/v2/oauth2/tokens/revoke
//   QBO_API_BASE=http://127.0.0.1:4556
//   QBO_PAYMENTS_BASE=http://127.0.0.1:4556
//
// Card 4000 0000 0000 0002 tokenizes but every charge on it is DECLINED.
// Test controls:
//   GET  /__state                 everything the fake holds
//   POST /__decline/<cardId>      that saved card declines from now on
//   POST /__lose-next-charge      the next charge is CAPTURED but answered 503
//   POST /__expire-access         every current access token answers 401
//   POST /__reset                 forget everything
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export function startFakeIntuit(port = 0) {
  let seq = 1000
  const next = (p) => `${p}${++seq}`
  const fresh = () => ({
    tokens: 0,
    validAccess: new Set(),
    refreshTokens: new Set(),
    revoked: [],
    cardTokens: {},
    cards: {},
    charges: [],
    refunds: [],
    byRequestId: {},
    loseNextCharge: false,
    customers: [],
    items: [],
    accounts: [
      { Id: '79', Name: 'Sales of Product Income', AccountType: 'Income', AccountSubType: 'SalesOfProductIncome' },
      { Id: '4', Name: 'Undeposited Funds', AccountType: 'Other Current Asset', AccountSubType: 'UndepositedFunds' },
    ],
    salesReceipts: [],
    refundReceipts: [],
    calls: [],
  })
  let state = fresh()

  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, intuit_tid',
    'access-control-allow-methods': 'POST, OPTIONS',
  }
  const send = (res, status, body, extra = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...extra })
    res.end(JSON.stringify(body))
  }
  const read = (req) =>
    new Promise((r) => {
      let b = ''
      req.on('data', (c) => (b += c))
      req.on('end', () => r(b))
    })
  const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  const authed = (req) => state.validAccess.has(bearer(req))
  const issue = () => {
    state.tokens += 1
    const access = `acc-${state.tokens}`
    const refresh = `ref-${state.tokens}`
    state.validAccess.add(access)
    state.refreshTokens.add(refresh)
    return { access_token: access, refresh_token: refresh, token_type: 'bearer', expires_in: 3600, x_refresh_token_expires_in: 8726400 }
  }
  const fault = (res, status, msg) => send(res, status, { Fault: { Error: [{ Message: msg, code: '6000' }], type: 'ValidationFault' } })

  // Just enough of QuickBooks' query language for what the store asks.
  function runQuery(q) {
    const eq = (field) => {
      const m = new RegExp(`${field}\\s*=\\s*'((?:[^'\\\\]|\\\\.)*)'`, 'i').exec(q)
      return m ? m[1].replace(/\\(.)/g, '$1') : null
    }
    if (/from\s+Customer/i.test(q)) {
      const d = eq('DisplayName')
      return { Customer: state.customers.filter((c) => c.DisplayName === d) }
    }
    if (/from\s+Item/i.test(q)) {
      const n = eq('Name')
      return { Item: state.items.filter((i) => i.Name === n) }
    }
    if (/from\s+Account/i.test(q)) {
      const t = eq('AccountType')
      const st = eq('AccountSubType')
      return { Account: state.accounts.filter((a) => (!t || a.AccountType === t) && (!st || a.AccountSubType === st)) }
    }
    if (/from\s+SalesReceipt/i.test(q)) {
      const d = eq('DocNumber')
      return { SalesReceipt: state.salesReceipts.filter((r) => r.DocNumber === d) }
    }
    if (/from\s+RefundReceipt/i.test(q)) {
      const d = eq('DocNumber')
      return { RefundReceipt: state.refundReceipts.filter((r) => r.DocNumber === d) }
    }
    return {}
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const p = url.pathname
    if (req.method === 'OPTIONS') return send(res, 204, {}, cors)
    const raw = req.method === 'POST' || req.method === 'DELETE' ? await read(req) : ''
    let body = {}
    if (raw && /json/i.test(req.headers['content-type'] || '')) {
      try {
        body = JSON.parse(raw)
      } catch {
        return send(res, 400, { errors: [{ message: 'body is not JSON' }] }, cors)
      }
    }
    state.calls.push(`${req.method} ${p}`)

    // ── test controls ──
    if (p === '/__state') return send(res, 200, { ...state, validAccess: [...state.validAccess], refreshTokens: [...state.refreshTokens] })
    if (p === '/__reset') {
      state = fresh()
      return send(res, 200, { ok: true })
    }
    if (p === '/__lose-next-charge') {
      state.loseNextCharge = true
      return send(res, 200, { ok: true })
    }
    if (p === '/__expire-access') {
      state.validAccess.clear()
      return send(res, 200, { ok: true })
    }
    const dec = /^\/__decline\/([\w-]+)$/.exec(p)
    if (dec) {
      if (!state.cards[dec[1]]) return send(res, 404, { error: 'no card' })
      state.cards[dec[1]].decline = true
      return send(res, 200, { declining: dec[1] })
    }

    // ── OAuth ──
    if (p === '/oauth2/v1/tokens/bearer') {
      if (!/^Basic /.test(req.headers.authorization || '')) return send(res, 401, { error: 'invalid_client' })
      const form = new URLSearchParams(raw)
      if (form.get('grant_type') === 'authorization_code') {
        if (form.get('code') !== 'good-code') return send(res, 400, { error: 'invalid_grant', error_description: 'bad code' })
        return send(res, 200, issue())
      }
      if (form.get('grant_type') === 'refresh_token') {
        const rt = form.get('refresh_token')
        if (!state.refreshTokens.has(rt)) return send(res, 400, { error: 'invalid_grant', error_description: 'refresh token is not valid' })
        state.refreshTokens.delete(rt) // rotated: the old one dies
        return send(res, 200, issue())
      }
      return send(res, 400, { error: 'unsupported_grant_type' })
    }
    if (p === '/v2/oauth2/tokens/revoke') {
      state.revoked.push(body.token)
      state.refreshTokens.delete(body.token)
      return send(res, 200, {})
    }

    // ── Accounting ──
    const acct = /^\/v3\/company\/(\d+)\/(.+)$/.exec(p)
    if (acct) {
      if (!authed(req)) return send(res, 401, { Fault: { Error: [{ Message: 'AuthenticationFailed' }] } })
      const rest = acct[2]
      if (rest.startsWith('companyinfo/')) return send(res, 200, { CompanyInfo: { CompanyName: 'Fake Vitality Co' } })
      if (rest === 'query') return send(res, 200, { QueryResponse: runQuery(url.searchParams.get('query') || '') })
      if (rest === 'customer' && req.method === 'POST') {
        if (!body.DisplayName) return fault(res, 400, 'DisplayName required')
        if (state.customers.some((c) => c.DisplayName === body.DisplayName)) return fault(res, 400, 'Duplicate Name Exists Error')
        const c = { Id: String(state.customers.length + 58), ...body }
        state.customers.push(c)
        return send(res, 200, { Customer: c })
      }
      if (rest === 'item' && req.method === 'POST') {
        if (!body.IncomeAccountRef?.value) return fault(res, 400, 'IncomeAccountRef required')
        const i = { Id: String(state.items.length + 20), ...body }
        state.items.push(i)
        return send(res, 200, { Item: i })
      }
      if (rest === 'salesreceipt' && req.method === 'POST') {
        if (!body.CustomerRef?.value || !body.Line?.[0]?.SalesItemLineDetail?.ItemRef?.value) return fault(res, 400, 'CustomerRef and ItemRef required')
        const r = { Id: String(state.salesReceipts.length + 300), ...body }
        state.salesReceipts.push(r)
        return send(res, 200, { SalesReceipt: r })
      }
      if (rest === 'refundreceipt' && req.method === 'POST') {
        if (!body.DepositToAccountRef?.value) return fault(res, 400, 'DepositToAccountRef required')
        const r = { Id: String(state.refundReceipts.length + 500), ...body }
        state.refundReceipts.push(r)
        return send(res, 200, { RefundReceipt: r })
      }
      return send(res, 404, { Fault: { Error: [{ Message: `fake has no ${req.method} ${rest}` }] } })
    }

    // ── Payments: card token — from the BROWSER, no auth, CORS open (as Intuit's is) ──
    if (p === '/quickbooks/v4/payments/tokens' && req.method === 'POST') {
      const c = body.card || {}
      const number = String(c.number || '').replace(/\D/g, '')
      if (number.length < 13 || !c.expMonth || !c.expYear || !c.cvc) {
        return send(res, 400, { errors: [{ code: 'PMT-4000', message: 'card is invalid', moreInfo: 'number, expMonth, expYear and cvc are required' }] }, cors)
      }
      const value = next('tok-')
      state.cardTokens[value] = {
        last4: number.slice(-4),
        brand: number.startsWith('4') ? 'Visa' : number.startsWith('3') ? 'AMEX' : 'MC',
        decline: number === '4000000000000002',
        expMonth: c.expMonth,
        expYear: c.expYear,
      }
      return send(res, 200, { value }, cors)
    }

    if (!p.startsWith('/quickbooks/v4/')) return send(res, 404, { error: 'not found' })
    if (!authed(req)) return send(res, 401, { errors: [{ code: 'AuthenticationFailed', message: 'AuthenticationFailed' }] })
    const rid = req.headers['request-id']

    const fromToken = /^\/quickbooks\/v4\/customers\/([\w-]+)\/cards\/createFromToken$/.exec(p)
    if (fromToken) {
      if (rid && state.byRequestId[rid]) return send(res, 200, state.byRequestId[rid])
      const t = state.cardTokens[body.value]
      if (!t) return send(res, 400, { errors: [{ code: 'PMT-4000', message: 'token is invalid or used' }] })
      delete state.cardTokens[body.value] // single use, like Intuit's
      const id = next('card-')
      state.cards[id] = { id, customer: fromToken[1], ...t }
      const out = { id, number: `xxxxxxxxxxxx${t.last4}`, cardType: t.brand, expMonth: t.expMonth, expYear: t.expYear }
      if (rid) state.byRequestId[rid] = out
      return send(res, 201, out)
    }
    const delCard = /^\/quickbooks\/v4\/customers\/([\w-]+)\/cards\/([\w-]+)$/.exec(p)
    if (delCard && req.method === 'DELETE') {
      if (state.cards[delCard[2]]) state.cards[delCard[2]].deleted = true
      res.writeHead(204)
      return res.end()
    }

    if (p === '/quickbooks/v4/payments/charges' && req.method === 'POST') {
      if (!rid) return send(res, 400, { errors: [{ code: 'PMT-4002', message: 'Request-Id header is required' }] })
      if (state.byRequestId[rid]) return send(res, 200, state.byRequestId[rid]) // idempotent replay
      const card = state.cards[body.cardOnFile]
      if (!card || card.deleted) return send(res, 400, { errors: [{ code: 'PMT-4000', message: 'cardOnFile is invalid' }] })
      const charge = {
        id: next('ch-'),
        status: card.decline ? 'DECLINED' : 'CAPTURED',
        amount: body.amount,
        currency: body.currency,
        cardOnFile: card.id,
        requestId: rid,
        created: new Date().toISOString(),
      }
      state.charges.push(charge)
      state.byRequestId[rid] = charge
      if (state.loseNextCharge) {
        state.loseNextCharge = false
        return send(res, 503, { errors: [{ message: 'Service Unavailable' }] })
      }
      return send(res, 201, charge)
    }
    const refund = /^\/quickbooks\/v4\/payments\/charges\/([\w-]+)\/refunds$/.exec(p)
    if (refund && req.method === 'POST') {
      if (!rid) return send(res, 400, { errors: [{ code: 'PMT-4002', message: 'Request-Id header is required' }] })
      if (state.byRequestId[rid]) return send(res, 200, state.byRequestId[rid])
      const ch = state.charges.find((c) => c.id === refund[1] && c.status === 'CAPTURED')
      if (!ch) return send(res, 400, { errors: [{ message: 'charge is not refundable' }] })
      const already = state.refunds.filter((r) => r.chargeId === ch.id).reduce((s, r) => s + Number(r.amount), 0)
      if (Number(body.amount) + already > Number(ch.amount) + 1e-9) return send(res, 400, { errors: [{ message: 'refund exceeds charge' }] })
      const r = { id: next('rf-'), status: 'ISSUED', amount: body.amount, chargeId: ch.id }
      state.refunds.push(r)
      state.byRequestId[rid] = r
      return send(res, 201, r)
    }
    return send(res, 404, { errors: [{ message: `fake has no ${req.method} ${p}` }] })
  })

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const actual = server.address().port
      resolve({
        port: actual,
        url: `http://127.0.0.1:${actual}`,
        state: () => state,
        stop: () => new Promise((r) => server.close(() => r())),
      })
    })
  })
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const f = await startFakeIntuit(Number(process.argv[2] || 4556))
  console.log(`fake Intuit on ${f.url}`)
}
