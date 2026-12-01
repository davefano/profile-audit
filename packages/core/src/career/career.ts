// Describes a career from the Experience and Education sections: dates,
// tenure, overlaps, gaps. Pure: ProfileFacts in, plain data out. It describes
// and never judges; nothing here feeds the audit score. It never throws on odd
// dates: a date it can't place is left out and listed, never guessed.

import type { Education, Position, ProfileFacts, YearMonth } from '../linkedin/profile/facts';

/** Months since year 0: `year * 12 + month - 1`. LinkedIn dates go no finer than a month. */
export type MonthIndex = number;

/**
 * How a role is drawn. `work` is a main role; `side` is part-time, freelance,
 * self-employed or contract work; `intern` is an internship. LinkedIn often
 * leaves the employment type empty, so "freelance" and "intern" are also read
 * from the title.
 */
export type RoleKind = 'work' | 'side' | 'intern';

export interface CareerRole {
  title: string | null;
  company: string | null;
  /** The LinkedIn company page, when the role links to one. */
  companyId: number | null;
  location: string | null;
  employmentType: string | null;
  kind: RoleKind;
  start: MonthIndex;
  /** Inclusive, and never past the current month. */
  end: MonthIndex;
  /** No end date, or an end date that hasn't come yet. */
  current: boolean;
  /** The start had a year but no month, so it's drawn from January. */
  approximate: boolean;
  /** The end had a year but no month, so it's drawn to December. */
  endApproximate: boolean;
}

export interface CareerCompany {
  name: string;
  roles: CareerRole[];
  start: MonthIndex;
  end: MonthIndex;
  /** Months with at least one role here, overlaps counted once. */
  months: number;
  /** Months with a main role here: what average and longest count. */
  mainMonths: number;
  current: boolean;
  /** At least one role here links to a LinkedIn company page. */
  linked: boolean;
}

export interface CareerSchool {
  name: string;
  degree: string | null;
  field: string | null;
  start: MonthIndex;
  /** Inclusive, and never past the current month. */
  end: MonthIndex;
  /** LinkedIn gave no end date, so only the start year is drawn. */
  openEnded: boolean;
}

/** A school as the Record lists it: every entry, drawable or not. */
export interface CareerEducation {
  name: string;
  degree: string | null;
  field: string | null;
  /** The end year as given, even when it's still ahead. */
  endYear: number | null;
}

export interface Career {
  /** The month the read happened in. */
  now: MonthIndex;
  /** The first year any row starts in: the left edge of every chart. */
  firstYear: number;
  /** Dated roles, oldest first. */
  roles: CareerRole[];
  /** Roles left out of the charts: no start date, a start still ahead, or an end before the start. */
  leftOut: { title: string | null; company: string | null }[];
  /** Companies, oldest first. Grouped by LinkedIn company page when there is one, else by name. */
  companies: CareerCompany[];
  /** Schools with dates, drawn on the charts. */
  schools: CareerSchool[];
  /** Every education entry, for the Record. */
  education: CareerEducation[];
  /** First month of the first dated role. Null when no role has dates. */
  firstRole: MonthIndex | null;
  /** Months from the first role to now, inclusive. */
  span: number;
  /** Months with at least one role. */
  worked: number;
  /** Months with two or more roles at once. */
  overlapping: number;
  /** Runs of 2+ months without a role, after the first main role (or the first role, if none is main). */
  gaps: { start: MonthIndex; months: number }[];
  /** Average months at a company, main roles only. Null without one. */
  averageMonths: number | null;
  /** The company with the most main-role months. */
  longest: CareerCompany | null;
  /** Roles held now. */
  current: CareerRole[];
  /** Cities in the order they first appear, consecutive repeats dropped. */
  cities: string[];
  /** Role count per employment type; "No type given" when LinkedIn has none. */
  types: Record<string, number>;
  /** Per month from `firstYear` January to `now`: roles held, and whether studying. */
  months: { work: number; study: boolean }[];
  /** When the account was created, if known. */
  joinedYear: number | null;
}

