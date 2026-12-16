// Appearance: system, light, dark or eye comfort. Saved per device.
// index.html applies the saved choice inline in <head> so the page never flashes the wrong theme.
const KEY = 'ef-theme';
const THEMES = [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark'], ['comfort', 'Comfort']];
const BAR = { dark: '#081d33', light: '#f2f6fa', comfort: '#f3ead6' };
const sysLight = matchMedia('(prefers-color-scheme: light)');

export function getTheme() {
  try { const t = localStorage.getItem(KEY); if (THEMES.some(([v]) => v === t)) return t; } catch {}
  return 'system';
}

function apply(t) {
  const root = document.documentElement;
  if (t === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
  const eff = t === 'system' ? (sysLight.matches ? 'light' : 'dark') : t;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', BAR[eff]);
  for (const b of document.querySelectorAll('.themepick button')) b.setAttribute('aria-pressed', String(b.dataset.v === t));
}

export function setTheme(t) {
  try { localStorage.setItem(KEY, t); } catch {}
  apply(t);
}

export function initTheme() {
  for (const el of document.querySelectorAll('.themepick')) {
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Appearance');
    el.innerHTML = THEMES.map(([v, l]) => `<button type="button" data-v="${v}" title="${v === 'comfort' ? 'Eye comfort: warm, low glare' : v === 'system' ? 'Follow this device' : l}"><i aria-hidden="true"></i>${l}</button>`).join('');
    el.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) setTheme(b.dataset.v); });
  }
  sysLight.addEventListener('change', () => { if (getTheme() === 'system') apply('system'); });
  apply(getTheme());
}
