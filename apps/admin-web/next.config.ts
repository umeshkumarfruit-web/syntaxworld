import type { NextConfig } from 'next';

// Backend ka address (server side). Ek hi public domain (ngrok/Cloudflare tunnel) par admin panel
// aur mobile app ka API dono chalane ke liye /api/v1/* yahin se backend ko forward hota hai.
const BACKEND_API = (process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1').replace(/\/+$/, '');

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
        ],
      },
    ];
  },
};

export default config;
