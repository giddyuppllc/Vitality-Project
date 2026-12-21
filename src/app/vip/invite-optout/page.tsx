import { verifyOptOut } from '@/lib/vip/invites'
import { PublicPage } from '@/components/vip/public-page'
import { InviteOptOut } from '@/components/vip/invite-optout'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Invites', robots: { index: false, follow: false } }

/**
 * Landing page for "Don't send me invites" in member invite emails. Showing
 * it changes nothing; the person confirms with a button
 * (POST /api/vip/invites/optout).
 */
export default async function InviteOptOutPage({ searchParams }: { searchParams: Promise<{ h?: string; t?: string }> }) {
  const { h = '', t = '' } = await searchParams
  const valid = !!h && verifyOptOut(h, t)
  return (
    <PublicPage narrow>
      <div className="vip-surface-strong mt-6 p-6">
        <h1 className="text-xl font-bold">Member invites</h1>
        {valid ? (
          <InviteOptOut h={h} t={t} />
        ) : (
          <p className="mt-2 text-sm text-white/65">This link is not valid. Open it again from the invite email.</p>
        )}
      </div>
    </PublicPage>
  )
}
