import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getPortalFlags } from '@/lib/account-portals'

export const dynamic = 'force-dynamic'

/**
 * GET /api/account/portals — { business, member, wholesale } for the signed-in
 * shopper (all false when signed out). Read by the header's account menu,
 * which is on pages shared by every shopper. Private, never cached.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  return NextResponse.json(await getPortalFlags(session?.user?.id), {
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  })
}