export const monthIndex = (year: number, month: number) => year * 12 + month - 1;

const SIDE_TYPES = new Set(['Part-time', 'Self-employed', 'Freelance', 'Contract']);

export function roleKind(p: Pick<Position, 'title' | 'employmentType'>): RoleKind {
  const title = p.title ?? '';
  if (p.employmentType === 'Internship' || /\bintern(ship)?\b/i.test(title)) return 'intern';
  if ((p.employmentType && SIDE_TYPES.has(p.employmentType)) || /\bfreelance\b/i.test(title)) return 'side';
  return 'work';
}

/** "Greater New York City Area" and "New York, United States" are both "New York". Null when nothing is left. */
export function cityOf(location: string): string | null {
  const c = location.split(',')[0]!.trim().replace(/^Greater /, '').replace(/ City Area$| Area$/, '').trim();
  return c && c !== 'Area' ? c : null;
}

/** A school's label: its name, or its degree or field when LinkedIn gave no name. */
export const schoolName = (e: Pick<Education, 'school' | 'degree' | 'field'>) => e.school ?? e.degree ?? e.field ?? 'School';

/**
 * A payload date we can place: an integer year in a sane range and, if given,
 * an integer month 1–12 (a bad month is treated as missing). Null otherwise.
 */
function clean(d: YearMonth | null, nowYear: number): YearMonth | null {
  if (!d || !Number.isInteger(d.year) || d.year < 1900 || d.year > nowYear + 50) return null;
  return Number.isInteger(d.month) && d.month! >= 1 && d.month! <= 12 ? { year: d.year, month: d.month } : { year: d.year };
}
const startOf = (d: YearMonth) => monthIndex(d.year, d.month ?? 1);
/** A year-only end counts to December of that year. */
const endOf = (d: YearMonth) => monthIndex(d.year, d.month ?? 12);

