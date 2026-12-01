// The Audit and Career tabs build HTML from LinkedIn text: check they escape
// it, and that the Career tab copes with records that have little to draw.
import { describe, expect, test } from 'bun:test';
import { auditProfile } from '@profile-audit/core/audit';
import { describeCareer } from '@profile-audit/core/career';
import { extractProfileFacts, type Position } from '@profile-audit/core/linkedin';
import { fakeSnapshot } from '@profile-audit/core/test/fixtures';
import type { AuditResult } from '../lib/audit/run';
import { renderCareer } from '../lib/panel/career';
import { renderAudit } from '../lib/panel/views';

const NOW = Date.UTC(2026, 10, 15);
const EVIL = '<img src=x onerror=alert(1)>';

function role(title: string, company: string, start: [number, number] | null, end: [number, number] | null, extra: Partial<Position> = {}): Position {
  const ym = (d: [number, number] | null) => (d ? { year: d[0], month: d[1] } : null);
  return { title, company, companyId: null, description: null, location: null, employmentType: 'Full-time', start: ym(start), end: ym(end), media: 0, ...extra };
}

describe('renderAudit', () => {
  const snap = fakeSnapshot({ capturedAt: NOW, headline: EVIL });
  const facts = extractProfileFacts(snap, NOW);
  const result = (over: Partial<AuditResult> = {}): AuditResult => ({
    slug: snap.slug,
    name: EVIL,
    headline: facts.headline,
    photoUrl: null,
    capturedAt: NOW,
    report: auditProfile(facts, NOW),
    errors: {},
    details: { roles: 1, roleMedia: 0, skills: 3, endorsements: null, endorsedSkills: null, recommendations: null, featured: null, contactFields: null, customButton: null, openToWork: null },
    career: null,
    ...over,
  });

  test('escapes the name, headline and finding text', () => {
    const html = renderAudit(result());
    expect(html).not.toContain(EVIL);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  test('shows the photo over the name avatar, https only', () => {
    expect(renderAudit(result({ photoUrl: 'https://media.example/p.jpg' }))).toContain('<img src="https://media.example/p.jpg"');
    expect(renderAudit(result({ photoUrl: 'javascript:alert(1)' }))).not.toContain('<img');
  });
});

test('renderAudit leads with a missing photo, which caps the level', () => {
  const facts = extractProfileFacts(fakeSnapshot({ capturedAt: NOW, photoUploadedAt: null }), NOW);
  const html = renderAudit({
    slug: 'x', name: 'Jordan', headline: null, photoUrl: null, capturedAt: NOW, report: auditProfile(facts, NOW), errors: {}, career: null,
    details: { roles: 1, roleMedia: 0, skills: 3, endorsements: null, endorsedSkills: null, recommendations: null, featured: null, contactFields: null, customButton: null, openToWork: null },
  });
  expect(html).toContain('Start with the profile photo: until then, the profile can');
});

describe('renderCareer', () => {
  test('escapes titles and companies everywhere, including chart text and labels', () => {
    const c = describeCareer({ joined: null, educations: [], positions: [role(EVIL, EVIL, [2015, 1], [2018, 6]), role('Lead', EVIL, [2018, 7], null)] }, NOW);
    const html = renderCareer(c, 360);
    expect(html).not.toContain(EVIL);
    expect(html).not.toContain('onerror=alert(1)>');
  });

  test('defines the shared SVG patterns once', () => {
    const c = describeCareer({ joined: null, educations: [], positions: [role('A', 'Co', [2015, 1], [2018, 6]), role('B', 'Co', [2018, 7], null)] }, NOW);
    const html = renderCareer(c, 360);
    expect(html.match(/id="hatch"/g)).toHaveLength(1);
    expect(html.match(/id="glow"/g)).toHaveLength(1);
  });

  test('schools only: draws the study, without "0 years" or tenure figures', () => {
    const c = describeCareer(
      { joined: null, positions: [], educations: [{ school: 'University of Manchester', degree: 'BSc', field: 'Computer Science', description: null, start: { year: 2023, month: 9 }, end: { year: 2027, month: 6 } }] },
      NOW,
    );
    const html = renderCareer(c, 360);
    expect(html).toContain('University of Manchester');
    expect(html).not.toContain('0 years');
    expect(html).not.toContain('Tenure');
  });

  test('says why a role is missing when its dates can\'t be drawn', () => {
    const c = describeCareer({ joined: null, educations: [], positions: [role('Incoming PM', 'Futura', [2027, 1], null)] }, NOW);
    expect(renderCareer(c, 360)).toContain('None of the roles in Experience has dates that can be drawn.');
  });

  test('nothing to chart: still shows the partial-read note and the schools the Record can list', () => {
    const c = describeCareer(
      { joined: null, positions: [], educations: [{ school: 'Graduation Only', degree: 'MA', field: null, description: null, start: null, end: { year: 2006 } }] },
      NOW,
    );
    const html = renderCareer(c, 360, true);
    expect(html).toContain('Experience only partly loaded');
    expect(html).toContain('Experience didn&#39;t fully load');
    expect(html).toContain('MA &#39;06');
  });

  test('wide characters count double, so a CJK company name leaves room for its duration', () => {
    const name = '株式会社サンプル東京オフィスデザインスタジオ Example';
    const c = describeCareer({ joined: null, educations: [], positions: [role('Designer', name, [2020, 1], [2020, 1])] }, NOW);
    const label = renderCareer(c, 300).match(/<text x="0\.0" y="14\.0" class="ink">([^<]*)<\/text>/)?.[1] ?? '';
    expect(label.endsWith('…')).toBe(true);
    expect([...label].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0) * 5.8).toBeLessThanOrEqual(264 - 2 * 5.8 - 12);
  });

  test('CJK characters past U+FFFF count double too', () => {
    const c = describeCareer({ joined: null, educations: [], positions: [role('Designer', '𠮷'.repeat(30), [2020, 1], [2020, 1])] }, NOW);
    const label = renderCareer(c, 300).match(/<text x="0\.0" y="14\.0" class="ink">([^<]*)<\/text>/)?.[1] ?? '';
    expect(label.endsWith('…')).toBe(true);
    expect([...label].length).toBeLessThan(25);
  });

  test('a partial Experience read says so', () => {
    const c = describeCareer({ joined: null, educations: [], positions: [role('A', 'Co', [2015, 1], null)] }, NOW);
    expect(renderCareer(c, 360, true)).toContain('Experience only partly loaded');
    expect(renderCareer(c, 360)).not.toContain('Experience only partly loaded');
  });
});
