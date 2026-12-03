export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type Paged<T> = {
  data: T[];
  meta: { page: number; pageSize: number; total: number };
};

/** Browser se sirf /api/proxy (same origin). Session cookie Next server sambhalta hai. */
export async function api<T>(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const method = init.method ?? 'GET';
  const r = await fetch(`/api/proxy${path}`, {
    method,
    headers: {
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'x-csrf': '1' } : {}),
      ...init.headers,
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const loginPath = location.pathname.startsWith('/dev') ? '/dev/login' : '/login';
  if (r.status === 401 && !location.pathname.startsWith(loginPath)) {
    location.href = `${loginPath}?next=${encodeURIComponent(location.pathname)}`;
  }
  if (r.status === 204) return undefined as T;
  const json: unknown = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = (json as { error?: { code?: string; message?: string; details?: unknown[] } }).error;
    // Validation par backend batata hai kaunsa field galat hai - wahi user ko dikhao
    const details = (e?.details ?? []).filter((d): d is string => typeof d === 'string');
    const base = e?.message ?? `Request failed (${r.status})`;
    throw new ApiError(r.status, e?.code ?? 'ERROR', details.length ? `${base}: ${details.join('; ')}` : base);
  }
  return json as T;
}

/** Payment ke liye Idempotency-Key (retry par wahi key) */
export const newKey = () => crypto.randomUUID().replace(/-/g, '');

export const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
