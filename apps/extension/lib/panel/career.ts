// HTML for the Career tab: the year rings, tenure numbers, the timeline,
// title changes, every month, and the record. Pure: a Career and the drawing
// width in, HTML out, all text escaped. It describes and never scores.
//
// Charts draw at 1:1 (`width` is the card's inner width in CSS px), so their
// text stays at the size the CSS sets; the panel redraws when its width changes.

import type { Career, CareerCompany, CareerRole, MonthIndex } from '@profile-audit/core/career';
import { esc, plural } from './format';

/* ─────────────────────────────────────────────────────────
 * ENTRANCE STORYBOARD (the first time a read's Career tab shows)
 *
 * Read top-to-bottom. Each value is ms after the tab is drawn.
 *
 *     0ms   centre count ticks 0 → years; rings draw outward,
 *           each one clockwise, a month at a time
 *   ~900ms  last ring done (the sweep fits RINGS.sweep, any career length)
 *    950ms  coral "now" dot settles on the outer ring
 *   1000ms  company callouts, oldest first: leader draws, label fades in
 *   1150ms  legend fades in
 *   1250ms  cards below rise 8px and fade in (non-uniform stagger);
 *           timeline bars grow left to right
 *  ~1.9s    done
 *
 * The panel adds `.enter` to the pane for that one draw; panel.css plays
 * the keyframes. Resizes and later tab switches draw the end state.
 * Reduced motion: no movement, no count; the end state shows at once.
 * ───────────────────────────────────────────────────────── */

