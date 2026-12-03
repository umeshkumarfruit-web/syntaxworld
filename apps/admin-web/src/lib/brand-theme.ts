/** Branch theme color -> panel CSS variables (buttons, links, sidebar). */
const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

function mix(hex: string, target: number, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => clamp(c + (target - c) * amount));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const VARS = ['--sw-indigo', '--color-indigo-hi', '--color-indigo-lo', '--color-midnight', '--color-midnight-2'];

export function applyBrandColor(color: string | null | undefined) {
  const root = document.documentElement;
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) {
    for (const v of VARS) root.style.removeProperty(v);
    return;
  }
  root.style.setProperty('--sw-indigo', color);
  root.style.setProperty('--color-indigo-hi', mix(color, 255, 0.12));
  root.style.setProperty('--color-indigo-lo', mix(color, 0, 0.12));
  // Sidebar: rang ka bahut gehra roop
  root.style.setProperty('--color-midnight', mix(color, 0, 0.8));
  root.style.setProperty('--color-midnight-2', mix(color, 0, 0.6));
}

/** Quick picks in the branch form */
export const THEME_PRESETS = [
  { name: 'Indigo (default)', color: '#5B5BF0' },
  { name: 'Blue', color: '#2563EB' },
  { name: 'Teal', color: '#0D9488' },
  { name: 'Green', color: '#16A34A' },
  { name: 'Orange', color: '#EA580C' },
  { name: 'Red', color: '#DC2626' },
  { name: 'Pink', color: '#DB2777' },
  { name: 'Purple', color: '#7C3AED' },
];
