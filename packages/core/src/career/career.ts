// Describes a career from the Experience and Education sections: dates,
// tenure, overlaps, gaps. Pure: ProfileFacts in, plain data out. It describes
// and never judges; nothing here feeds the audit score.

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
  /** Links to a LinkedIn company page. */
  linked: boolean;
  location: string | null;
  employmentType: string | null;
  kind: RoleKind;
  start: MonthIndex;
  /** Inclusive. The current month for a current role. */
  end: MonthIndex;
  current: boolean;
  /** The start had a year but no month, so it's drawn from January. */
  approximate: boolean;
}

export interface CareerCompany {
  name: string;
  roles: CareerRole[];
  start: MonthIndex;
  end: MonthIndex;
  /** Months with at least one role here, overlaps counted once. */
  months: number;
  current: boolean;
  linked: boolean;
  /** Has at least one main role (not only side work or internships). */
  main: boolean;
}

export interface CareerSchool {
  name: string;
  degree: string | null;
  field: string | null;
  start: MonthIndex;
  end: MonthIndex;
}

export interface Career {
  /** The month the read happened in. */
  now: MonthIndex;
  /** The first year any row starts in: the left edge of every chart. */
  firstYear: number;
  /** Dated roles, oldest first. */
  roles: CareerRole[];
  /** Roles without a start date: listed, but left out of every chart. */
  undated: { title: string | null; company: string | null }[];
  /** Companies, oldest first. */
  companies: CareerCompany[];
  schools: CareerSchool[];
  /** First month of the first dated role. Null when no role has dates. */
  firstRole: MonthIndex | null;
  /** Months from the first role to now, inclusive. */
  span: number;
  /** Months with at least one role. */
  worked: number;
  /** Months with two or more roles at once. */
  overlapping: number;
  /** Runs of 2+ months without a role, after the first main role. */
  gaps: { start: MonthIndex; months: number }[];
  /** Average months at a company, main roles only. Null without one. */
  averageMonths: number | null;
  /** The company with the most months, main roles only. */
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
export const startIndex = (d: YearMonth) => monthIndex(d.year, d.month ?? 1);
/** A year-only end counts to December of that year. */
export const endIndex = (d: YearMonth) => monthIndex(d.year, d.month ?? 12);

const SIDE_TYPES = new Set(['Part-time', 'Self-employed', 'Freelance', 'Contract']);

export function roleKind(p: Pick<Position, 'title' | 'employmentType'>): RoleKind {
  const title = p.title ?? '';
  if (p.employmentType === 'Internship' || /\bintern(ship)?\b/i.test(title)) return 'intern';
  if ((p.employmentType && SIDE_TYPES.has(p.employmentType)) || /\bfreelance\b/i.test(title)) return 'side';
  return 'work';
}

/** "Greater New York City Area" and "New York, United States" are both "New York". */
export function cityOf(location: string): string {
  return location.replace(/^Greater /, '').replace(/ City Area$| Area$/, '').split(',')[0]!.trim();
}

/** A school's label: its name, or its degree or field when LinkedIn gave no name. */
export const schoolName = (e: Pick<Education, 'school' | 'degree' | 'field'>) => e.school ?? e.degree ?? e.field ?? 'School';

export function describeCareer(facts: Pick<ProfileFacts, 'positions' | 'educations' | 'joined'>, now = Date.now()): Career {
  const d = new Date(now);
  const nowI = monthIndex(d.getUTCFullYear(), d.getUTCMonth() + 1);

  const roles: CareerRole[] = facts.positions
    .filter((p): p is Position & { start: YearMonth } => p.start != null)
    .map((p) => ({
      title: p.title,
      company: p.company,
      linked: p.companyId != null,
      location: p.location,
      employmentType: p.employmentType,
      kind: roleKind(p),
      start: startIndex(p.start),
      end: Math.min(p.end ? endIndex(p.end) : nowI, nowI),
      current: !p.end,
      approximate: p.start.month == null,
    }))
    .filter((r) => r.start <= r.end)
    .sort((a, b) => a.start - b.start);
  const undated = facts.positions.filter((p) => p.start == null).map((p) => ({ title: p.title, company: p.company }));

  const schools: CareerSchool[] = facts.educations
    .filter((e): e is Education & { start: YearMonth } => e.start != null)
    .map((e) => ({ name: schoolName(e), degree: e.degree, field: e.field, start: startIndex(e.start), end: Math.min(e.end ? endIndex(e.end) : nowI, nowI) }))
    .filter((e) => e.start <= e.end)
    .sort((a, b) => a.start - b.start);

  const byName = new Map<string, CareerRole[]>();
  for (const r of roles) {
    const key = r.company ?? r.title ?? 'Unknown';
    byName.set(key, [...(byName.get(key) ?? []), r]);
  }
  const companies: CareerCompany[] = [...byName].map(([name, rs]) => {
    const held = new Set<number>();
    for (const r of rs) for (let m = r.start; m <= r.end; m++) held.add(m);
    return {
      name,
      roles: rs,
      start: Math.min(...rs.map((r) => r.start)),
      end: Math.max(...rs.map((r) => r.end)),
      months: held.size,
      current: rs.some((r) => r.current),
      linked: rs.some((r) => r.linked),
      main: rs.some((r) => r.kind === 'work'),
    };
  });
  companies.sort((a, b) => a.start - b.start);

  const firstYear = Math.floor(Math.min(nowI, ...roles.map((r) => r.start), ...schools.map((e) => e.start)) / 12);
  const from = firstYear * 12;
  const months = Array.from({ length: nowI - from + 1 }, () => ({ work: 0, study: false }));
  for (const r of roles) for (let m = r.start; m <= r.end; m++) months[m - from]!.work++;
  for (const e of schools) for (let m = e.start; m <= e.end; m++) months[m - from]!.study = true;

  const gaps: Career['gaps'] = [];
  const firstMain = roles.find((r) => r.kind === 'work');
  if (firstMain) {
    let run = 0;
    for (let m = firstMain.start; m <= nowI + 1; m++) {
      const idle = m <= nowI && months[m - from]!.work === 0;
      if (idle) run++;
      else {
        if (run >= 2) gaps.push({ start: m - run, months: run });
        run = 0;
      }
    }
  }

  const main = companies.filter((c) => c.main);
  const cities: string[] = [];
  for (const r of roles) {
    if (!r.location) continue;
    const c = cityOf(r.location);
    if (cities[cities.length - 1] !== c) cities.push(c);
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
    undated,
    companies,
    schools,
    firstRole,
    span: firstRole == null ? 0 : nowI - firstRole + 1,
    worked: months.filter((m) => m.work > 0).length,
    overlapping: months.filter((m) => m.work > 1).length,
    gaps,
    averageMonths: main.length ? Math.round(main.reduce((n, c) => n + c.months, 0) / main.length) : null,
    longest: main.reduce<CareerCompany | null>((a, c) => (!a || c.months > a.months ? c : a), null),
    current: roles.filter((r) => r.current),
    cities,
    types,
    months,
    joinedYear: facts.joined ? new Date(facts.joined.at).getUTCFullYear() : null,
  };
}