export const TIMING = {
  ringsSweep: 900, //      the rings' total draw, centre to outside
  ringMax: 45, //          longest gap between two rings starting
  monthStep: 7, //         gap between the months of one ring
  nowDot: 950, //          coral "now" settles
  callouts: 1000, //       first company callout
  calloutStep: [0, 70, 150, 210], // oldest first, slightly uneven
  legend: 1150, //         ring legend fades in
  cards: [1250, 1310, 1360, 1400, 1430, 1450], // tenure, timeline, title changes, every month, record, footer
  barStep: 28, //          gap between timeline rows growing in
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const f1 = (n: number) => n.toFixed(1);
const ym = (m: MonthIndex) => `${MONTHS[m % 12]} ${Math.floor(m / 12)}`;
/** A role's start: the year alone when LinkedIn gave no month. */
const roleStart = (r: CareerRole) => (r.approximate ? String(Math.floor(r.start / 12)) : ym(r.start));
/** A role's end, as precise as LinkedIn gave it. */
const roleEnd = (r: CareerRole) => (r.current ? 'now' : r.endApproximate ? String(Math.floor(r.end / 12)) : ym(r.end));
const yy = (y: number) => `'${String(y).slice(2)}`;

/** "3y 4m", "7y", "9m". */
function duration(months: number) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return y ? (m ? `${y}y ${m}m` : `${y}y`) : `${m}m`;
}
/** Shorten a label to `max` characters. */
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, Math.max(1, max - 1))}…` : s);
/** Characters of 9.5px Geist Mono that fit in `px`. */
const fits = (px: number) => Math.max(4, Math.floor(px / 5.8));
/** CJK and other full-width characters take about two mono cells (including CJK extensions past U+FFFF). */
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;
const cells = (s: string) => [...s].reduce((n, ch) => n + (WIDE.test(ch) ? 2 : 1), 0);
/** Shorten a label to fit `px`, counting wide characters as two cells. */
function clipTo(s: string, px: number) {
  const max = fits(px);
  if (cells(s) <= max) return s;
  let out = '';
  for (const ch of s) {
    if (cells(out + ch) > max - 1) break;
    out += ch;
  }
  return `${out}…`;
}
/** "Master of Architecture (M.Arch.)" → "M.Arch." */
const shortDegree = (d: string | null) => (!d ? '' : clip(d.length <= 12 ? d : (d.match(/\(([^)]+)\)/)?.[1] ?? d.split(' ')[0]!), 12));
/** Axis labels: every year, or every 2, 4 or 5 so they never crowd. */
const yearStep = (n: number) => (n <= 8 ? 1 : n <= 16 ? 2 : n <= 30 ? 4 : 5);

/** Shared SVG definitions, emitted once per render so ids stay unique. */
const DEFS = `<svg class="defs" aria-hidden="true" focusable="false"><defs>
  <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="1.3" height="4" fill="var(--dot2)"/></pattern>
  <filter id="glow" x="-2" y="-2" width="5" height="5"><feGaussianBlur stdDeviation="3"/></filter></defs></svg>`;
/** The coral "now" dot with its glow. */
const nowDot = (x: number, y: number, r = 4) =>
  `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r + 5}" fill="var(--glow)" filter="url(#glow)"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="var(--coral)"/>`;
const t = (x: number, y: number, text: string, opts: { anchor?: 'start' | 'middle' | 'end'; ink?: boolean } = {}) =>
  `<text x="${f1(x)}" y="${f1(y)}"${opts.anchor && opts.anchor !== 'start' ? ` text-anchor="${opts.anchor}"` : ''}${opts.ink ? ' class="ink"' : ''}>${esc(text)}</text>`;

/** `--d`: this element's entrance delay, read by panel.css only while the pane has `.enter`. */
const delay = (ms: number) => `style="--d:${Math.round(ms)}ms"`;

const card = (title: string, note: string, body: string, enterAt?: number) =>
  `<section class="card${enterAt != null ? ' rise' : ''}"${enterAt != null ? ` ${delay(enterAt)}` : ''}><div class="h"><h2 class="mono">${esc(title)}</h2><span class="mono dim">${esc(note)}</span></div>${body}</section>`;

/** The current main role, the one coral marks. */
const isNow = (r: CareerRole) => r.current && r.kind === 'work';

function leftOutNote(c: Career) {
  if (!c.leftOut.length) return '';
  const [u] = c.leftOut;
  const text =
    c.leftOut.length === 1
      ? `1 role (${[u!.title, u!.company].filter(Boolean).join(', ')}) has no dates that can be drawn, so it's left out of the charts.`
      : `${c.leftOut.length} roles have no dates that can be drawn, so they're left out of the charts.`;
  return `<div class="hatch dim"></div><p class="note">${esc(text)}</p>`;
}

/** A ring per year (first year inside), an arc per month in work, callouts at the latest moves between main roles. */
function rings(c: Career, W: number) {
  const H = Math.round(W * 0.92);
  const cx = W / 2;
  const cy = H / 2;
  const rmin = 30;
  const rmax = Math.max(rmin + 10, Math.min(W / 2 - 54, H / 2 - 6));
  const years = Math.floor(c.now / 12) - c.firstYear + 1;
  const rOf = (y: number) => rmin + (years === 1 ? 0 : ((y - c.firstYear) * (rmax - rmin)) / (years - 1));
  const spacing = (rmax - rmin) / Math.max(1, years - 1);
  const sw = Math.min(5, spacing * 0.62); // never thicker than the gap between rings, so long careers don't merge into a disc
  const ang = (mo: number) => ((-90 + mo * 30) * Math.PI) / 180;
  const pt = (r: number, a: number): [number, number] => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const arc = (r: number, mo: number) => {
    const g = 0.35 / Math.max(r, 1);
    const [x1, y1] = pt(r, ang(mo) + g);
    const [x2, y2] = pt(r, ang(mo + 1) - g);
    return `M${f1(x1)} ${f1(y1)} A${f1(r)} ${f1(r)} 0 0 1 ${f1(x2)} ${f1(y2)}`;
  };
  const pos = (m: MonthIndex) => pt(rOf(Math.floor(m / 12)), ang((m % 12) + 0.5));
  let out = '';
  // Each ring starts a little after the one inside it; however many years, the sweep fits TIMING.ringsSweep.
  const ringGap = Math.min(TIMING.ringMax, (TIMING.ringsSweep - 12 * TIMING.monthStep) / Math.max(1, years - 1));
  for (let y = c.firstYear; y <= Math.floor(c.now / 12); y++) {
    const r = rOf(y);
    const at = (y - c.firstYear) * ringGap;
    out += `<circle class="guide" ${delay(at)} cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="none" stroke="var(--dot0)" stroke-width="${f1(sw * 0.45)}"/>`;
    for (let mo = 0; mo < 12; mo++) {
      const m = y * 12 + mo;
      if (m > c.now) break;
      const month = c.months[m - c.firstYear * 12]!;
      const draw = `class="arc" pathLength="1" ${delay(at + mo * TIMING.monthStep)}`;
      if (month.work) out += `<path ${draw} d="${arc(r, mo)}" fill="none" stroke="var(--ink)" stroke-width="${f1(month.work > 1 ? sw * 1.35 : sw)}"/>`;
      else if (month.study) out += `<path ${draw} d="${arc(r, mo)}" fill="none" stroke="var(--dot2)" stroke-width="${f1(sw * 0.8)}"/>`;
    }
  }
  if (c.current.some(isNow)) out += `<g class="pop" ${delay(TIMING.nowDot)}>${nowDot(...pos(c.now), 3.4)}</g>`;

  const mains = c.companies.filter((co) => co.mainMonths > 0);
  const starts = (mains.length ? mains : c.companies).slice(-4).map((co, i) => ({ co, at: pos(co.start), enterAt: TIMING.callouts + TIMING.calloutStep[i]! }));
  const sides: Record<'L' | 'R', typeof starts> = { L: [], R: [] };
  for (const s of starts) sides[s.at[0] < cx ? 'L' : 'R'].push(s);
  for (const [side, list] of Object.entries(sides) as ['L' | 'R', typeof starts][]) {
    list.sort((a, b) => a.at[1] - b.at[1]);
    // Space labels 34px apart, then pull the stack back up if it runs off the bottom.
    const ys: number[] = [];
    for (const { at } of list) ys.push(Math.max(26, ys.length ? Math.max(at[1], ys[ys.length - 1]! + 34) : at[1]));
    const over = Math.max(0, (ys[ys.length - 1] ?? 0) - (H - 6));
    list.forEach(({ co, at, enterAt }, i) => {
      const ly = Math.max(26, ys[i]! - over);
      const ex = side === 'L' ? 48 : W - 48;
      const lx = side === 'L' ? 0 : W;
      const anchor = side === 'L' ? 'start' : 'end';
      out += `<g class="callout" ${delay(enterAt)}><circle cx="${f1(at[0])}" cy="${f1(at[1])}" r="2.4" fill="var(--card)" stroke="var(--ink)" stroke-width="1.2"/><path class="lead" pathLength="1" d="M${f1(at[0])} ${f1(at[1])} L${f1(ex)} ${f1(ly)} L${f1(lx)} ${f1(ly)}" fill="none" stroke="var(--ink)" stroke-width="1"/>`;
      out += t(lx, ly - 15, clip(co.name.split(' ')[0]!, 9), { anchor, ink: true }) + t(lx, ly - 4, String(Math.floor(co.start / 12)), { anchor }) + '</g>';
    });
  }
  const yrs = Math.floor(c.span / 12);
  const centre =
    c.firstRole != null
      ? `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${rmin - 6}" fill="var(--card)"/><text x="${f1(cx)}" y="${f1(cy + 6)}" text-anchor="middle" class="pixel count" data-count="${yrs}">${yrs}</text>${t(cx, cy + 18, yrs === 1 ? 'year' : 'years', { anchor: 'middle' })}`
      : '';
  const label = `${c.firstRole != null ? `${yrs} ${yrs === 1 ? 'year' : 'years'} since the first role. ` : ''}A ring per year from ${c.firstYear}; dark arcs are months in work.`;
  return card(
    'Career',
    `A ring a year · ${c.firstYear} inside`,
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${out}${centre}</svg>
    <div class="legend mono dim fade" ${delay(TIMING.legend)}><span><i class="bar"></i>In work</span><span><i class="bar study"></i>Study</span><span><i class="now"></i>Now</span><span><i class="hollow"></i>Company starts</span></div>`,
  );
}

function numbers(c: Career) {
  const stat = (label: string, months: number, note: string) => {
    const y = Math.floor(months / 12);
    const m = months % 12;
    const value = `${y ? `${y}<small>y</small> ` : ''}${m || !y ? `${m}<small>m</small>` : ''}`;
    return `<div class="stat"><span class="mono dim">${esc(label)}</span><div class="num">${value}</div><div class="mono dim">${esc(note)}</div></div>`;
  };
  const first = c.roles[0]!;
  const gaps = c.gaps.length ? `${plural(c.gaps.length, 'gap')} of 2m+` : 'No gaps of 2m+';
  return card(
    'Tenure',
    `${plural(c.companies.length, 'company', 'companies')} · ${plural(c.roles.length, 'role')}`,
    `<div class="stats">
      ${stat('Since first role', c.span, roleStart(first))}
      ${stat('In work', c.worked, gaps)}
      ${c.averageMonths != null ? stat('Average at a company', c.averageMonths, 'Main roles only') : ''}
      ${c.longest ? stat('Longest', c.longest.mainMonths, c.longest.name) : ''}
    </div>`,
    TIMING.cards[0],
  );
}

/** A Gantt chart, newest first: a row per company (a pill per title) and a hatched row per school. */
function timeline(c: Career, W: number) {
  const rowH = 36;
  const m0 = c.firstYear * 12;
  const m1 = c.now + 1;
  const x = (m: number) => 2 + ((m - m0) / (m1 - m0)) * (W - 14);
  type Part = { start: number; end: number; kind: CareerRole['kind'] | 'school'; now: boolean };
  type Row = { label: string; right: string; start: number; end: number; parts: Part[]; spoken: string };
  const rows: Row[] = [
    ...c.schools.map((e) => ({
      label: e.name,
      right: [shortDegree(e.degree), duration(e.end - e.start + 1)].filter(Boolean).join(' · '),
      start: e.start,
      end: e.end,
      parts: [{ start: e.start, end: e.end, kind: 'school' as const, now: false }],
      // Schools are spoken in years: their months are often missing or inferred.
      spoken: `${e.name}${e.degree ? `, ${e.degree}` : ''}: ${Math.floor(e.start / 12)}${e.openEnded ? ', no end date' : ` to ${Math.floor(e.end / 12)}`}`,
    })),
    ...c.companies.map((co: CareerCompany) => ({
      label: co.name,
      right: duration(co.months),
      start: co.start,
      end: co.end,
      parts: co.roles.map((r) => ({ start: r.start, end: r.end, kind: r.kind, now: isNow(r) })),
      spoken: `${co.name}: ${co.roles.map((r) => `${r.title ?? 'role'}, ${roleStart(r)} to ${roleEnd(r)}`).join('; ')}`,
    })),
  ].sort((a, b) => b.end - a.end || b.start - a.start);
  const H = 4 + rows.length * rowH + 22;
  let out = '';
  const lastYear = Math.floor(c.now / 12);
  const step = yearStep(lastYear - c.firstYear + 1);
  for (let y = c.firstYear; y <= lastYear; y++) {
    const xx = x(y * 12);
    out += `<line x1="${f1(xx)}" y1="4" x2="${f1(xx)}" y2="${H - 16}" stroke="var(--dot1)" stroke-dasharray="1 3"/>`;
    if ((y - c.firstYear) % step === 0) out += t(xx, H - 4, yy(y));
  }
  rows.forEach((row, i) => {
    const y = 4 + i * rowH;
    const grow = `class="grow" ${delay(TIMING.cards[1]! + 60 + i * TIMING.barStep)}`;
    // The name gets what the right-hand label leaves, with a gap between them.
    out += t(0, y + 10, clipTo(row.label, W - cells(row.right) * 5.8 - 12), { ink: true }) + t(W, y + 10, row.right, { anchor: 'end' });
    for (const p of row.parts) {
      const x1 = x(p.start);
      const w = x(p.end + 1) - x1 - 1.5;
      if (w < 9) {
        // Too short to draw as a pill at this scale: a point marks when it started, without stretching it.
        const fill = p.kind === 'side' ? 'none' : `var(--${p.kind === 'intern' || p.kind === 'school' ? 'dot2' : 'ink'})`;
        out += `<circle ${grow.replace('grow', 'fade')} cx="${f1(x1)}" cy="${y + 20.5}" r="${p.kind === 'side' ? 3.8 : 4.5}" fill="${fill}"${p.kind === 'side' ? ' stroke="var(--ink)" stroke-width="1.4"' : ''}/>`;
        if (p.now) out += nowDot(x(p.end + 1) + 8, y + 20.5, 3.6);
        continue;
      }
      const shape = `x="${f1(x1)}" y="${y + 15}" width="${f1(w)}" height="11" rx="5.5"`;
      if (p.kind === 'school') out += `<rect ${grow} ${shape} fill="url(#hatch)" stroke="var(--dot2)"/>`;
      else if (p.kind === 'side') out += `<rect ${grow} ${shape} fill="none" stroke="var(--ink)" stroke-width="1.4"/>`;
      else out += `<rect ${grow} ${shape} fill="var(--${p.kind === 'intern' ? 'dot2' : 'ink'})"/>`;
      if (p.now) out += nowDot(x1 + w + 1, y + 20.5, 3.6);
    }
  });
  return card(
    'Timeline',
    `${yy(c.firstYear)} – now`,
    `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${out}</svg>
    <ul class="sr-only">${rows.map((r) => `<li>${esc(r.spoken)}</li>`).join('')}</ul>
    <div class="legend mono dim"><span><i class="bar"></i>Role</span><span><i class="bar side"></i>Part-time or freelance</span><span><i class="bar intern"></i>Internship</span><span><i class="bar school"></i>Study</span><span><i class="now"></i>Now</span></div>
    ${leftOutNote(c)}`,
    TIMING.cards[1],
  );
}

/** A staircase of titles for each company with more than one role. */
function titleChanges(c: Career, W: number) {
  const multi = c.companies.filter((co) => co.roles.length > 1);
  if (!multi.length) return '';
  const blocks = multi.map((co) => {
    const stepH = 30;
    const H = co.roles.length * stepH + 12;
    const x = (m: number) => 4 + ((m - co.start) / (co.end + 1 - co.start)) * (W - 8);
    let out = '';
    co.roles.forEach((r, i) => {
      const y = H - 16 - i * stepH;
      const x1 = x(r.start);
      const x2 = Math.max(x1 + 6, x(r.end + 1) - 6);
      if (i) out += `<line x1="${f1(x1)}" y1="${y}" x2="${f1(x1)}" y2="${y + stepH}" stroke="var(--dot2)" stroke-dasharray="1.5 2.5"/>`;
      out += `<line x1="${f1(x1)}" y1="${y}" x2="${f1(x2)}" y2="${y}" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/>`;
      if (isNow(r)) out += nowDot(x2, y, 3.4);
      const right = x1 > W * 0.55;
      const anchor = right ? 'end' : 'start';
      const room = right ? x2 : W - x1; // the label may run past the line, never past the card
      out += t(right ? x2 : x1, y - 6, clip(r.title ?? 'Untitled', fits(room)), { anchor, ink: true });
      out += t(right ? x2 : x1, y + 13, `${duration(r.end - r.start + 1)}${r.current ? ' · now' : ''}`, { anchor });
    });
    const spoken = co.roles.map((r) => `${r.title ?? 'role'}, ${duration(r.end - r.start + 1)}${r.current ? ', now' : ''}`).join('; ');
    return `<div class="block"><div class="spread"><span class="mono">${esc(co.name)}</span><span class="mono dim">${esc(`${co.roles.length} roles · ${duration(co.months)}`)}</span></div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${co.name}: ${spoken}`)}">${out}</svg></div>`;
  });
  return card('Within a company', 'Title changes', blocks.join('<div class="hr"></div>'), TIMING.cards[2]);
}

