import { describe, expect, test } from 'bun:test';
import { cityOf, describeCareer, monthIndex, roleKind, schoolName } from '../src/career';
import type { Education, Position } from '../src/linkedin/profile/facts';

// Synthetic people only (see AGENTS.md).
const NOW = Date.UTC(2026, 10, 15); // Nov 2026

/** One synthetic company page per company name, like LinkedIn's. */
const companyIds = new Map<string, number>();
const idFor = (company: string) => companyIds.get(company) ?? (companyIds.set(company, companyIds.size + 1), companyIds.size);

function role(title: string, company: string, start: [number, number?] | null, end: [number, number?] | null, extra: Partial<Position> = {}): Position {
  const ym = (d: [number, number?] | null) => (d ? { year: d[0], ...(d[1] ? { month: d[1] } : {}) } : null);
  return { title, company, companyId: idFor(company), description: null, location: null, employmentType: 'Full-time', start: ym(start), end: ym(end), media: 0, ...extra };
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
    expect(cityOf('Greater London Area, United Kingdom')).toBe('London');
    expect(cityOf(', US')).toBeNull();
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
    expect(c.leftOut).toEqual([{ title: 'Volunteer tutor', company: 'Code Club' }]);
  });

  test('companies group titles; overlaps count once', () => {
    const kanto = c.companies.find((x) => x.name === 'Kanto Health')!;
    expect(kanto.roles.map((r) => r.title)).toEqual(['UX designer', 'Product designer']);
    expect(kanto.months).toBe(21 + 18);
    expect(c.companies.find((x) => x.name === 'Blueframe Studio')!.linked).toBe(false);
  });

  test('average and longest count main roles only', () => {
    expect(c.longest!.name).toBe('Tidepool Clinics');
    const mains = c.companies.filter((x) => x.mainMonths > 0);
    expect(mains.map((x) => x.name)).toEqual(['Blueframe Studio', 'Kanto Health', 'Tidepool Clinics']);
    expect(c.averageMonths).toBe(Math.round(mains.reduce((n, x) => n + x.mainMonths, 0) / 3));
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

  test('dates it cannot place are left out and listed, never thrown on', () => {
    const odd = describeCareer(
      {
        joined: null,
        educations: [],
        positions: [
          role('Incoming PM', 'Futura', [2027, 1], null), // starts after the read
          role('Backwards', 'Oops Inc', [2020, 6], [2019, 1]), // ends before it starts
          { ...role('Half month', 'Fraction Co', [2020, 1], [2020, 3]), start: { year: 2020, month: 1.5 } }, // bad month: treated as missing
          role('Ancient', 'Old Co', [1200, 1], [1201, 1]), // year out of range
          role('Engineer', 'Steady Co', [2021, 1], null),
        ],
      },
      NOW,
    );
    expect(odd.leftOut.map((r) => r.title)).toEqual(['Incoming PM', 'Backwards', 'Ancient']);
    expect(odd.roles.find((r) => r.title === 'Half month')).toMatchObject({ start: monthIndex(2020, 1), approximate: true });
  });

  test('a role whose end date is still ahead is current', () => {
    const fixed = describeCareer({ joined: null, educations: [], positions: [role('Contractor', 'Term Co', [2026, 6], [2027, 6])] }, NOW);
    expect(fixed.current.map((r) => r.title)).toEqual(['Contractor']);
    expect(fixed.roles[0]!.end).toBe(monthIndex(2026, 11));
  });

  test('a role that ended this month, or this year without a month, is not current', () => {
    const over = describeCareer(
      { joined: null, educations: [], positions: [role('Left in November', 'A Co', [2020, 1], [2026, 11]), role('Left this year', 'B Co', [2021], [2026])] },
      NOW,
    );
    expect(over.current).toEqual([]);
    expect(over.roles.find((r) => r.company === 'B Co')).toMatchObject({ approximate: true, endApproximate: true });
  });

  test('a plain-text role joins the company page with the same name', () => {
    const mixed = describeCareer(
      {
        joined: null,
        educations: [],
        positions: [role('Analyst', 'Example Co', [2015, 1], [2015, 12], { companyId: null }), role('Lead', 'Example Co', [2016, 1], [2016, 12], { companyId: 30 })],
      },
      NOW,
    );
    expect(mixed.companies).toHaveLength(1);
    expect(mixed.companies[0]).toMatchObject({ months: 24, linked: true });
  });

  test('a page whose dates cannot be drawn still makes a shared name ambiguous', () => {
    const amb = describeCareer(
      {
        joined: null,
        educations: [],
        positions: [
          role('Analyst', 'Example Co', [2015, 1], [2015, 12], { companyId: null }),
          role('Lead', 'Example Co', [2018, 1], null, { companyId: 40 }),
          role('Incoming', 'Example Co', [2027, 1], null, { companyId: 41 }),
        ],
      },
      NOW,
    );
    expect(amb.companies).toHaveLength(2);
  });

  test('companies group by company page, so two employers with one name stay apart', () => {
    const twins = describeCareer(
      { joined: null, educations: [], positions: [role('Analyst', 'Example Co', [2015, 1], [2016, 12], { companyId: 10 }), role('Lead', 'Example Co', [2018, 1], [2019, 12], { companyId: 20 })] },
      NOW,
    );
    expect(twins.companies).toHaveLength(2);
  });

  test('average and longest leave internship months out, even at the same company', () => {
    const c2 = describeCareer(
      {
        joined: null,
        educations: [],
        positions: [role('Intern', 'Halden Pay', [2024, 1], [2024, 12], { employmentType: 'Internship' }), role('Engineer', 'Halden Pay', [2025, 1], [2025, 1])],
      },
      NOW,
    );
    expect(c2.companies[0]).toMatchObject({ months: 13, mainMonths: 1 });
    expect(c2.averageMonths).toBe(1);
  });

  test('side work only: gaps count from the first role', () => {
    const side = describeCareer(
      { joined: null, educations: [], positions: [role('Freelance writer', 'Self-employed', [2018, 1], [2019, 12], { employmentType: null }), role('Freelance editor', 'Self-employed', [2022, 1], null, { employmentType: null })] },
      NOW,
    );
    expect(side.gaps).toEqual([{ start: monthIndex(2020, 1), months: 24 }]);
    expect(side.averageMonths).toBeNull();
  });

  test('schools: no end date counts the start year; an end year still ahead is kept for the record', () => {
    const study = describeCareer(
      {
        joined: null,
        positions: [],
        educations: [
          { school: 'Night School', degree: null, field: null, description: null, start: { year: 2010 }, end: null },
          { school: 'University of Manchester', degree: 'BSc', field: 'Computer Science', description: null, start: { year: 2025, month: 9 }, end: { year: 2028, month: 6 } },
          { school: 'Graduation Only', degree: 'MA', field: null, description: null, start: null, end: { year: 2006 } },
        ],
      },
      NOW,
    );
    expect(study.schools.map((s) => [s.name, s.end])).toEqual([
      ['Night School', monthIndex(2010, 12)],
      ['University of Manchester', monthIndex(2026, 11)],
    ]);
    expect(study.education.map((e) => e.endYear)).toEqual([null, 2028, 2006]);
    expect(study).toMatchObject({ firstRole: null, span: 0, worked: 0 });
  });

  test('nothing dated: an empty career, no errors', () => {
    const e = describeCareer({ joined: null, educations: [], positions: [role('Tutor', 'Code Club', null, null)] }, NOW);
    expect(e).toMatchObject({ firstRole: null, span: 0, worked: 0, longest: null, averageMonths: null });
  });
});
