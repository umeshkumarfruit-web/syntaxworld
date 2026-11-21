import { type NextRequest, NextResponse } from 'next/server';
import { API_URL, csrfOk, forwardHeaders, setSession, type TokenPair } from '@/lib/session';

export async function POST(req: NextRequest) {
  if (!csrfOk(req)) {
    return NextResponse.json({ error: { code: 'CSRF', message: 'Bad request' } }, { status: 403 });
  }
  const body = (await req.json()) as {
    instituteSlug: string;
    identifier: string;
    password: string;
  };
  const r = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...forwardHeaders(req) },
    body: JSON.stringify({
      instituteSlug: body.instituteSlug,
      identifier: body.identifier,
      password: body.password,
    }),
    cache: 'no-store',
  });
  const json: unknown = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.json(json, { status: r.status });
  const res = NextResponse.json({ data: { ok: true } });
  setSession(res, (json as { data: TokenPair }).data);
  return res;
}
