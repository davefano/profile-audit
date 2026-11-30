import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { avatarCells } from '../lib/panel/dots';
import { DARK, LIGHT, type ThemeTokens } from '../lib/panel/theme';

// WCAG 2 relative luminance and contrast ratio.
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

// Every foreground the panel sets small text in, on every surface it sits on.
const PAIRS: [keyof ThemeTokens, keyof ThemeTokens][] = [
  ...(['ink', 'ink2', 'ink3'] as const).flatMap((fg) => (['page', 'card'] as const).map((bg) => [fg, bg] as [keyof ThemeTokens, keyof ThemeTokens])),
  ['ink', 'inset'], // tips, the selected tab's neighbours
  ['ink2', 'inset'],
  ['coral-ink', 'coral'], // the "First" pill
];

// Marks that carry meaning in the charts (study, internships, school hatching) need 3:1 on the card.
const GRAPHICS: [keyof ThemeTokens, keyof ThemeTokens][] = [['dot2', 'card'], ['coral', 'card'], ['ink', 'card']];

describe('theme', () => {
  test.each([['light', LIGHT], ['dark', DARK]] as const)('%s: small text meets 4.5:1', (_name, t) => {
    const failing = PAIRS.map(([fg, bg]) => [`${fg} on ${bg}`, contrast(t[fg], t[bg])] as const).filter(([, r]) => r < 4.5);
    expect(failing).toEqual([]);
  });

  test.each([['light', LIGHT], ['dark', DARK]] as const)('%s: chart marks meet 3:1', (_name, t) => {
    const failing = GRAPHICS.map(([fg, bg]) => [`${fg} on ${bg}`, contrast(t[fg], t[bg])] as const).filter(([, r]) => r < 3);
    expect(failing).toEqual([]);
  });

  test('panel.css carries the same tokens as theme.ts, light by default and dark for a dark colour scheme', () => {
    const css = readFileSync(join(import.meta.dir, '../lib/panel/panel.css'), 'utf8');
    const hexes = (block: string | undefined) => Object.fromEntries([...(block ?? '').matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map(([, k, v]) => [k, v!.toLowerCase()]));
    const light = css.match(/^:root \{ --page:([^}]*)\}/m)?.[0];
    const dark = css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/)?.[1];
    expect(hexes(light)).toEqual({ ...LIGHT });
    expect(hexes(dark)).toEqual({ ...DARK });
  });
});

describe('name avatar', () => {
  const pattern = (name: string) => avatarCells(name).map((row) => row.map((on) => (on ? '#' : '.')).join('')).join('\n');

  test('the same name gives the same mirrored 5×5 face', () => {
    const face = avatarCells('Sam Q.');
    expect(face).toHaveLength(5);
    for (const row of face) {
      expect(row).toHaveLength(5);
      expect(row).toEqual([...row].reverse());
    }
    expect(pattern('Sam Q.')).toBe(pattern('Sam Q.'));
  });

  test('different names usually give different faces', () => {
    const names = ['Sam Q.', 'Olivia Brandt', 'Priya Natarajan', 'Example Person', 'Alex Doe', 'Jordan Lee', 'Taylor Kim', 'Morgan Park'];
    expect(new Set(names.map(pattern)).size).toBeGreaterThanOrEqual(names.length - 1);
  });
});
