import Link from 'next/link'
import { Fragment, type ReactNode } from 'react'
import { validLink } from '@/lib/site-content-defs'

/**
 * Renders the admin-edited article markup (lib/site-content-defs RICH_LINK_RE):
 * blank line = new paragraph, "- " lines = a bullet list, **bold**,
 * [text](/path or https://…). Everything else is plain text (React escapes it).
 */
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  let i = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    const k = `${keyBase}-${i++}`
    if (m[1] !== undefined) out.push(<strong key={k} className="text-white/85 font-semibold">{m[1]}</strong>)
    else if (validLink(m[3])) {
      out.push(
        m[3].startsWith('/') ? (
          <Link key={k} href={m[3]} className="text-brand-300 underline-offset-2 hover:underline">{m[2]}</Link>
        ) : (
          <a key={k} href={m[3]} className="text-brand-300 underline-offset-2 hover:underline" rel="noopener noreferrer">{m[2]}</a>
        ),
      )
    } else out.push(m[2])
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function RichText({ text, className = 'text-white/60 leading-relaxed', listClassName = 'text-white/60 text-sm leading-relaxed space-y-2 list-disc pl-5' }: { text: string; className?: string; listClassName?: string }) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
  return (
    <>
      {blocks.map((b, bi) => {
        const lines = b.split('\n')
        if (lines.every((l) => /^\s*-\s+/.test(l))) {
          return (
            <ul key={bi} className={`${listClassName} ${bi < blocks.length - 1 ? 'mb-4' : ''}`}>
              {lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*-\s+/, ''), `${bi}-${li}`)}</li>)}
            </ul>
          )
        }
        return (
          <p key={bi} className={`${className} ${bi < blocks.length - 1 ? 'mb-4' : ''}`}>
            {lines.map((l, li) => (
              <Fragment key={li}>{li > 0 && <br />}{inline(l, `${bi}-${li}`)}</Fragment>
            ))}
          </p>
        )
      })}
    </>
  )
}
