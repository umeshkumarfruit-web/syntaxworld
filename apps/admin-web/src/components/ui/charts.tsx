'use client';

/**
 * Halke SVG charts (koi chart library nahi - 8 GB PC par fast).
 * Values number mein sirf drawing ke liye; label par backend ka string dikhta hai.
 */
type Point = { label: string; value: number; display?: string };

export function BarChart({ data, money, height = 180 }: { data: Point[]; money?: boolean; height?: number }) {
  if (!data.length || data.every((d) => d.value === 0)) {
    return <p className="py-10 text-center text-sm text-muted">Is period mein koi data nahi</p>;
  }
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="flex items-end gap-2" style={{ height }} role="img" aria-label="Bar chart">
      {data.map((d) => (
        <div key={d.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className={`text-[10px] ${money ? 'money text-money' : 'text-muted'}`}>{d.display ?? d.value}</span>
          <div
            className="w-full max-w-12 rounded-t-md bg-gradient-to-t from-indigo-lo to-indigo-hi"
            style={{
              height: `${Math.max(2, (d.value / max) * (height - 40))}px`,
            }}
            title={`${d.label}: ${d.display ?? d.value}`}
          />
          <span className="w-full truncate text-center text-[10px] text-muted">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function LineChart({ data, height = 180 }: { data: Point[]; height?: number }) {
  if (!data.length || data.every((d) => d.value === 0)) {
    return <p className="py-10 text-center text-sm text-muted">Is period mein koi data nahi</p>;
  }
  const w = 600;
  const h = height;
  const pad = 24;
  const max = Math.max(...data.map((d) => d.value), 1);
  const x = (i: number) => pad + (i * (w - pad * 2)) / Math.max(1, data.length - 1);
  const y = (v: number) => h - pad - (v / max) * (h - pad * 2);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="Line chart">
      <path d={path} fill="none" stroke="var(--sw-indigo)" strokeWidth="2.5" />
      {data.map((d, i) => (
        <g key={d.label}>
          <circle cx={x(i)} cy={y(d.value)} r="4" fill="var(--sw-indigo)">
            <title>{`${d.label}: ${d.display ?? d.value}`}</title>
          </circle>
          <text x={x(i)} y={y(d.value) - 8} textAnchor="middle" fontSize="11" fill="var(--sw-fg)">
            {d.display ?? d.value}
          </text>
          <text x={x(i)} y={h - 6} textAnchor="middle" fontSize="11" fill="var(--sw-muted)">
            {d.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** "2026-11" -> "Nov 26" */
export const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', {
    month: 'short',
    year: '2-digit',
  });
