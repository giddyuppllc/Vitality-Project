'use client'

import { useEffect, useState } from 'react'
import { VIP_COPY } from '@/lib/vip/copy'

type Prefs = {
  emailDigest: boolean
  emailEvents: boolean
  emailRewards: boolean
  emailLearning?: boolean
  emailFitness?: boolean
  emailWeekly?: boolean
  emailTips?: boolean
  emailStaff?: boolean
}
type Key = keyof Prefs

/**
 * Clubhouse email toggles (Settings and Profile); each change saves
 * immediately. Groups added later than the page's own query are read from
 * the API on mount, so every page shows the member's real choice.
 */
export function EmailPrefsForm({ initial, isAdmin = false }: { initial: Prefs; isAdmin?: boolean }) {
  const [prefs, setPrefs] = useState<Prefs>(initial)
  const [msg, setMsg] = useState<string | null>(null)
  const P = VIP_COPY.profile

  useEffect(() => {
    let live = true
    fetch('/api/vip/email-prefs')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (live && d?.prefs) setPrefs((p) => ({ ...p, ...d.prefs }))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  async function toggle(key: Key) {
    const on = prefs[key] !== false
    const next = { ...prefs, [key]: !on }
    setPrefs(next)
    setMsg(null)
    const res = await fetch('/api/vip/email-prefs', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [key]: !on }),
    }).catch(() => null)
    if (res?.ok) setMsg('Saved.')
    else {
      setPrefs(prefs)
      setMsg('Could not save — try again.')
    }
  }
  const rows: Array<[Key, string, string]> = [
    ['emailDigest', P.emailDigest[0], P.emailDigest[1]],
    ['emailEvents', P.emailEvents[0], `${P.emailEvents[1]} ${P.emailEventsMore}`],
    ['emailRewards', P.emailRewards[0], `${P.emailRewards[1]} ${P.emailRewardsMore}`],
    ['emailLearning', P.emailLearning[0], P.emailLearning[1]],
    ['emailFitness', P.emailFitness[0], P.emailFitness[1]],
    ['emailWeekly', P.emailWeekly[0], P.emailWeekly[1]],
    ['emailTips', P.emailTips[0], P.emailTips[1]],
    ...(isAdmin ? ([['emailStaff', P.emailStaff[0], P.emailStaff[1]]] as Array<[Key, string, string]>) : []),
  ]
  return (
    <section id="email" className="vip-surface mt-5 p-5" aria-labelledby="email-h">
      <h2 id="email-h" className="font-semibold">{P.emailTitle}</h2>
      <p className="mt-1 text-sm text-white/55">{P.emailIntro}</p>
      <ul className="mt-4 divide-y divide-white/[0.06]">
        {rows.map(([key, title, desc]) => {
          const on = prefs[key] !== false
          return (
            <li key={key} className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-white/50">{desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={title}
                onClick={() => toggle(key)}
                className={`vip-focus relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-brand-500' : 'bg-white/15'}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-white/50">{P.emailAlways}</p>
      {msg && <p role="status" className="mt-2 text-xs text-white/55">{msg}</p>}
    </section>
  )
}
