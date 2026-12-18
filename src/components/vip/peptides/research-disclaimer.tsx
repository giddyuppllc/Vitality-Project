import { ShieldAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The clubhouse's research-use notice. Full on the library pages and next to
 * any product; compact in footers.
 */
export const DISCLAIMER_FULL =
  'The Clubhouse is an education and research tool. Products sold at vitalityproject.global are for research use only and are not intended for human consumption. They are directly related to health research: we provide access for independent research and for health education that supports better-informed health decisions and longevity research. Nothing here is medical advice, instructions for use or a recommendation to use any product.'

export const DISCLAIMER_SHORT =
  'For education and research only. Research-use-only products are not intended for human consumption. Not medical advice.'

export function ResearchDisclaimer({ compact = false, className }: { compact?: boolean; className?: string }) {
  if (compact) {
    return <p className={cn('text-xs leading-relaxed text-white/55', className)} data-testid="ruo-disclaimer">{DISCLAIMER_SHORT}</p>
  }
  return (
    <aside
      className={cn('flex gap-3 rounded-2xl border border-amber-300/25 bg-amber-300/[0.06] p-4 text-sm leading-relaxed text-amber-50/85', className)}
      data-testid="ruo-disclaimer"
      aria-label="Research use notice"
    >
      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
      <p>{DISCLAIMER_FULL}</p>
    </aside>
  )
}
