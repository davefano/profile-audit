// Dot-matrix drawing for the panel, as SVG strings: the name avatar, the dot
// gauges and the halftone wash behind the level. Colours are CSS variables, so
// a colour-scheme change needs no repaint.

import { esc } from './format';

const f1 = (n: number) => n.toFixed(1);

/** A mirrored 5×5 face from a name: the same name always gives the same face. */
export function avatarCells(seed: string): boolean[][] {
  let h = 2166136261; // FNV-1a
  for (const ch of seed) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return Array.from({ length: 5 }, (_, y) => {
    const half = [0, 1, 2].map((x) => ((h >>> (y * 3 + x)) & 1) === 1);
    return [...half, half[1]!, half[0]!];
  });
}

/** The face on a 7×7 dot grid: lit cells big, the rest faint. */
export function dotAvatar(seed: string, size = 48): string {
  const cells = avatarCells(seed);
  const n = 7;
  const s = size / n;
  let out = '';
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const on = x > 0 && y > 0 && x < 6 && y < 6 && cells[y - 1]![x - 1]!;
      out += `<circle cx="${f1((x + 0.5) * s)}" cy="${f1((y + 0.5) * s)}" r="${f1(on ? s * 0.42 : s * 0.14)}" fill="var(--${on ? 'ink' : 'dot1'})"/>`;
    }
  return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">${out}</svg>`;
}

/** A row of dots filled to `frac`, thinning toward the end of the fill. */
export function dotGauge(frac: number, label: string): string {
  const n = 46;
  const w = 300;
  const step = w / n;
  const fill = Math.round(Math.min(1, Math.max(0, frac)) * n);
  let out = '';
  for (let i = 0; i < n; i++) {
    const cx = f1(i * step + step / 2);
    out += i < fill ? `<circle cx="${cx}" cy="6" r="${f1(2.7 - 0.7 * (i / Math.max(1, fill)))}" fill="var(--ink)"/>` : `<circle cx="${cx}" cy="6" r="1.2" fill="var(--dot1)"/>`;
  }
  return `<svg class="gauge-dots" viewBox="0 0 ${w} 12" preserveAspectRatio="none" role="img" aria-label="${esc(label)}">${out}</svg>`;
}

/** Halftone dots, densest in the top-right corner: sits behind the level. */
export function wash(): string {
  const cols = 16;
  const rows = 9;
  const w = 160;
  const h = 90;
  const sx = w / cols;
  const sy = h / rows;
  let out = '';
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const d = Math.max(0, 1 - y / rows) * (x / (cols - 1));
      if (d >= 0.08) out += `<circle cx="${f1(x * sx + sx / 2)}" cy="${f1(y * sy + sy / 2)}" r="${f1(d * sx * 0.46)}" fill="var(--dot1)"/>`;
    }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${out}</svg>`;
}
