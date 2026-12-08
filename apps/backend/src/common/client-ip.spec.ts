import type { Request, Response } from 'express';
import { clientIpMiddleware } from './client-ip';

const SECRET = 'x'.repeat(40);

function run(headers: Record<string, string>, opts: { proxySecret?: string; vercel: boolean }) {
  const h: Record<string, string> = { ...headers };
  const req = {
    ip: '127.0.0.1',
    headers: h,
    header: (name: string) => h[name.toLowerCase()],
  } as unknown as Request;
  let called = false;
  clientIpMiddleware(opts)(req, {} as Response, () => {
    called = true;
  });
  expect(called).toBe(true);
  return req;
}

describe('clientIpMiddleware', () => {
  it('uses the admin panel IP only with the right secret', () => {
    const ok = run(
      { 'x-sw-client-ip': '203.0.113.5', 'x-sw-proxy-secret': SECRET },
      { proxySecret: SECRET, vercel: false },
    );
    expect(ok.ip).toBe('203.0.113.5');
    expect(ok.headers['x-sw-proxy-secret']).toBeUndefined();
  });

  it('ignores a claimed IP with a wrong or missing secret', () => {
    expect(
      run(
        { 'x-sw-client-ip': '203.0.113.5', 'x-sw-proxy-secret': 'y'.repeat(40) },
        { proxySecret: SECRET, vercel: false },
      ).ip,
    ).toBe('127.0.0.1');
    expect(run({ 'x-sw-client-ip': '203.0.113.5' }, { vercel: false }).ip).toBe('127.0.0.1');
  });

  it('ignores a non-IP value even with the secret', () => {
    const r = run(
      { 'x-sw-client-ip': 'evil', 'x-sw-proxy-secret': SECRET },
      { proxySecret: SECRET, vercel: false },
    );
    expect(r.ip).toBe('127.0.0.1');
  });

  it('on Vercel uses the Vercel header, not X-Forwarded-For', () => {
    const r = run(
      { 'x-forwarded-for': '1.2.3.4', 'x-vercel-forwarded-for': '198.51.100.7' },
      { vercel: true },
    );
    expect(r.ip).toBe('198.51.100.7');
  });
});
