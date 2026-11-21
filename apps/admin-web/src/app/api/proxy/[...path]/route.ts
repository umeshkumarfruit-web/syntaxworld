import { type NextRequest, NextResponse } from 'next/server';
import {
  ACCESS,
  API_URL,
  clearSession,
  csrfOk,
  forwardHeaders,
  REFRESH,
  refreshOnce,
  setSession,
  type TokenPair,
} from '@/lib/session';

type Ctx = { params: Promise<{ path: string[] }> };

const PASS_REQ = ['content-type', 'idempotency-key'];
const PASS_RES = [
  'content-type',
  'content-disposition',
  'cache-control',
  'idempotent-replayed',
  'x-request-id',
];

/** Browser -> backend. 401 par ek baar refresh, naye tokens cookie mein. */
async function handle(req: NextRequest, { params }: Ctx) {
  if (!csrfOk(req)) {
    return NextResponse.json({ error: { code: 'CSRF', message: 'Bad request' } }, { status: 403 });
  }
  const { path } = await params;
  if (path.some((p) => p === '..' || p === '.')) {
    return NextResponse.json({ error: { code: 'BAD_PATH', message: 'Bad path' } }, { status: 400 });
  }
  const url = `${API_URL}/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  const base = forwardHeaders(req);
  for (const h of PASS_REQ) {
    const v = req.headers.get(h);
    if (v) base[h] = v;
  }
  const call = (token?: string) =>
    fetch(url, {
      method: req.method,
      headers: token ? { ...base, authorization: `Bearer ${token}` } : base,
      body,
      cache: 'no-store',
      redirect: 'manual',
    });

  let fresh: TokenPair | null = null;
  let r = await call(req.cookies.get(ACCESS)?.value);
  if (r.status === 401) {
    const rt = req.cookies.get(REFRESH)?.value;
    fresh = rt ? await refreshOnce(rt, forwardHeaders(req)) : null;
    if (fresh) r = await call(fresh.accessToken);
  }

  const headers = new Headers();
  for (const h of PASS_RES) {
    const v = r.headers.get(h);
    if (v) headers.set(h, v);
  }
  const res = new NextResponse(r.status === 204 ? null : r.body, { status: r.status, headers });
  if (fresh) setSession(res, fresh);
  else if (r.status === 401) clearSession(res);
  return res;
}

export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE };
