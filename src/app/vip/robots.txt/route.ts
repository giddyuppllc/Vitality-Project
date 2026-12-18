// robots.txt for vitalityproject.vip (src/proxy.ts rewrites /robots.txt here on
// the clubhouse host). The clubhouse is private: nothing may be crawled except
// the public research-hygiene guides (and the static assets they render with).
import { vipUrl } from '@/lib/vip/links'

export const dynamic = 'force-static'

export function GET() {
  const body = ['User-agent: *', 'Allow: /research-hygiene', 'Allow: /_next/static/', 'Allow: /vip/opengraph-image', 'Disallow: /', '', `Sitemap: ${vipUrl('/sitemap.xml')}`, ''].join('\n')
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' },
  })
}
