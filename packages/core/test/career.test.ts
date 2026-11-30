import { describe, expect, test } from 'bun:test';
import { cityOf, describeCareer, monthIndex, roleKind, schoolName } from '../src/career';
import type { Education, Position } from '../src/linkedin/profile/facts';

// Synthetic people only (see AGENTS.md).
const NOW = Date.UTC(2026, 10, 15); // Nov 2026

function role(title: string, company: string, start: [number, number?] | null, end: [number, number?] | null, extra: Partial<Position> = {}): Position {
  const ym = (d: [number, number?] | null) => (d ? { year: d[0], ...(d[1] ? { month: d[1] } : {}) } : null);
  return { title, company, companyId: 1, description: null, location: null, employmentType: 'Full-time', start: ym(start), end: ym(end), media: 0, ...extra };
}
function school(name: string | null, start: number, end: number, degree = 'BSc'): Education {
  return { school: name, degree, field: 'Design', description: null, start: { year: start, month: 9 }, end: { year: end, month: 6 } };
}

const varied = {
  joined: { at: Date.UTC(2013, 3, 1), source: 'about' as const },
  positions: [
    role('Design intern', 'Philips', [2014, 6], [2014, 9], { employmentType: 'Internship', location: 'Eindhoven' }),
    role('Junior UX designer', 'Blueframe Studio', [2016, 9], [2018, 3], { companyId: null, location: 'Lagos' }),
    role('UX designer', 'Kanto Health', [2018, 4], [2019, 12], { location: 'Greater London Area' }),
    role('Freelance illustrator', 'Self-employed', [2019, 5], [2020, 8], { employmentType: null, location: 'London, United Kingdom' }),
    role('Product designer', 'Kanto Health', [2020, 1], [2021, 6], { location: 'London' }),
    role('Design systems lead', 'Tidepool Clinics', [2021, 10], null, { location: 'Rotterdam' }),
    role('Volunteer tutor', 'Code Club', null, null),
  ],
  educations: [school('TU Delft', 2012, 2016)],
};

describe('roleKind', () => {
  test('reads the employment type, then the title', () => {
    expect(roleKind({ title: 'Engineer', employmentType: 'Full-time' })).toBe('work');
    expect(roleKind({ title: 'Engineer', employmentType: null })).toBe('work');
    expect(roleKind({ title: 'Board member', employmentType: 'Part-time' })).toBe('side');
    expect(roleKind({ title: 'Freelance 3D artist', employmentType: null })).toBe('side');
    expect(roleKind({ title: 'Summer Intern', employmentType: 'Full-time' })).toBe('intern');
    expect(roleKind({ title: 'Internal tools lead', employmentType: null })).toBe('work');
  });
});

describe('cityOf and schoolName', () => {
  test('normalise the labels LinkedIn varies', () => {
    expect(cityOf('Greater New York City Area')).toBe('New York');
    expect(cityOf('New York, United States')).toBe('New York');
    expect(cityOf('Greater London Area')).toBe('London');
    expect(schoolName({ school: null, degree: 'Architectural Design', field: 'Architecture' })).toBe('Architectural Design');
  });
});

describe('describeCareer', () => {
  const c = describeCareer(varied, NOW);

  test('dates: first role, span, the left edge of the charts', () => {
    expect(c.now).toBe(monthIndex(2026, 11));
    expect(c.firstRole).toBe(monthIndex(2014, 6));
    expect(c.span).toBe(monthIndex(2026, 11) - monthIndex(2014, 6) + 1);
    expect(c.firstYear).toBe(2012); // school starts first
    expect(c.joinedYear).toBe(2013);
  });

  test('roles without dates are listed, not drawn', () => {
    expect(c.roles).toHaveLength(6);
    expect(c.undated).toEqual([{ title: 'Volunteer tutor', company: 'Code Club' }]);
  });

  test('companies group titles; overlaps count once', () => {
    const kanto = c.companies.find((x) => x.name === 'Kanto Health')!;
    expect(kanto.roles.map((r) => r.title)).toEqual(['UX designer', 'Product designer']);
    expect(kanto.months).toBe(21 + 18);
    expect(c.companies.find((x) => x.name === 'Blueframe Studio')!.linked).toBe(false);
  });

  test('average and longest count main roles only', () => {
    expect(c.longest!.name).toBe('Tidepool Clinics');
    const mains = c.companies.filter((x) => x.main);
    expect(mains.map((x) => x.name)).toEqual(['Blueframe Studio', 'Kanto Health', 'Tidepool Clinics']);
    expect(c.averageMonths).toBe(Math.round(mains.reduce((n, x) => n + x.months, 0) / 3));
  });

  test('months: overlaps and gaps after the first main role', () => {
    // The freelance role overlaps Kanto from May 2019 to Aug 2020.
    expect(c.overlapping).toBe(16);
    // Jul–Sep 2021 has no role; Oct 2014–Aug 2016 is before the first main role.
    expect(c.gaps).toEqual([{ start: monthIndex(2021, 7), months: 3 }]);
    expect(c.months[monthIndex(2013, 1) - 2012 * 12]).toEqual({ work: 0, study: true });
  });

  test('cities, types and current roles', () => {
    expect(c.cities).toEqual(['Eindhoven', 'Lagos', 'London', 'Rotterdam']);
    expect(c.types).toEqual({ Internship: 1, 'Full-time': 4, 'No type given': 1 });
    expect(c.current.map((r) => r.title)).toEqual(['Design systems lead']);
  });

  test('a year-only start is drawn from January and marked approximate', () => {
    const y = describeCareer({ joined: null, educations: [], positions: [role('Engineer', 'Vossberg Rail', [2006], [2008, 8])] }, NOW);
    expect(y.roles[0]).toMatchObject({ start: monthIndex(2006, 1), approximate: true });
  });

  test('nothing dated: an empty career, no errors', () => {
    const e = describeCareer({ joined: null, educations: [], positions: [role('Tutor', 'Code Club', null, null)] }, NOW);
    expect(e).toMatchObject({ firstRole: null, span: 0, worked: 0, longest: null, averageMonths: null });
  });
});
