/**
 * Paisa backend se string ("24000.00") aata hai. Yahan sirf display formatting,
 * float mein koi hisaab nahi.
 */
export function inr(v: string | null | undefined): string {
  if (v == null) return '-';
  const neg = v.startsWith('-');
  const [int, dec = '00'] = (neg ? v.slice(1) : v).split('.');
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}₹${rest ? `${rest},` : ''}${last3}.${dec.padEnd(2, '0').slice(0, 2)}`;
}

export function date(v: string | null | undefined): string {
  if (!v) return '-';
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function dateTime(v: string | null | undefined): string {
  if (!v) return '-';
  return new Date(v).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
