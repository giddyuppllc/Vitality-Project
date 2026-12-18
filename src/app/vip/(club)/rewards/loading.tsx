import { PageSkeleton } from '@/components/vip/motion/page-skeleton'

/** Shimmering placeholder while the page renders (no notFound() under this segment). The rewards layout already draws the banner and tabs.. */
export default function Loading() {
  return <PageSkeleton variant="split" banner={false} />
}
