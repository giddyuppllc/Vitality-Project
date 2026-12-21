import type { BankDetails } from '@/lib/site-settings'

/**
 * ACH / wire details as an extra way to pay a WHOLESALE invoice. Never used
 * on retail checkout. Each block shows only when the owner filled in its
 * routing and account numbers in admin → Settings; nothing renders otherwise.
 */
export function BankTransferDetails({ bank, orderNumber }: { bank: BankDetails | null | undefined; orderNumber?: string }) {
  if (!bank || (!bank.ach && !bank.wire)) return null
  const kinds = bank.ach && bank.wire ? 'ACH or wire' : bank.ach ? 'ACH' : 'wire'
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 space-y-4" data-testid="bank-transfer-details">
      <p className="text-sm text-white/70">
        Prefer a bank transfer? You can also pay your invoice by {kinds}.
        {orderNumber ? (
          <>
            {' '}Put <span className="font-mono text-white">#{orderNumber}</span> in the reference.
          </>
        ) : null}
      </p>
      {bank.ach && (
        <Block
          title="ACH transfer"
          rows={[
            ['Bank', bank.ach.bankName],
            ['Account name', bank.ach.accountName],
            ['Routing', bank.ach.routing],
            ['Account', bank.ach.account],
          ]}
        />
      )}
      {bank.wire && (
        <Block
          title="Wire transfer"
          rows={[
            ['Beneficiary', bank.wire.beneficiary],
            ['Bank', bank.wire.bankName],
            ['Routing / ABA', bank.wire.routing],
            ['Account', bank.wire.account],
            ['SWIFT / BIC', bank.wire.swift],
          ]}
        />
      )}
    </div>
  )
}

function Block({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wider text-white/50 mb-1.5">{title}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-white/50">{label}</dt>
              <dd className="font-mono break-all">{value}</dd>
            </div>
          ))}
      </dl>
    </div>
  )
}
