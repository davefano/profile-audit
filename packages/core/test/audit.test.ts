import { describe, expect, test } from 'bun:test';
import { auditProfile, headlineTerms, looksAutoSlug, RULES, termsWithoutSkills } from '../src/audit';
import { extractProfileFacts } from '../src/linkedin';
import { DAY, fakeSnapshot, type FakePosition, type FakeProfile } from './fixtures';

const NOW = Date.UTC(2026, 10, 17);

const ABOUT =
  'I build payment systems that stay up on the busiest day of the year: 99.99% uptime across 3 Black Fridays.\n\n' +
  'Over the last eight years I have led teams through two platform migrations and mentored a dozen engineers into senior roles. '.repeat(3) +
  '\n\nI want staff-level roles where reliability is a product feature.';

const bullets = (...lines: string[]) => lines.map((l) => `• ${l}`).join('\n');
const FILLED = { location: 'Springfield, United States', employmentType: 'Full-time' };
/** A role that passes every role rule. */
const role = (title: string, startYear: number): FakePosition => ({
  ...FILLED,
  title,
  company: 'Example Corp',
  companyId: 1,
  startYear,
  endYear: startYear + 1,
  description: bullets('Shipped the billing rewrite for 40 merchants in one quarter.', 'Cut refund handling time by half for the support team.'),
});

const STRONG: FakeProfile = {
  slug: 'jordan-sample',
  headline: 'Staff engineer · payments reliability · I help fintech teams ship checkout that never goes down · 99.99% uptime through 3 Black Fridays · Kafka, Go, Postgres · mentor to engineers growing into senior roles',
  summary: ABOUT,
  photoUploadedAt: NOW - 400 * DAY,
  backgroundUploadedAt: NOW - 300 * DAY,
  positions: [
    { ...FILLED, title: 'Staff Engineer', company: 'Example Corp', startYear: 2022, companyId: 1, media: 2, description: bullets('Own the payments platform across 12 services.', 'Cut failed checkouts by 30%.', 'Halved on-call pages.') },
    { ...FILLED, title: 'Senior Engineer', company: 'Sample Labs', startYear: 2018, endYear: 2022, companyId: 2, description: bullets('Led the move to event-driven billing for 2M customers.', 'Grew the team from 3 to 8 engineers.', 'Ran its hiring loop.') },
  ],
  skills: 20,
  skillsTotal: 34,
  skillNames: ['Software Engineering', 'Payments', 'Site Reliability Engineering', 'Apache Kafka', 'PostgreSQL', 'Go (Programming Language)', 'Distributed Systems', 'Mentoring'],
  contactFields: ['Website', 'Email'],
  certifications: 1,
  projects: 1,
  languages: 2,
  volunteering: 1,
  verifications: [['Identity', 'Verified by LinkedIn in April 2026']],
  postTimes: [NOW - 10 * DAY],
  featured: true,
  recommendations: 2,
  endorsements: [6, 2],
};

const audit = (p: FakeProfile, edit?: (s: ReturnType<typeof fakeSnapshot>) => void) => {
  const snap = fakeSnapshot(p);
  edit?.(snap);
  return auditProfile(extractProfileFacts(snap, NOW), NOW);
};
const finding = (r: ReturnType<typeof auditProfile>, id: string) => r.findings.find((f) => f.id === id);
const status = (r: ReturnType<typeof auditProfile>, id: string) => finding(r, id)?.status;

