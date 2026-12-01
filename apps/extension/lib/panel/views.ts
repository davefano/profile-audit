// HTML for the Audit tab: identity, the level, the score gauges, the lists,
// what's on the profile, what wasn't checked, and the footer. Pure: data in,
// HTML out, all text escaped.

import { SECTION_LABELS, type AuditReport, type Finding } from '@profile-audit/core/audit';
import type { AuditResult } from '@/lib/audit/run';
import { dotAvatar, dotGauge, wash } from './dots';
import { ago, esc, plural } from './format';

type Level = NonNullable<AuditReport['level']>;

const TITLE: Record<Level, string> = { standout: 'Standout profile', strong: 'Strong profile', good: 'Good, with room to grow', needs_work: 'Needs work' };

/** Section labels short enough for the right-hand column. */
const SHORT: Record<Finding['section'], string> = { ...SECTION_LABELS, photo: 'Photo', extras: 'Extras' };

function identity(r: AuditResult) {
  const name = r.name ?? r.slug;
  const url = r.photoUrl && /^https:\/\//.test(r.photoUrl) ? r.photoUrl : null;
  return `<section class="card"><div class="hero">
    <div class="av" aria-hidden="true">${dotAvatar(name)}${url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer">` : ''}</div>
    <div class="who"><h1 class="name">${esc(name)}</h1>${r.headline ? `<p class="headline">${esc(r.headline)}</p>` : ''}</div>
  </div></section>`;
}

function assessment({ score, level, capped }: AuditReport, improve: Finding[], bonusLeft: Finding[], notChecked: Finding[]) {
  const lead = !level
    ? "None of the rules could be checked, because the profile didn't load."
    : capped.length
      ? `Start with the ${capped.map((f) => f.title.toLowerCase()).join(' and the ')}: until then, the profile can't rate above good, whatever its score. ${plural(improve.length, 'suggestion')} in all.`
      : improve.length
        ? `${plural(improve.length, 'suggestion')}, most important first.`
      : bonusLeft.length
        ? 'Every core rule passes. The bonus items below would make it stand out.'
        : 'Every rule that could be checked passes, bonus items included.';
  const skipped = level && notChecked.length ? ` ${plural(notChecked.length, 'rule')} couldn't be checked and don't count.` : '';
  return `<section class="card lvl">
    <div class="wash">${wash()}</div>
    <span class="tag" aria-hidden="true">${score ?? '–'}</span>
    <h2>${level ? TITLE[level] : 'Nothing could be checked'}</h2>
    <p>${esc(lead + skipped)}</p>
  </section>`;
}

/**
 * Two dot gauges: the score, and the rules passed of those checked. A rule
 * judged on every role can pass in part; the gauge fills by that share too.
 */
function balance({ score, level }: AuditReport, passed: number, partial: Finding[], checked: number) {
  if (score == null || !level) return '';
  const row = (label: string, value: string, frac: number) => `<div class="gauge">
      <div class="spread" aria-hidden="true"><span class="mono dim">${label}</span><b class="mono">${value}</b></div>
      ${dotGauge(frac, `${label}: ${value}`)}
    </div>`;
  const earned = passed + partial.reduce((n, f) => n + f.credit, 0);
  const value = `${passed} of ${checked}${partial.length ? ` · ${partial.length} in part` : ''}`;
  return `<section class="card">${row('Score', `${score}/100`, score / 100)}${row('Rules passed', value, earned / checked)}</section>`;
}

/** A card title: the label, a hatch rule, a count. */
function heading(title: string, count: number | string = '') {
  return `<h3 class="sh"><span class="mono">${esc(title)}</span><span class="hatch" aria-hidden="true"></span><span class="mono dim">${esc(String(count))}</span></h3>`;
}

