/**
 * /products skeleton — the same frame as the real page (banner, title, filter,
 * card grid) so nothing jumps when the products land. Lives in the (list)
 * route group so it never wraps a product page (a loading boundary there would
 * turn a missing product's 404 into a streamed 200).
 */
export default function ProductsLoading() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12" aria-busy="true" aria-label="Loading products">
      <div className="store-skel h-[76px] sm:h-[84px] rounded-2xl mb-8" />
      <div className="mb-6 lg:mb-10 space-y-3">
        <div className="store-skel h-9 w-44" />
        <div className="store-skel h-4 w-72 max-w-full" />
      </div>
      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
        <div className="w-full lg:w-56 shrink-0">
          <div className="lg:hidden flex gap-2 overflow-hidden">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="store-skel h-11 w-32 shrink-0 rounded-full" />
            ))}
          </div>
          <div className="hidden lg:block store-skel h-80 rounded-2xl" />
        </div>
        <div className="flex-1">
          <div className="flex items-center justify-between mb-6">
            <div className="store-skel h-4 w-24" />
            <div className="store-skel h-9 w-36" />
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-6">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="glass rounded-2xl overflow-hidden">
                <div className="store-skel aspect-square rounded-none" />
                <div className="p-3 sm:p-4 space-y-2">
                  <div className="store-skel h-3 w-24" />
                  <div className="store-skel h-4 w-3/4" />
                  <div className="flex gap-1">
                    <div className="store-skel h-4 w-10 rounded-md" />
                    <div className="store-skel h-4 w-10 rounded-md" />
                  </div>
                  <div className="store-skel h-5 w-16" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
