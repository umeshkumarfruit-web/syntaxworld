import { type NextRequest, NextResponse } from 'next/server';
import { ACCESS, API_URL, clearSession, csrfOk, forwardHeaders } from '@/lib/session';

export async function POST(req: NextRequest) {
  if (!csrfOk(req)) {
    return NextResponse.json({ error: { code: 'CSRF', message: 'Bad request' } }, { status: 403 });
  }
  const at = req.cookies.get(ACCESS)?.value;
  if (at) {
    await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      headers: { authorization: `Bearer ${at}`, ...forwardHeaders(req) },
      cache: 'no-store',
    }).catch(() => undefined);
  }
  const res = new NextResponse(null, { status: 204 });
  clearSession(res);
  return res;
}
