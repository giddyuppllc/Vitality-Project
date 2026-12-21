/** Reaction kinds (shared by the server and the client; no database imports here). */
export const REACTION_KINDS = ['LIKE', 'CELEBRATE', 'STRONG', 'INSIGHTFUL', 'SUPPORT'] as const
export type ReactionKind = (typeof REACTION_KINDS)[number]

export const REACTION_LABELS: Record<ReactionKind, string> = {
  LIKE: 'Like',
  CELEBRATE: 'Celebrate',
  STRONG: 'Strong',
  INSIGHTFUL: 'Insightful',
  SUPPORT: 'Support',
}

export function isReactionKind(k: unknown): k is ReactionKind {
  return typeof k === 'string' && (REACTION_KINDS as readonly string[]).includes(k)
}

export type ReactionCounts = Partial<Record<ReactionKind, number>>