/** Years down, months across; darker where two roles overlap. */
function everyMonth(c: Career, W: number) {
  const lx = 30;
  const rx = 26;
  const step = (W - lx - rx) / 12;
  const lastYear = Math.floor(c.now / 12);
  const n = lastYear - c.firstYear + 1;
  const rowH = n > 16 ? 13 : 17;
  const k = n > 16 ? 0.78 : 1;
  const H = 16 + n * rowH;
  const markNow = c.current.some(isNow);
  let out = MONTHS.map((m, i) => t(lx + i * step + step / 2, 8, m[0]!, { anchor: 'middle' })).join('');
  for (let y = c.firstYear; y <= lastYear; y++) {
    const cy = 16 + (y - c.firstYear) * rowH + 5;
    let worked = 0;
    out += t(0, cy + 3.2, yy(y));
    for (let mo = 0; mo < 12; mo++) {
      const m = y * 12 + mo;
      const cx = lx + mo * step + step / 2;
      if (m > c.now) {
        out += `<circle cx="${f1(cx)}" cy="${cy}" r=".8" fill="var(--dot0)"/>`;
        continue;
      }
      const month = c.months[m - c.firstYear * 12]!;
      if (month.work) worked++;
      if (m === c.now && markNow) out += nowDot(cx, cy, 4.4 * k);
      else if (month.work > 1) out += `<circle cx="${f1(cx)}" cy="${cy}" r="${f1(5.6 * k)}" fill="var(--ink)"/>`;
      else if (month.work) out += `<circle cx="${f1(cx)}" cy="${cy}" r="${f1(4.2 * k)}" fill="var(--ink2)"/>`;
      else if (month.study) out += `<circle cx="${f1(cx)}" cy="${cy}" r="${f1(3.4 * k)}" fill="var(--dot2)"/>`;
      else out += `<circle cx="${f1(cx)}" cy="${cy}" r="1.6" fill="var(--dot0)"/>`;
    }
    if (worked) out += t(W, cy + 3.2, String(worked), { anchor: 'end' });
  }
  return `<section class="card rise" ${delay(TIMING.cards[3]!)}>
    <div class="spread"><span class="mono dim">${esc(`${yy(c.firstYear)} – now`)}</span><span class="mono dim">Months in work, year by year</span></div>
    <h2 class="big">Every month</h2>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${c.worked} months in work since ${c.firstYear}, ${c.overlapping} of them with two roles at once`)}">${out}</svg>
    <div class="legend mono dim"><span>None</span><span><i class="dot study"></i>Study</span><span><i class="dot one"></i>One role</span><span><i class="dot two"></i>Two</span></div>
    <div class="hr"></div>
    <div class="stats"><div class="stat"><span class="mono dim">Months in work</span><div class="num">${c.worked}</div></div>
    <div class="stat"><span class="mono dim">Two roles at once</span><div class="num">${c.overlapping}<small> months</small></div></div></div>
  </section>`;
}

function record(c: Career) {
  const first = c.roles[0];
  const unlinked = c.companies.filter((co) => !co.linked).length;
  const rows: [string, string][] = [
    ['First role', first ? `${roleStart(first)} · ${first.title ?? 'Untitled'}` : '—'],
    ['Now', c.current.map((r) => [r.title, r.company].filter(Boolean).join(', ')).join('; ') || 'No current role listed'],
    ['Companies', `${c.companies.length}${unlinked ? ` · ${unlinked} without a company page` : ''}`],
    ['Kinds', Object.entries(c.types).map(([type, n]) => `${type} ${n}`).join(' · ') || '—'],
    ['Cities', c.cities.join(' → ') || '—'],
    ['Study', c.education.map((e) => [shortDegree(e.degree) || e.name, (e.field ?? '').split(',')[0], e.endYear ? yy(e.endYear) : ''].filter(Boolean).join(' ')).join(' · ') || '—'],
    ['On LinkedIn', c.joinedYear ? `since ${c.joinedYear}` : '—'],
  ];
  return card('Record', 'From Experience and Education', `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${leftOutNote(c)}`, TIMING.cards[4]);
}

/**
 * The Career tab. `width` is the panel's content width; a null career means the
 * profile record didn't load. `partial` means the paged Experience list failed,
 * so only the companies the profile record carries (up to 10) are here.
 */
export function renderCareer(c: Career | null, width: number, partial = false): string {
  const W = Math.max(220, Math.round(width - 2 * 18)); // card padding
  if (!c) return `<section class="card empty"><h2>Couldn't read Experience this time</h2><p>The profile record didn't load, so there's no career to draw. Try again in a minute.</p></section>`;
  const note = partial
    ? `<p class="nc"><span class="mono dim" aria-hidden="true">– </span>Experience only partly loaded: LinkedIn returned the profile's first 10 companies, so older roles may be missing from these figures.</p>`
    : '';
  if (!c.roles.length && !c.schools.length) {
    const why = partial
      ? "Experience didn't fully load, so there may be roles this read couldn't see."
      : c.leftOut.length
        ? 'None of the roles in Experience has dates that can be drawn.'
        : "Add start dates to the roles in Experience and they'll appear here.";
    // Still show the partial-read note and any schools the Record can list.
    // The Record carries the left-out note when it's shown, so the empty card doesn't repeat it.
    return `${note}<section class="card empty"><h2>No dated roles yet</h2><p>${esc(why)}</p>${c.education.length ? '' : leftOutNote(c)}</section>${c.education.length ? record(c) : ''}`;
  }
  return `${DEFS}${note}${rings(c, W)}${c.roles.length ? numbers(c) : ''}${timeline(c, W)}${titleChanges(c, W)}${everyMonth(c, W)}${record(c)}
  <p class="foot mono dim rise" ${delay(TIMING.cards[5]!)}>From Experience and Education · describes, doesn't score</p>`;
}
