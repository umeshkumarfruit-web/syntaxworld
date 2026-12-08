import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

export const CLIENT_IP_HEADER = 'x-sw-client-ip';
export const PROXY_SECRET_HEADER = 'x-sw-proxy-secret';

const digest = (v: string) => createHash('sha256').update(v).digest();

/**
 * Rate limit, login lock aur audit log `req.ip` par chalte hain - isliye woh client ke haath
 * mein nahi hona chahiye.
 * - Admin panel (Next.js) shared secret ke saath asli browser IP bhejta hai: tabhi maana jaata hai.
 * - Vercel par: Vercel ka apna header (client badal nahi sakta).
 * - Baaki: Express ka `trust proxy` (main.ts: sirf loopback) wala req.ip.
 */
export function clientIpMiddleware(opts: { proxySecret?: string; vercel: boolean }) {
  const secret = opts.proxySecret ? digest(opts.proxySecret) : null;
  return (req: Request, _res: Response, next: NextFunction) => {
    let ip: string | undefined;
    const claimed = req.header(CLIENT_IP_HEADER)?.trim();
    const given = req.header(PROXY_SECRET_HEADER);
    if (secret && claimed && given && isIP(claimed) && timingSafeEqual(digest(given), secret)) {
      ip = claimed;
    } else if (opts.vercel) {
      const v = (req.header('x-vercel-forwarded-for') ?? req.header('x-real-ip'))
        ?.split(',')[0]
        ?.trim();
      if (v && isIP(v)) ip = v;
    }
    delete req.headers[CLIENT_IP_HEADER];
    delete req.headers[PROXY_SECRET_HEADER];
    if (ip) Object.defineProperty(req, 'ip', { value: ip, configurable: true });
    next();
  };
}
