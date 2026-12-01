// The panel's two colour sets: light, and dark for a dark colour scheme. The
// values here are the source the CSS blocks in panel.css copy
// (test/theme.test.ts keeps them in step and checks small-text contrast).
// Status is drawn by shape (solid, hollow, dashed), so the only hue is coral,
// used once per view for "first" or "now".

export interface ThemeTokens {
  /** The panel background. */
  page: string;
  /** Cards. */
  card: string;
  /** Wells inside a card: tips, strips, the tab track. */
  inset: string;
  ink: string;
  ink2: string;
  ink3: string;
  /** Dot greys, faintest first: empty grid dots and tracks; faint decoration; study and internship marks (3:1 on card). */
  dot0: string;
  dot1: string;
  dot2: string;
  rule: string;
  coral: string;
  /** Text on coral. */
  'coral-ink': string;
}

export const LIGHT: ThemeTokens = {
  page: '#ffffff',
  card: '#f1f2f4',
  inset: '#e5e7ea',
  ink: '#111214',
  ink2: '#45484d',
  ink3: '#5c6067',
  dot0: '#d9dbdf',
  dot1: '#b9bcc2',
  dot2: '#7f838a',
  rule: '#d3d5d9',
  coral: '#ec5050',
  'coral-ink': '#2a0d0d',
};

export const DARK: ThemeTokens = {
  page: '#0c0d0f',
  card: '#18191c',
  inset: '#222429',
  ink: '#eceef1',
  ink2: '#b7bbc1',
  ink3: '#959ba3',
  dot0: '#2a2c31',
  dot1: '#3d4047',
  dot2: '#6a6f78',
  rule: '#2e3136',
  coral: '#ff7a7a',
  'coral-ink': '#2a0d0d',
};
