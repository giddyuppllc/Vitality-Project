import Link from 'next/link'
import { getContent } from '@/lib/site-content'
import { str } from '@/lib/site-content-defs'

/**
 * Store-wide announcement bar (admin: Page copy → Every page → Announcement
 * bar). Hidden while its text is empty, which is how it ships.
 */
export async function AnnouncementBar() {
  const c = await getContent('site.announcement').catch(() => null)
  const text = c ? str(c, 'text') : ''
  if (!c || !text) return null
  const href = str(c, 'linkHref')
  const label = str(c, 'linkLabel')
  const external = href.startsWith('https://')
  return (
    <div className="bg-brand-500/15 border-b border-brand-400/25" data-testid="announcement-bar">
      <p className="max-w-7xl mx-auto px-4 py-1.5 text-center text-xs sm:text-sm text-white/85">
        <span>{text}</span>
        {href && label && (
          <>
            {' '}
            {external ? (
              <a href={href} className="font-semibold text-brand-200 underline-offset-2 hover:underline">{label}</a>
            ) : (
              <Link href={href} className="font-semibold text-brand-200 underline-offset-2 hover:underline">{label}</Link>
            )}
          </>
        )}
      </p>
    </div>
  )
}
