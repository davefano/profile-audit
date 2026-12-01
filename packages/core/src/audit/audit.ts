// Runs every rule over a profile's facts and totals the result.

import type { ProfileFacts } from '../linkedin/profile/facts';
import { RULES } from './rules';
import type { AuditReport, Finding, Part, Rule } from './types';

const PART_LABELS: Record<Part, string> = {
  profile: 'the profile record',
  about: 'the "About this profile" details',
  connections: 'the connection count, which some members hide,',
  activity: 'recent activity',
  featured: 'the Featured section',
  recommendations: 'the Recommendations and Skills cards',
  skills: 'the full skills list',
  contact: 'the contact info and the profile\'s top card',
  roles: 'every role in Experience',
};

function loaded(f: ProfileFacts, part: Part): boolean {
  switch (part) {
    case 'profile':
      return f.profileLoaded;
    case 'about':
      return f.about != null;
    case 'connections':
      return f.connections != null;
    case 'activity':
      return f.activity != null;
    case 'featured':
      return f.featured != null;
    case 'recommendations':
      return f.recommendationsReceived != null && f.endorsedSkills != null;
    case 'skills':
      // The full profile names only some skills; the skills list names all of them.
      return f.profileLoaded && f.skills.length >= f.skillCount;
    case 'roles':
      return f.positionsComplete;
    case 'contact':
      // openToWork is null exactly when the profile page (and its custom button) didn't load.
      return f.contactFields != null && f.openToWork != null;
  }
}

/** The score a standout profile needs, on top of passing every bonus rule. */
export const STANDOUT_SCORE = 90;

export function auditProfile(facts: ProfileFacts, now = Date.now(), rules: Rule[] = RULES): AuditReport {
  const findings: Finding[] = [];
  for (const rule of rules) {
    const base = { id: rule.id, section: rule.section, weight: rule.weight, bonus: !!rule.bonus, essential: !!rule.essential, title: rule.title };
    const missing = rule.needs.filter((p) => !loaded(facts, p));
    if (missing.length) {
      findings.push({ ...base, status: 'not_checked', credit: 0, detail: `Couldn't read ${missing.map((p) => PART_LABELS[p]).join(' or ')} this time.` });
      continue;
    }
    const c = rule.check(facts, now);
    if (!c) continue;
    const unconfirmed = c.pass ? [] : (rule.needsToFail ?? []).filter((p) => !loaded(facts, p));
    if (unconfirmed.length) {
      findings.push({ ...base, status: 'not_checked', credit: 0, detail: `Couldn't read ${unconfirmed.map((p) => PART_LABELS[p]).join(' or ')} this time.` });
      continue;
    }
    // Only a full pass is a pass; a share short of it still earns part of the weight.
    const credit = c.pass ? 1 : Math.min(Math.max(c.share ?? 0, 0), 1);
    findings.push({ ...base, status: c.pass ? 'pass' : 'improve', detail: c.detail, credit, ...(c.pass || !c.tip ? {} : { tip: c.tip }) });
  }
  const checked = findings.filter((f) => f.status !== 'not_checked');
  const core = checked.filter((f) => !f.bonus);
  // A bonus rule that wasn't checked can't be confirmed, so it blocks standout too.
  const bonus = findings.filter((f) => f.bonus);
  const total = core.reduce((n, f) => n + f.weight, 0);
  const passed = core.reduce((n, f) => n + f.weight * f.credit, 0);
  const score = total ? Math.round((100 * passed) / total) : null;
  const standout = score != null && score >= STANDOUT_SCORE && bonus.length > 0 && bonus.every((f) => f.status === 'pass');
  const capped = core.filter((f) => f.essential && f.status === 'improve');
  const level =
    score == null ? null : standout && !capped.length ? 'standout' : score >= 80 && !capped.length ? 'strong' : score >= 55 ? 'good' : 'needs_work';
  return { score, level, capped, findings };
}
