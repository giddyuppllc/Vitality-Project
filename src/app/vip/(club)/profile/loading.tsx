import { PageSkeleton } from '@/components/vip/motion/page-skeleton'

/** Shimmering placeholder while the page renders (no notFound() under this segment). */
export default function Loading() {
  return <PageSkeleton variant="split" />
}