describe('auditProfile', () => {
  test('a complete profile passes every rule and stands out', () => {
    const r = audit(STRONG);
    expect(r.findings.filter((f) => f.status !== 'pass')).toEqual([]);
    expect(r.score).toBe(100);
    expect(r.level).toBe('standout');
  });

  test('bonus rules stay out of the score; missing them only keeps a profile from standing out', () => {
    const r = audit({ ...STRONG, projects: 0, languages: 0 });
    expect(status(r, 'extras.sections')).toBe('improve');
    expect(r.score).toBe(100);
    expect(r.level).toBe('strong');
  });

  test('a bare profile gets specific, actionable findings', () => {
    const r = audit({ summary: null, photoUploadedAt: null, postTimes: [], connections: '42 connections' });
    const improve = r.findings.filter((f) => f.status === 'improve').map((f) => f.id);
    expect(improve).toEqual(
      expect.arrayContaining(['basics.custom_url', 'photo.present', 'photo.banner', 'headline.not_default', 'headline.length', 'about.present', 'experience.descriptions', 'experience.company_pages', 'skills.count', 'skills.headline', 'activity.recent', 'network.connections', 'extras.sections', 'extras.recommendations', 'extras.featured', 'extras.website']),
    );
    for (const f of r.findings.filter((f) => f.status === 'improve')) expect(f.tip).toBeTruthy();
    expect(r.level).toBe('needs_work');
  });

  test('rules that need a missing part are not checked, and do not move the score', () => {
    const full = audit(STRONG);
    const noAbout = audit(STRONG, (s) => delete s.payloads.about);
    expect(status(noAbout, 'basics.verified')).toBe('not_checked');
    expect(noAbout.score).toBe(full.score);
  });

  test('when the profile record fails, its rules are not checked rather than failed', () => {
    const r = audit(STRONG, (s) => delete s.payloads.fullProfile);
    const profileRules = RULES.filter((x) => x.needs.includes('profile')).map((x) => x.id);
    for (const id of profileRules) expect(status(r, id)).toBe('not_checked');
    expect(r.score).toBe(100); // the rest still pass
    expect(r.level).toBe('strong'); // no bonus rule could be checked, so it can't stand out
  });

  test('nothing checkable gives no score', () => {
    const r = auditProfile(extractProfileFacts({ schema: 1, capturedAt: NOW, slug: 'x', profileId: null, payloads: {}, errors: {} }, NOW), NOW);
    expect(r.score).toBeNull();
    expect(r.level).toBeNull();
  });

  test('rules that do not apply are left out', () => {
    // No headline: the length and job-title rules have nothing to judge.
    const r = audit({ ...STRONG, headline: '' });
    expect(status(r, 'headline.present')).toBe('improve');
    expect(status(r, 'headline.length')).toBeUndefined();
    expect(status(r, 'headline.not_default')).toBeUndefined();
  });

  test('the headline rule catches "<title> at <company>" for a current role only', () => {
    expect(status(audit({ ...STRONG, headline: 'staff engineer at example corp' }), 'headline.not_default')).toBe('improve');
    expect(status(audit({ ...STRONG, headline: 'Senior Engineer at Sample Labs' }), 'headline.not_default')).toBe('pass');
  });

  test('a headline that asks for a job is a suggestion', () => {
    for (const h of ['Aspiring product manager', 'Seeking new opportunities in fintech', 'Marketing lead | Open to work', 'Looking for my next role'])
      expect(status(audit({ ...STRONG, headline: h }), 'headline.no_asks')).toBe('improve');
    expect(status(audit(STRONG), 'headline.no_asks')).toBe('pass');
  });

  test('a short headline is a suggestion; one near the 220 limit passes', () => {
    expect(status(audit({ ...STRONG, headline: 'Staff engineer · payments reliability' }), 'headline.length')).toBe('improve');
  });

  test('About needs a number in its opening lines, before "see more"', () => {
    const late = 'I build payment systems.\n\nI care about reliability.\n\nI mentor engineers.\n\nI cut checkout latency by 40%.';
    expect(status(audit({ ...STRONG, summary: late }), 'about.metrics_up_front')).toBe('improve');
    expect(status(audit(STRONG), 'about.metrics_up_front')).toBe('pass');
  });

  test('About paragraphs count even when the API has run them together', () => {
    const joined = 'I build payment systems that stay up on the busiest day of the year.I have led teams through two platform migrations. '.repeat(3);
    // The card's lines are used when it loaded; without it, "year.I" reads as a break.
    expect(status(audit({ ...STRONG, summary: joined, aboutCardLines: joined.split('.I ') }), 'about.paragraphs')).toBe('pass');
    expect(status(audit({ ...STRONG, summary: joined, featured: null }), 'about.paragraphs')).toBe('pass');
    expect(status(audit({ ...STRONG, summary: 'I build payment systems that stay up. '.repeat(10) }), 'about.paragraphs')).toBe('improve');
  });

  test('every role needs bullets and a company page', () => {
    const prose = { ...FILLED, title: 'Engineer', company: 'Side Gig', startYear: 2015, endYear: 2018, description: 'Built and ran the billing system for a small online store, from the first line of code to the on-call rota.' };
    const r = audit({ ...STRONG, positions: [...STRONG.positions!, prose] });
    expect(status(r, 'experience.bullets')).toBe('improve');
    expect(status(r, 'experience.company_pages')).toBe('improve');
    expect(finding(r, 'experience.bullets')?.detail).toBe('2 of 3 roles with a description use bullet points. To do: Engineer.');
    expect(finding(r, 'experience.company_pages')?.detail).toBe('2 of 3 roles link to a company page, which shows its logo. To do: Side Gig.');
  });

  test('a filled-out role has a description, location, employment type and start date', () => {
    const bare = { title: 'Analyst', company: 'Example Corp', companyId: 1, startYear: 2012, endYear: 2014, description: bullets('Built the weekly sales report.', 'Ran it.') };
    const r = audit({ ...STRONG, positions: [...STRONG.positions!, bare] });
    expect(status(r, 'experience.descriptions')).toBe('improve');
    expect(finding(r, 'experience.descriptions')?.detail).toBe('2 of 3 roles are filled out. To do: Analyst (a short description, no location, no employment type).');
    expect(finding(r, 'experience.descriptions')?.tip).toContain('location, employment type and start date');
    expect(status(audit({ ...STRONG, positions: [{ ...STRONG.positions![0]!, employmentType: undefined }] }), 'experience.descriptions')).toBe('improve');
  });

  test('the every-role rules give partial credit for the share of roles that pass', () => {
    const roles = Array.from({ length: 15 }, (_, i) => ({ ...role(`Role ${i}`, 2025 - i), ...(i ? {} : { endYear: undefined }) }));
    const full = audit({ ...STRONG, positions: roles });
    expect(full.score).toBe(100);
    // 5 of 15 roles without a location: the rule earns 10/15 of its weight.
    const thin = audit({ ...STRONG, positions: roles.map((p, i) => (i < 10 ? p : { ...p, location: undefined })) });
    const f = finding(thin, 'experience.descriptions')!;
    expect(f.status).toBe('improve');
    expect(f.credit).toBeCloseTo(2 / 3);
    expect(f.detail).toStartWith('10 of 15 roles are filled out. To do: Role 10 (no location), Role 11 (no location)');
    const total = thin.findings.filter((x) => !x.bonus && x.status !== 'not_checked').reduce((n, x) => n + x.weight, 0);
    expect(thin.score).toBe(Math.round((100 * (total - f.weight / 3)) / total));
    expect(thin.score).toBeLessThan(100);
    // A rule with no passing role earns nothing.
    const none = audit({ ...STRONG, positions: roles.map((p) => ({ ...p, companyId: undefined })) });
    expect(finding(none, 'experience.company_pages')?.credit).toBe(0);
  });

  test('skills count the full total, not the subset in the payload', () => {
    expect(status(audit({ ...STRONG, skills: 20, skillsTotal: 34 }), 'skills.count')).toBe('pass');
    expect(status(audit({ ...STRONG, skills: 20, skillsTotal: 25 }), 'skills.count')).toBe('improve');
  });

  test('the recommendations bonus needs 2 recommendations, or endorsements on 5 skills', () => {
    expect(status(audit({ ...STRONG, recommendations: 0, endorsements: [] }), 'extras.recommendations')).toBe('improve');
    expect(status(audit({ ...STRONG, recommendations: 1, endorsements: [9, 3, 1, 1] }), 'extras.recommendations')).toBe('improve');
    expect(status(audit({ ...STRONG, recommendations: 0, endorsements: [1, 1, 1, 1, 1] }), 'extras.recommendations')).toBe('pass');
    expect(status(audit({ ...STRONG, recommendations: 2, endorsements: [] }), 'extras.recommendations')).toBe('pass');
    expect(finding(audit({ ...STRONG, recommendations: 1, endorsements: [4, 0, 2] }), 'extras.recommendations')?.detail).toBe(
      'You have 1 recommendation and endorsements on 2 skills.',
    );
    expect(status(audit({ ...STRONG, recommendations: null }), 'extras.recommendations')).toBe('not_checked');
    expect(status(audit({ ...STRONG, endorsements: null }), 'extras.recommendations')).toBe('not_checked');
  });

  test('no Featured section and no role media keeps a strong profile from standing out', () => {
    const r = audit({ ...STRONG, featured: false, positions: STRONG.positions!.map((p) => ({ ...p, media: 0 })) });
    expect(status(r, 'extras.featured')).toBe('improve');
    expect(r.level).toBe('strong');
  });

  test('media on a recent role counts toward Featured; on an old one it does not', () => {
    const r = audit({ ...STRONG, featured: false });
    expect(status(r, 'extras.featured')).toBe('pass');
    expect(finding(r, 'extras.featured')?.detail).toContain('Staff Engineer');
    const old = { ...role('Analyst', 2008), media: 3 };
    const roles = [role('Lead', 2024), role('Engineer', 2020), role('Developer', 2016), old];
    expect(status(audit({ ...STRONG, featured: false, positions: roles }), 'extras.featured')).toBe('improve');
    expect(status(audit({ ...STRONG, featured: false, positions: roles.slice(1) }), 'extras.featured')).toBe('pass');
  });

  test('a website in contact info or a custom button passes the website bonus', () => {
    const none = { ...STRONG, contactFields: ['Email'], customButton: null };
    expect(status(audit(none), 'extras.website')).toBe('improve');
    expect(status(audit({ ...none, contactFields: ['Website'] }), 'extras.website')).toBe('pass');
    const button = audit({ ...none, customButton: 'View my portfolio' });
    expect(status(button, 'extras.website')).toBe('pass');
    expect(finding(button, 'extras.website')?.detail).toContain('"View my portfolio"');
    expect(status(audit({ ...STRONG, contactFields: null }), 'extras.website')).toBe('not_checked');
    expect(status(audit({ ...STRONG, topCard: false }), 'extras.website')).toBe('not_checked');
  });

  test('skills back up the headline: terms no skill covers are listed', () => {
    const r = audit({ ...STRONG, headline: 'Product designer | Fintech | Design systems · Figma' });
    expect(status(r, 'skills.headline')).toBe('improve');
    expect(finding(r, 'skills.headline')?.detail).toBe('Your headline mentions "Product designer", "Fintech", "Design systems", "Figma", but no skill or certification does.');
    expect(status(audit({ ...STRONG, headline: 'Kafka · Postgres' }), 'skills.headline')).toBe('pass');
    // A headline that is one sentence names no terms, so there is nothing to match.
    expect(status(audit({ ...STRONG, headline: 'I help fintech teams ship checkout that never goes down' }), 'skills.headline')).toBeUndefined();
  });

  test('the headline rule waits for the full skills list', () => {
    // The full profile names 20 of 34 skills; without the skills list the rest are unknown.
    const r = audit(STRONG, (s) => delete s.payloads.skills);
    expect(status(r, 'skills.headline')).toBe('not_checked');
    expect(status(audit({ ...STRONG, skills: 7, skillsTotal: undefined }, (s) => delete s.payloads.skills), 'skills.headline')).toBe('pass');
  });

  test('activity must be within 30 days; comments and reactions count', () => {
    expect(status(audit({ ...STRONG, postTimes: [NOW - 45 * DAY] }), 'activity.recent')).toBe('improve');
    expect(status(audit({ ...STRONG, postTimes: [], commentTimes: [NOW - 3 * DAY] }), 'activity.recent')).toBe('pass');
    expect(status(audit({ ...STRONG, postTimes: [NOW - 45 * DAY], commentTimes: [NOW - 60 * DAY], reactedPostTimes: [NOW - 5 * DAY] }), 'activity.recent')).toBe('pass');
    expect(status(audit({ ...STRONG, postTimes: [], commentTimes: [], reactedPostTimes: [] }), 'activity.recent')).toBe('improve');
  });

  test('a failed comments lookup leaves activity not checked', () => {
    const r = audit({ ...STRONG, postTimes: [NOW - 45 * DAY] }, (s) => (s.errors.recentCommentIds = 'HTTP 429'));
    expect(status(r, 'activity.recent')).toBe('not_checked');
  });

  test('roles past the first 10 companies are checked too', () => {
    const old = { title: 'Junior Analyst', company: 'Old Co', startYear: 2008, endYear: 2010 };
    const r = audit({ ...STRONG, olderPositions: [old] });
    expect(status(r, 'experience.descriptions')).toBe('improve');
    expect(r.findings.find((f) => f.id === 'experience.descriptions')?.detail).toContain('Junior Analyst');
  });

  test('About lines come from the card when the API text lost its breaks', () => {
    const flat = 'I build payment systems. I lead teams. I mentor engineers. I care about reliability. I cut latency by 40%.';
    const lines = ['I build payment systems.', 'I lead teams.', 'I mentor engineers.', 'I care about reliability.', 'I cut latency by 40%.'];
    // Flat text: the number sits in the opening 300 characters, so it passes either way;
    // with the card's lines it's on line 5, past the first three.
    expect(status(audit({ ...STRONG, summary: flat, aboutCardLines: lines }), 'about.metrics_up_front')).toBe('improve');
  });

  test('no profile photo caps the level at good, whatever the score', () => {
    const r = audit({ ...STRONG, photoUploadedAt: null });
    expect(status(r, 'photo.present')).toBe('improve');
    expect(r.score).toBeGreaterThanOrEqual(90);
    expect(r.level).toBe('good');
    expect(r.capped.map((f) => f.id)).toEqual(['photo.present']);
    expect(audit(STRONG).capped).toEqual([]);
  });

  test('a photo hidden from this viewer still counts; an unknown one caps nothing', () => {
    const hidden = audit({ ...STRONG, photoHidden: true });
    expect(status(hidden, 'photo.present')).toBe('pass');
    expect(hidden.level).toBe('standout');
    // Without the About dialog, a missing photo can't be confirmed.
    const unknown = audit({ ...STRONG, photoUploadedAt: null }, (s) => delete s.payloads.about);
    expect(status(unknown, 'photo.present')).toBe('not_checked');
    expect(unknown.capped).toEqual([]);
  });

  test('a visible photo passes even when the About dialog did not load', () => {
    expect(status(audit(STRONG, (s) => delete s.payloads.about), 'photo.present')).toBe('pass');
  });

  test('an About dialog in another language is not checked, not "no verifications"', () => {
    const r = audit(STRONG, (s) => (s.payloads.about = '0:["$","p",null,{"children":["Historique du compte"]}]'));
    expect(status(r, 'basics.verified')).toBe('not_checked');
  });

  test('several roles at one company are all judged', () => {
    const promoted = [role('Lead', 2024), role('Senior', 2021), role('Engineer', 2018)];
    const r = audit({ ...STRONG, positions: [{ ...promoted[0]!, endYear: undefined }, ...promoted.slice(1)] });
    expect(finding(r, 'experience.descriptions')?.detail).toStartWith('All 3 roles');
  });

  test('the every-role rules wait for every role', () => {
    const roleRules = ['experience.descriptions', 'experience.bullets', 'experience.company_pages'];
    // A company with more roles than it lists, a list with fewer companies than it says, or no list at all.
    for (const r of [
      audit({ ...STRONG, unlistedRoles: 2 }),
      audit({ ...STRONG, groupsTotal: 12 }),
      audit(STRONG, (s) => delete s.payloads.positionGroups),
    ]) {
      for (const id of roleRules) expect(status(r, id)).toBe('not_checked');
      expect(status(r, 'experience.results')).toBe('pass'); // a pass stands on the roles that loaded
      expect(status(r, 'experience.present')).toBe('pass');
      expect(r.score).toBe(100);
    }
  });

  test('no numbers in a partial role list is not checked', () => {
    const plain = STRONG.positions!.map((p) => ({ ...p, description: bullets('Owned the payments platform end to end.', 'Ran the on-call rota.') }));
    expect(status(audit({ ...STRONG, positions: plain }), 'experience.results')).toBe('improve');
    expect(status(audit({ ...STRONG, positions: plain, groupsTotal: 12 }), 'experience.results')).toBe('not_checked');
  });

  test('an old photo is a suggestion', () => {
    expect(status(audit({ ...STRONG, photoUploadedAt: NOW - 6 * 365 * DAY }), 'photo.recent')).toBe('improve');
  });
});

