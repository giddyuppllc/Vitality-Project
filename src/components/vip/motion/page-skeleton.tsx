/**
 * Loading state for the members' pages (used by the route loading.tsx files):
 * shimmering placeholders shaped like a banner and a card grid, so a click
 * answers at once while the server renders. Decorative; announced as busy.
 */
export function PageSkeleton({ variant = 'grid', banner = true }: { variant?: 'grid' | 'list' | 'split'; banner?: boolean }) {
  return (
    <div className="mx-auto max-w-6xl" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      {banner && <div className="vip-skel mb-6 h-[160px] rounded-[22px] sm:h-[220px]" aria-hidden="true" />}
      {variant === 'split' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" aria-hidden="true">
          <div className="space-y-3">
            <div className="vip-skel h-5 w-40" />
            <div className="vip-skel h-28" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="vip-skel h-36" />
              <div className="vip-skel h-36" />
            </div>
          </div>
          <div className="space-y-3">
            <div className="vip-skel h-5 w-32" />
            <div className="vip-skel h-20" />
            <div className="vip-skel h-20" />
            <div className="vip-skel h-44" />
          </div>
        </div>
      ) : variant === 'list' ? (
        <div className="space-y-3" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="vip-skel h-20" style={{ opacity: 1 - i * 0.14 }} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="vip-skel h-48" style={{ opacity: 1 - i * 0.1 }} />
          ))}
        </div>
      )}
    </div>
  )
}
