/**
 * Printable packing slips (GET /api/admin/orders/packing-slips?ids=…).
 * A standalone HTML document — no store chrome — one slip per page, black on
 * white, no prices (slips go in the box). Every value is HTML-escaped.
 */
export type SlipOrder = {
  orderNumber: string
  createdAt: Date
  email: string
  customerName: string | null
  shippingAddress: { name: string; line1: string; line2: string | null; city: string; state: string; zip: string; country: string; phone: string | null } | null
  items: Array<{ name: string; sku: string | null; quantity: number }>
  trackingNumber: string | null
}

export function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const fmtDate = (d: Date) => new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric' }).format(d)

function slip(o: SlipOrder, store: { name: string; contactEmail: string }) {
  const a = o.shippingAddress
  const units = o.items.reduce((n, i) => n + i.quantity, 0)
  const shipTo = a
    ? [a.name, a.line1, a.line2, `${a.city}, ${a.state} ${a.zip}`, a.country !== 'US' ? a.country : null, a.phone]
        .filter(Boolean)
        .map(escapeHtml)
        .join('<br>')
    : `${escapeHtml(o.customerName ?? '')}${o.customerName ? '<br>' : ''}<em>No shipping address on file</em>`
  const rows = o.items
    .map(
      (i) => `<tr><td class="box">&#9744;</td><td>${escapeHtml(i.name)}</td><td class="mono">${escapeHtml(i.sku ?? '')}</td><td class="qty">${i.quantity}</td></tr>`,
    )
    .join('')
  return `<section class="slip">
  <header>
    <div><div class="brand">${escapeHtml(store.name)}</div><div class="muted">Packing slip</div></div>
    <div class="right"><div class="ordno">#${escapeHtml(o.orderNumber)}</div><div class="muted">${escapeHtml(fmtDate(o.createdAt))}</div></div>
  </header>
  <div class="cols">
    <div><h3>Ship to</h3><p>${shipTo}</p></div>
    <div><h3>Customer</h3><p>${escapeHtml(o.customerName ?? '')}${o.customerName ? '<br>' : ''}${escapeHtml(o.email)}</p>${
      o.trackingNumber ? `<h3>Tracking</h3><p class="mono">${escapeHtml(o.trackingNumber)}</p>` : ''
    }</div>
  </div>
  <table><thead><tr><th class="box"></th><th>Item</th><th>SKU</th><th class="qty">Qty</th></tr></thead><tbody>${rows}</tbody>
  <tfoot><tr><td></td><td colspan="2">${o.items.length} line${o.items.length === 1 ? '' : 's'}</td><td class="qty">${units}</td></tr></tfoot></table>
  <footer>For research use only. Not for human consumption. Questions: ${escapeHtml(store.contactEmail)}</footer>
</section>`
}

export function packingSlipsHtml(orders: SlipOrder[], store: { name: string; contactEmail: string }, opts: { autoPrint?: boolean } = {}) {
  const body = orders.length
    ? orders.map((o) => slip(o, store)).join('\n')
    : '<p class="empty">No orders selected.</p>'
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<title>Packing slip${orders.length === 1 ? ` #${escapeHtml(orders[0].orderNumber)}` : `s (${orders.length})`}</title>
<style>
  *{box-sizing:border-box} body{margin:0;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#111;background:#f3f4f6}
  .bar{position:sticky;top:0;background:#111;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;justify-content:space-between}
  .bar button{font:inherit;background:#fff;color:#111;border:0;border-radius:6px;padding:6px 14px;cursor:pointer}
  .slip{background:#fff;max-width:780px;margin:20px auto;padding:36px 40px;border-radius:8px;break-after:page;page-break-after:always}
  .slip:last-of-type{break-after:auto;page-break-after:auto}
  header{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:12px;margin-bottom:18px}
  .brand{font-weight:800;letter-spacing:.12em;text-transform:uppercase}.ordno{font:700 20px ui-monospace,Menlo,monospace}
  .right{text-align:right}.muted{color:#555;font-size:12px}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:18px} h3{margin:0 0 4px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#555} p{margin:0 0 10px}
  table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #ddd;vertical-align:top} th{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#555}
  tfoot td{font-weight:700;border-bottom:0} .qty{text-align:right;width:56px;font-weight:700} .box{width:28px;font-size:18px;line-height:1} .mono{font-family:ui-monospace,Menlo,monospace;font-size:12px}
  footer{margin-top:28px;font-size:11px;color:#555;border-top:1px solid #ddd;padding-top:10px} .empty{text-align:center;padding:60px}
  @media print{body{background:#fff}.bar{display:none}.slip{margin:0;max-width:none;border-radius:0;padding:0 0 0 0}@page{margin:14mm}}
</style></head><body>
<div class="bar"><span>${orders.length} packing slip${orders.length === 1 ? '' : 's'}</span><button type="button" onclick="window.print()">Print</button></div>
${body}
${opts.autoPrint && orders.length ? '<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},150)})</script>' : ''}
</body></html>`
}