/** What the profile has: counts and settings, not judgments. */
function profileDetails(d: AuditResult['details']) {
  const fact = (label: string, value: string, note = '') => `<div class="fact"><dt>${esc(label)}</dt><dd>${esc(value)}${note ? `<small>${esc(note)}</small>` : ''}</dd></div>`;
  const featured = d.featured == null ? '—' : d.featured.items ? plural(d.featured.items, 'item') : 'None';
  return `<section class="card">${heading('On the profile')}<dl class="facts">
    ${fact('Experience', plural(d.roles, 'role'), d.roleMedia ? plural(d.roleMedia, 'media item') : '')}
    ${fact('Skills', String(d.skills), d.endorsements != null ? `${plural(d.endorsements, 'endorsement')}${d.endorsedSkills ? ` on ${plural(d.endorsedSkills, 'skill')}` : ''}` : '')}
    ${fact('Recommendations', d.recommendations == null ? '—' : String(d.recommendations), 'received')}
    ${fact('Featured', featured, d.featured ? Object.entries(d.featured.types).map(([t, n]) => plural(n, t.toLowerCase())).join(', ') : '')}
    ${fact('Contact info', d.contactFields == null ? '—' : d.contactFields.length ? d.contactFields.join(', ') : 'None')}
    ${fact('Profile button', d.customButton ?? 'None')}
    ${fact('Open to Work', d.openToWork == null ? '—' : d.openToWork ? 'Shown' : 'Not shown')}
  </dl></section>`;
}

/** ✓ passes, ↑ a suggestion, + a bonus still to add. The first suggestion is the one coral mark. */
function item(f: Finding, first: boolean) {
  const mark = f.status === 'pass' ? '✓' : f.bonus ? '+' : '↑';
  const tip = f.status === 'improve' && f.tip ? `<span class="tip">${esc(f.tip)}</span>` : '';
  return `<li class="row ${f.status}${f.weight >= 3 ? ' major' : ''}"><span class="mk${first ? ' first' : ''}" aria-hidden="true">${mark}</span><span class="t">${esc(f.title)}${first ? ' <span class="pill">First</span>' : ''}<span class="why">${esc(f.detail)}</span></span><span class="str">${esc(SHORT[f.section])}</span>${tip}</li>`;
}

function list(title: string, items: Finding[], none: string, first: Finding | null, count: number | string = items.length) {
  return `<section class="card">${heading(title, count)}${
    items.length ? `<ul class="list">${items.map((f) => item(f, f === first)).join('')}</ul>` : `<p class="none">${none}</p>`
  }</section>`;
}

function notCheckedLine(items: Finding[]) {
  if (!items.length) return '';
  return `<p class="nc"><span class="mono dim" aria-hidden="true">– </span>Not checked: ${esc(items.map((f) => f.title).join('; '))}. Their data didn't load, so they're left out of the score.</p>`;
}

function readNotes(errors: Record<string, string>) {
  const failed = Object.entries(errors);
  if (!failed.length) return '';
  return `<section class="card notes">${heading('About this read')}<p>${esc(`Failed to load: ${failed.map(([k, v]) => `${k} (${v})`).join('; ')}`)}</p></section>`;
}

export function renderAudit(r: AuditResult): string {
  const { findings } = r.report;
  const core = findings.filter((f) => !f.bonus);
  // Essential rules first: they cap the level.
  const improve = core.filter((f) => f.status === 'improve').sort((a, b) => Number(b.essential) - Number(a.essential) || b.weight - a.weight);
  const passed = core.filter((f) => f.status === 'pass');
  const bonus = findings.filter((f) => f.bonus && f.status !== 'not_checked').sort((a, b) => (a.status === 'pass' ? 1 : 0) - (b.status === 'pass' ? 1 : 0));
  const bonusLeft = bonus.filter((f) => f.status === 'improve');
  const notChecked = findings.filter((f) => f.status === 'not_checked');
  const first = improve[0] ?? null;
  return `${identity(r)}
  ${assessment(r.report, improve, bonusLeft, notChecked)}
  ${balance(r.report, passed.length, improve.filter((f) => f.credit > 0), passed.length + improve.length)}
  ${list('Suggestions', improve, 'Nothing to improve on the rules that could be checked', first)}
  ${bonus.length ? list('Bonus', bonus, '', null, `${bonus.length - bonusLeft.length} of ${bonus.length}`) : ''}
  ${list('Looks good', passed, 'No rule passes yet', null)}
  ${profileDetails(r.details)}
  ${notCheckedLine(notChecked)}
  ${readNotes(r.errors)}
  <p class="foot mono dim">Read ${esc(ago(r.capturedAt))} · rules of thumb, not LinkedIn requirements</p>`;
}
