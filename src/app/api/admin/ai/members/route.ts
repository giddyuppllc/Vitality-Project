import { NextRequest } from 'next/server'
import { findMembers } from '@/lib/ai/admin-data'
import { aiAdmin, aiJson } from '@/lib/ai/admin-api'

export const dynamic = 'force-dynamic'

/** GET ?q= — find a member by email or name (to give them an AI allowance override). */
export async function GET(req: NextRequest) {
  const gate = await aiAdmin()
  if (gate.response) return gate.response
  return aiJson({ members: await findMembers(req.nextUrl.searchParams.get('q') ?? '') })
}
