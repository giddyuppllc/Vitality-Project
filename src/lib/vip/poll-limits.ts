/** Poll limits (shared by the server and the composer; no database imports here). */
export const MIN_POLL_OPTIONS = 2
export const MAX_POLL_OPTIONS = 6
export const MAX_POLL_OPTION_CHARS = 80
/** Closing choices offered in the composer, in days (null = stays open). */
export const POLL_DURATIONS = [1, 3, 7, 14] as const
