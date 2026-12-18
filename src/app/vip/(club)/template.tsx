/**
 * Page transitions for the members' area. A template (unlike the layout)
 * re-mounts on every navigation, so the CSS entrance in vip.css (.vip-page:
 * a soft rise with a short stagger across the page's top-level blocks) plays
 * on each page. Server component; no JS. Reduced motion: no animation.
 */
export default function ClubTemplate({ children }: { children: React.ReactNode }) {
  return <div className="vip-page">{children}</div>
}
