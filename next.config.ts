import type { NextConfig } from 'next'
import path from 'path'

const nextConfig: NextConfig = {
  output: 'standalone',
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**' },
    ],
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
  experimental: {
    // src/proxy.ts (host routing for vitalityproject.vip) runs in front of every
    // request, and Next then buffers at most 10MB of a request body — the rest
    // is cut off silently, so a 10–25MB admin product/COA upload or a 10–12MB
    // clubhouse photo arrived truncated ("No file provided"). Match nginx's
    // client_max_body_size (docker/nginx/nginx.conf).
    proxyClientMaxBodySize: '25mb',
  },
  // The service worker must never be cached by the browser or CDN, otherwise
  // browsers keep running an old worker and never pick up fixes — which is how
  // admins ended up seeing stale dashboard content after saves. Force a
  // revalidate on every fetch of the worker (and its manifest).
  async headers() {
    return [
      {
        source: '/service-worker.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
      // Build-time files in public/ (product photos, page art, logos, the
      // hero video): a day in the browser and at the edge, then refreshed in
      // the background. They used to go out with max-age=0, so every view
      // re-fetched every image across the Atlantic. Uploads and CoA files
      // are served elsewhere (nginx / API routes) and are not covered.
      {
        // File paths only (an extension): /products/<slug> is a page.
        source: '/:file((?:images|products)/.+\\.(?:png|jpe?g|webp|avif|gif|svg|mp4))',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
      {
        source: '/:file((?:logo|logo-dark|logo-light|logo-white|logo-edited|icon-192|icon-512)\\.(?:png|jpg)|hero-video\\.mp4)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
      {
        source: '/manifest.json',
        headers: [
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
    ]
  },
}

export default nextConfig
