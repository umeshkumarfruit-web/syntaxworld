import 'server-only';
import type { NextRequest, NextResponse } from 'next/server';

/**
 * BFF session: tokens sirf httpOnly cookies mein (browser JS unhe padh nahi sakta).
 * Browser -> /api/proxy/* (Next server) -> backend, Bearer token ke saath.
 */
export const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
export const ACCESS = 'sw_at';
export const REFRESH = 'sw_rt';

export type TokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

const secure = process.env.NODE_ENV === 'production';

export function setSession(res: NextResponse, t: TokenPair) {
  const base = {
    httpOnly: true,
    secure,
    sameSite: 'strict' as const,
    path: '/',
  };
  res.cookies.set(ACCESS, t.accessToken, {
    ...base,
    maxAge: Math.max(60, t.expiresIn - 30),
  });
  res.cookies.set(REFRESH, t.refreshToken, { ...base, maxAge: 30 * 86_400 });
}

export function clearSession(res: NextResponse) {
  res.cookies.delete(ACCESS);
  res.cookies.delete(REFRESH);
}

/** Client ka user-agent / IP backend tak (rate limit + audit) */
export function forwardHeaders(req: NextRequest): Record<string, string> {
  const h: Record<string, string> = {};
  const ua = req.headers.get('user-agent');
  if (ua) h['user-agent'] = ua;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) h['x-forwarded-for'] = fwd;
  // Shared secret ke saath asli browser IP (backend sirf tabhi maanta hai). Client ka likha
  // X-Forwarded-For nahi: sabse paas wale proxy (Vercel / Cloudflare tunnel) ka likha aakhri hissa.
  const secret = process.env.PROXY_SHARED_SECRET;
  const ip = clientIp(req);
  if (secret && ip) {
    h['x-sw-client-ip'] = ip;
    h['x-sw-proxy-secret'] = secret;
  }
  return h;
}

function clientIp(req: NextRequest): string | undefined {
  if (process.env.VERCEL) {
    const v = req.headers.get('x-vercel-forwarded-for') ?? req.headers.get('x-real-ip');
    if (v) return v.split(',')[0]?.trim() || undefined;
  }
  const parts = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts[parts.length - 1];
}

/**
 * Refresh token rotation: backend purana refresh token dobara dekhe toh poora session band
 * kar deta hai. Ek saath kai requests 401 paayein toh sab ek hi refresh ka result share karein.
 */
const inflight = new Map<string, Promise<TokenPair | null>>();

export function refreshOnce(refreshToken: string, headers: Record<string, string>) {
  const hit = inflight.get(refreshToken);
  if (hit) return hit;
  const p = (async () => {
    const r = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });
    if (!r.ok) return null;
    return ((await r.json()) as { data: TokenPair }).data;
  })();
  inflight.set(refreshToken, p);
  // Sirf ek saath aayi requests ke liye (chhota window): chori ka purana refresh token
  // lambe samay tak naya token na nikaal sake - backend ka reuse-detection kaam kare.
  setTimeout(() => inflight.delete(refreshToken), 5_000);
  return p;
}

/** CSRF: data badalne wali request same-origin ho aur custom header ke saath aaye */
export function csrfOk(req: NextRequest): boolean {
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  if (req.headers.get('x-csrf') !== '1') return false;
  const origin = req.headers.get('origin');
  return !origin || origin === req.nextUrl.origin;
}
