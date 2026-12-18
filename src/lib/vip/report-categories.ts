/**
 * Report categories, shared by the report dialog (client) and the
 * moderation module (server) — kept free of server imports.
 */
export const REPORT_CATEGORIES = ['SPAM', 'SELLING', 'USE_ADVICE', 'MEDICAL_CLAIM', 'HARASSMENT', 'PRIVACY', 'OTHER'] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  SPAM: 'Spam or self-promotion',
  SELLING: 'Buying, selling or prices',
  USE_ADVICE: 'Amounts, schedules or how-to-use details',
  MEDICAL_CLAIM: 'Health claims or medical advice',
  HARASSMENT: 'Harassment or hate',
  PRIVACY: 'Sharing private information',
  OTHER: 'Something else',
}