describe('headline terms', () => {
  test.each([
    ['Staff engineer · payments reliability · Kafka, Go, Postgres', ['Staff engineer', 'payments reliability', 'Kafka', 'Postgres']],
    ['Product Manager | B2B SaaS | AI & ML', ['Product Manager', 'B2B SaaS', 'AI', 'ML']],
    ['Head of Growth at Example Corp', ['Head of Growth', 'Example Corp']],
    ['Designer @ Sample Labs / UX/UI', ['Designer', 'Sample Labs', 'UX', 'UI']],
    // Results (a number) and sentences (four or more topic words) aren't terms.
    ['99.99% uptime through 3 Black Fridays | Grew revenue 40% | Go', []],
    ['I help fintech teams ship checkout that never goes down', []],
    ['C++ and C# developer — embedded systems', ['C++ and C# developer', 'embedded systems']],
    ['Kafka · kafka · KAFKA', ['Kafka']],
    ['Backend: Kafka, Go, Postgres, Redis, AWS', ['Backend', 'Kafka', 'Postgres', 'Redis', 'AWS']],
    // A part written as a sentence is skipped whole, commas and all; so are web addresses.
    ['Job search coach | I help professionals bounce back fast, land better jobs, and earn more | example.com', ['Job search coach']],
    ['I’m a designer, writer and illustrator', []],
    ['', []],
  ])('headlineTerms(%p)', (headline, terms) => {
    expect(headlineTerms(headline)).toEqual(terms);
  });

  test('skills cover a term when each of its topic words is in a skill, by stem or prefix', () => {
    const skills = ['Software Engineering', 'PostgreSQL', 'Payments'];
    expect(termsWithoutSkills('Staff engineer · Postgres · payment reliability · Kafka', skills)).toEqual(['payment reliability', 'Kafka']);
    expect(termsWithoutSkills('Design systems', ['Distributed Systems'])).toEqual(['Design systems']);
    expect(termsWithoutSkills('Design systems', ['Distributed Systems', 'Product Design'])).toEqual([]);
  });

  test('acronyms, whole names inside a term, and company initials', () => {
    const headline = 'QA lead | Ohio CPA | PMP | Saved $2M at ACME | Found a $100M Contract Issue at DCAA | SDET';
    const names = ['Quality Assurance', 'CPA', 'PMP'];
    expect(headlineTerms(headline)).toEqual(['QA lead', 'Ohio CPA', 'PMP', 'ACME', 'DCAA', 'SDET']);
    expect(termsWithoutSkills(headline, names, ['Acme', 'Defense Contract Audit Agency'])).toEqual(['SDET']);
  });

  test('short stems need an exact match, and company names are left out', () => {
    expect(termsWithoutSkills('Art director · Sample Labs', ['Artificial Intelligence'], ['Sample Labs'])).toEqual(['Art director']);
  });
});

test('rule ids are unique', () => {
  const ids = RULES.map((r) => r.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test.each([
  ['jordan-sample-0a1b2c', true],
  ['jordan-sample-123456789', true],
  ['jordan-sample', false],
  ['jordan-sample-2024', false],
  ['the-decade', false],
])('looksAutoSlug(%s) = %p', (slug, auto) => {
  expect(looksAutoSlug(slug)).toBe(auto);
});
