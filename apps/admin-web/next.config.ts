import type { NextConfig } from 'next';

// Backend ka address (server side). Ek hi public domain (ngrok/Cloudflare tunnel) par admin panel
// aur mobile app ka API dono chalane ke liye /api/v1/* yahin se backend ko forward hota hai.
const BACKEND_API = (process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1').replace(/\/+$/, '');

const isDev = process.env.NODE_ENV !== 'production';

/**
 * Content-Security-Policy: koi bahar ki script / iframe nahi chal sakti (XSS ka asar kam).
 * Next.js inline bootstrap scripts ke liye 'unsafe-inline' chahiye; dev mein HMR ke liye eval.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Dev server ko tunnel domains se khulne do
  allowedDevOrigins: ['*.ngrok-free.app', '*.ngrok-free.dev', '*.ngrok.app', '*.trycloudflare.com'],
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${BACKEND_API}/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'Content-Security-Policy', value: CSP },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
          ...(isDev
            ? []
            : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
        ],
      },
    ];
  },
};

export default config;
