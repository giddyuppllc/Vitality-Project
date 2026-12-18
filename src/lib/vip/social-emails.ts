import { esc, vipEmailParts, type Rendered } from './emails'
import { vipBaseUrl } from './email-prefs'

/**
 * Community safety emails (docs/VIP_SOCIAL.md). These are account notices,
 * not optional mail: a member always hears when the team removes their
 * content, warns them, pauses or ends their community access, or decides an
 * appeal. They are sent at once (never batched) and carry no "turn off" link
 * for their own kind, only the general preferences link in the footer.
 */

const { layout, h1, p, small, button, panel, textFooter, firstName } = vipEmailParts

export type NoticeKind = 'WARN' | 'REMOVE_POST' | 'REMOVE_COMMENT' | 'SUSPEND' | 'BAN' | 'LIFT' | 'UNBAN' | 'APPEAL_UPHELD' | 'APPEAL_REVERSED'

const SUBJECT: Record<NoticeKind, string> = {
  WARN: 'A note from the Clubhouse team',
  REMOVE_POST: 'Your Clubhouse post was removed',
  REMOVE_COMMENT: 'Your Clubhouse comment was removed',
  SUSPEND: 'Your Clubhouse community access is paused',
  BAN: 'Your Clubhouse community access has ended',
  LIFT: 'Your Clubhouse community access is back',
  UNBAN: 'Your Clubhouse community access is back',
  APPEAL_UPHELD: 'Your appeal was reviewed',
  APPEAL_REVERSED: 'Your appeal was accepted',
}

const LEAD: Record<NoticeKind, string> = {
  WARN: 'The team reviewed recent activity on your account and wanted to flag it with you before anything else happens.',
  REMOVE_POST: 'The team removed one of your posts because it falls outside the Clubhouse Guidelines.',
  REMOVE_COMMENT: 'The team removed one of your comments because it falls outside the Clubhouse Guidelines.',
  SUSPEND: 'Posting, comments, messages and the member feed are paused on your account. Your classroom, events and rewards stay fully open.',
  BAN: 'Your access to the community side of the Clubhouse has ended. Your classroom, events and rewards stay open while your membership is active.',
  LIFT: 'Your community access is restored. Welcome back to the feed.',
  UNBAN: 'Your community access is restored. Welcome back to the feed.',
  APPEAL_UPHELD: 'The team looked at your appeal again and the original decision stands.',
  APPEAL_REVERSED: 'The team looked at your appeal again and reversed the decision. Thank you for taking the time to explain.',
}

export function moderationNoticeEmail(a: {
  userId: string
  name: string | null
  kind: NoticeKind
  reason?: string | null
  until?: Date | null
  excerpt?: string | null
  appealable: boolean
}): Rendered {
  const name = firstName(a.name)
  const base = vipBaseUrl()
  const until = a.until
    ? a.until.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York' }) + ' ET'
    : null
  const excerpt = a.excerpt ? (a.excerpt.length > 280 ? `${a.excerpt.slice(0, 277)}…` : a.excerpt) : null
  const html = layout(
    `${h1(esc(SUBJECT[a.kind]))}
     ${p(`Hi ${esc(name)},`)}
     ${p(esc(LEAD[a.kind]))}
     ${a.reason ? panel(`<div style="font-size:12px;letter-spacing:0.12em;font-weight:700;color:#9aa7bd;">FROM THE TEAM</div><div style="margin-top:6px;font-size:14px;line-height:1.6;color:#e6ebf5;">${esc(a.reason)}</div>`) : ''}
     ${excerpt ? panel(`<div style="font-size:12px;letter-spacing:0.12em;font-weight:700;color:#9aa7bd;">WHAT WAS REMOVED</div><div style="margin-top:6px;font-size:14px;line-height:1.6;color:#e6ebf5;white-space:pre-line;">${esc(excerpt)}</div>`) : ''}
     ${until ? p(`Your community access returns on <strong>${esc(until)}</strong>.`) : ''}
     ${button('See the notice', `${base}/notices`)}
     ${a.appealable ? small('If you think the team got this wrong, you can appeal once from the notice. The team reviews every appeal and replies by email.') : ''}
     ${small(`The Clubhouse Guidelines: ${base}/guidelines`)}
     ${p('The Vitality Team')}`,
    { preheader: SUBJECT[a.kind], userId: a.userId, kind: null },
  )
  const text = [
    SUBJECT[a.kind],
    '',
    `Hi ${name},`,
    '',
    LEAD[a.kind],
    ...(a.reason ? ['', `From the team: ${a.reason}`] : []),
    ...(excerpt ? ['', `What was removed: ${excerpt}`] : []),
    ...(until ? ['', `Your community access returns on ${until}.`] : []),
    '',
    `See the notice: ${base}/notices`,
    ...(a.appealable ? ['If you think the team got this wrong, you can appeal once from the notice.'] : []),
    `The Clubhouse Guidelines: ${base}/guidelines`,
    '',
    'The Vitality Team',
    textFooter(a.userId, null),
  ].join('\n')
  return { subject: SUBJECT[a.kind], html, text }
}