export function describeCareer(facts: Pick<ProfileFacts, 'positions' | 'educations' | 'joined'>, now = Date.now()): Career {
  const d = new Date(now);
  const nowYear = d.getUTCFullYear();
  const nowI = monthIndex(nowYear, d.getUTCMonth() + 1);

  const roles: CareerRole[] = [];
  const leftOut: Career['leftOut'] = [];
  for (const p of facts.positions) {
    const start = clean(p.start, nowYear);
    const end = clean(p.end, nowYear);
    const s = start ? startOf(start) : null;
    const e = end ? endOf(end) : null;
    // No usable start, a start still ahead, an unusable end, or an end before the start: can't be drawn.
    if (!start || s == null || s > nowI || (p.end && !end) || (e != null && e < s)) {
      leftOut.push({ title: p.title, company: p.company });
      continue;
    }
    roles.push({
      title: p.title,
      company: p.company,
      companyId: p.companyId,
      location: p.location,
      employmentType: p.employmentType,
      kind: roleKind(p),
      start: s,
      end: Math.min(e ?? nowI, nowI),
      // A role that ended this month, or in this year when the end has no month, is over.
      current: !end || (end.month != null ? e! > nowI : end.year > nowYear),
      approximate: start.month == null,
      endApproximate: end != null && end.month == null,
    });
  }
  roles.sort((a, b) => a.start - b.start);

  const schools: CareerSchool[] = [];
  const education: CareerEducation[] = [];
  for (const ed of facts.educations) {
    const start = clean(ed.start, nowYear);
    const end = clean(ed.end, nowYear);
    education.push({ name: schoolName(ed), degree: ed.degree, field: ed.field, endYear: end?.year ?? null });
    if (!start || startOf(start) > nowI) continue;
    // No end date: count the start year only, rather than studying until today.
    const e = end ? endOf(end) : endOf({ year: start.year });
    if (e < startOf(start)) continue;
    schools.push({ name: schoolName(ed), degree: ed.degree, field: ed.field, start: startOf(start), end: Math.min(e, nowI), openEnded: !end });
  }
  schools.sort((a, b) => a.start - b.start);

  // One employer per LinkedIn company page. A role typed as plain text joins the
  // page with the same name when exactly one page has that name; otherwise it groups by name.
  // Every position counts here, dated or not, so a page whose dates can't be drawn still makes a name ambiguous.
  const pagesByName = new Map<string, Set<number>>();
  for (const p of facts.positions) if (p.companyId != null && p.company) pagesByName.set(p.company, (pagesByName.get(p.company) ?? new Set()).add(p.companyId));
  const byKey = new Map<string, CareerRole[]>();
  for (const [i, r] of roles.entries()) {
    const pages = r.company ? pagesByName.get(r.company) : undefined;
    const id = r.companyId ?? (pages?.size === 1 ? [...pages][0] : null);
    const key = id != null ? `id:${id}` : `name:${r.company ?? r.title ?? `role ${i}`}`;
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  const monthsOf = (rs: CareerRole[]) => {
    const held = new Set<number>();
    for (const r of rs) for (let m = r.start; m <= r.end; m++) held.add(m);
    return held.size;
  };
  const companies: CareerCompany[] = [...byKey.values()].map((rs) => ({
    name: rs.find((r) => r.company)?.company ?? rs[0]!.title ?? 'Unknown',
    roles: rs,
    start: Math.min(...rs.map((r) => r.start)),
    end: Math.max(...rs.map((r) => r.end)),
    months: monthsOf(rs),
    mainMonths: monthsOf(rs.filter((r) => r.kind === 'work')),
    current: rs.some((r) => r.current),
    linked: rs.some((r) => r.companyId != null),
  }));
  companies.sort((a, b) => a.start - b.start);

  const firstYear = Math.floor(Math.min(nowI, ...roles.map((r) => r.start), ...schools.map((e) => e.start)) / 12);
  const from = firstYear * 12;
  const months = Array.from({ length: nowI - from + 1 }, () => ({ work: 0, study: false }));
  for (const r of roles) for (let m = r.start; m <= r.end; m++) months[m - from]!.work++;
  for (const e of schools) for (let m = e.start; m <= e.end; m++) months[m - from]!.study = true;

  const gaps: Career['gaps'] = [];
  const gapsFrom = (roles.find((r) => r.kind === 'work') ?? roles[0])?.start;
  if (gapsFrom != null) {
    let run = 0;
    for (let m = gapsFrom; m <= nowI + 1; m++) {
      if (m <= nowI && months[m - from]!.work === 0) run++;
      else {
        if (run >= 2) gaps.push({ start: m - run, months: run });
        run = 0;
      }
    }
  }

  const main = companies.filter((c) => c.mainMonths > 0);
  const cities: string[] = [];
  for (const r of roles) {
    const c = r.location && cityOf(r.location);
    if (c && cities[cities.length - 1] !== c) cities.push(c);
  }
  const types: Record<string, number> = {};
  for (const r of roles) {
    const t = r.employmentType ?? 'No type given';
    types[t] = (types[t] ?? 0) + 1;
  }
  const firstRole = roles[0]?.start ?? null;

  return {
    now: nowI,
    firstYear,
    roles,
    leftOut,
    companies,
    schools,
    education,
    firstRole,
    span: firstRole == null ? 0 : nowI - firstRole + 1,
    worked: months.filter((m) => m.work > 0).length,
    overlapping: months.filter((m) => m.work > 1).length,
    gaps,
    averageMonths: main.length ? Math.round(main.reduce((n, c) => n + c.mainMonths, 0) / main.length) : null,
    longest: main.reduce<CareerCompany | null>((a, c) => (!a || c.mainMonths > a.mainMonths ? c : a), null),
    current: roles.filter((r) => r.current),
    cities,
    types,
    months,
    joinedYear: facts.joined ? new Date(facts.joined.at).getUTCFullYear() : null,
  };
}
