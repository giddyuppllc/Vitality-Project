import { scanContent } from '@/lib/community-compliance'

/**
 * Research-use-only check for admin-written knowledge content (synopses,
 * research topics, video descriptions). Uses the same term list as member
 * posts (lib/community-compliance.ts) but never silently refuses: published
 * research summaries legitimately describe what studies looked at, so a hit
 * asks the admin to confirm before the item goes live (complianceAck).
 */
export interface ComplianceFlag {
  matched: string
  reason: string
}

const REASON = {
  USE_ADVICE: 'reads like amounts, schedules or how-to-use details',
  MEDICAL_CLAIM: 'reads like a medical claim',
} as const

export function knowledgeComplianceFlag(...parts: Array<string | null | undefined>): ComplianceFlag | null {
  const r = scanContent(...parts)
  if (r.action === 'allow' || !r.category) return null
  if (r.category !== 'USE_ADVICE' && r.category !== 'MEDICAL_CLAIM') return null
  return { matched: r.matched ?? '', reason: REASON[r.category] }
}

export function complianceMessage(f: ComplianceFlag): string {
  return `Check the wording before publishing: “${f.matched}” ${f.reason}. Members may read what research has studied, never how to use a product or that it is a medical answer.`
}
