import { describe, expect, test } from 'bun:test';
import { captureProfile, commentIds, contactLabels, estimateJoinedAt, parseFeatured, parseTopCard, extractProfileFacts, memberIdFromProfileId, parseAbout, positionPagesComplete, profileIdInFullProfile, parseCountText, parseMutual, postTimestampMs, rscTexts } from '../src/linkedin';
import { fakeSnapshot, postIdAt, profileIdFor } from './fixtures';

const NOW = Date.UTC(2026, 10, 17);

describe('ids', () => {
  test('member ID round-trips through a profile ID', () => {
    for (const id of [1, 251_749_025, 810_000_000, 4_000_000_000]) {
      expect(memberIdFromProfileId(profileIdFor(id))).toBe(id);
    }
  });

  test('rejects junk profile IDs', () => {
    expect(memberIdFromProfileId('')).toBeNull();
    expect(memberIdFromProfileId('not an id!')).toBeNull();
    expect(memberIdFromProfileId('ACoAA')).toBeNull();
  });

  test('post IDs encode their creation time', () => {
    const t = Date.UTC(2026, 10, 14, 18, 11, 59, 974);
    expect(postTimestampMs(postIdAt(t))).toBe(t);
  });
});

test('estimateJoinedAt interpolates between calibration points', () => {
  expect(new Date(estimateJoinedAt(251_749_025, NOW)!).toISOString().slice(0, 7)).toBe('2013-05');
  expect(estimateJoinedAt(1, NOW)).toBe(Date.UTC(2003, 4, 5)); // member 1 = launch
  expect(estimateJoinedAt(9_000_000_000, NOW)).toBeLessThan(NOW); // never in the future
});

describe('rsc', () => {
  test('rscTexts skips references and decodes escapes', () => {
    const s = '0:["$","p",null,{"children":["$L1"]}]\n1:["$","p",null,{"children":["Alex doesn\\u2019t have any"]}]';
    expect(rscTexts(s)).toEqual(['Alex doesn’t have any']);
  });

  test('parseCountText', () => {
    expect(parseCountText('500+ connections', 'connections')).toEqual({ count: 500, capped: true });
    expect(parseCountText('1 connection', 'connections')).toEqual({ count: 1, capped: false });
    expect(parseCountText('40,830,057 followers', 'followers')).toEqual({ count: 40_830_057, capped: false });
    expect(parseCountText('no numbers here', 'followers')).toBeNull();
  });

  test('parseAbout reads join date and verifications', () => {
    const s = fakeSnapshot({ joinedAt: Date.UTC(2013, 4, 15), verifications: [['Identity', 'Verified by LinkedIn in April 2026']] });
    const a = parseAbout(s.payloads.about!)!;
    expect(new Date(a.joinedAt!).toISOString().slice(0, 7)).toBe('2013-05');
    expect(a.verifications).toEqual(['Identity: Verified by LinkedIn in April 2026']);
    expect(parseAbout(fakeSnapshot().payloads.about!)!.verifications).toEqual([]);
    // A verification can be a label alone; an empty list is a layout we don't know.
    const v = (items: string[]) => parseAbout(`0:${JSON.stringify(['$', 'p', null, { children: ['x'] }])}\n` + ['Joined LinkedIn', 'May 2015', 'Verifications', ...items, 'Learn more about verifications'].map((t, i) => `${i + 1}:${JSON.stringify(['$', 'p', null, { children: [t] }])}`).join('\n'));
    expect(v(['Identity'])!.verifications).toEqual(['Identity']);
    expect(v(['Workplace', 'Verified using work email in May 2026', 'Identity'])!.verifications).toEqual(['Workplace: Verified using work email in May 2026', 'Identity']);
    expect(v([])).toBeNull();
    // Text that isn't a verification doesn't count; a list of only that is unknown.
    expect(v(['Verify now'])).toBeNull();
    expect(v(['Verified by LinkedIn in April 2026'])).toBeNull();
    expect(v(['Verified by LinkedIn in April 2026', 'Verified using work email in May 2026'])).toBeNull();
    // A row and the "no verifications" line together contradict each other.
    expect(v(['Identity', 'Jordan doesn’t have any verifications yet.'])).toBeNull();
    expect(v(['Get verified to build trust.', 'Jordan doesn’t have any verifications yet.'])!.verifications).toEqual([]);
    // Without "Learn more" the list's end is unknown.
    expect(parseAbout(['Joined LinkedIn', 'May 2015', 'Verifications', 'Identity', 'Close'].map((t, i) => `${i}:${JSON.stringify(['$', 'p', null, { children: [t] }])}`).join('\n'))).toBeNull();
    // Without its English headings the dialog is unknown, not empty.
    expect(parseAbout('0:["$","p",null,{"children":["Historique du compte"]}]')).toBeNull();
  });

  test('mutual connections text', () => {
    expect(parseMutual('Avery and Quinn are mutual connections')).toBe(2);
    expect(parseMutual('Sam, Lee, and 12 other mutual connections')).toBe(14);
    expect(parseMutual('are mutual connections')).toBeNull();
  });
});

describe('extractProfileFacts', () => {
  test('extracts identity, history, counts, and activity', () => {
    const f = extractProfileFacts(fakeSnapshot({ memberId: 700_000_123, postTimes: [Date.UTC(2026, 9, 1), Date.UTC(2026, 5, 1)] }), NOW);
    expect(f.memberId).toBe(700_000_123);
    expect(f.slug).toBe('jordan-sample-0a1b2c');
    expect(f.geoName).toBe('Springfield, United States');
    expect(f.industry).toBe('Software Development');
    expect(f.positions).toEqual([
      { title: 'Software Engineer', company: 'Example Corp', companyId: null, description: null, location: null, employmentType: null, start: { year: 2018, month: 1 }, end: null, media: 0 },
    ]);
    expect(f.photo).toEqual({ present: true, uploadedAt: 1_600_000_000_000 });
    expect(f.background).toEqual({ present: false, uploadedAt: null });
    expect(f.connections).toEqual({ count: 500, capped: true });
    expect(f.followers).toBe(300);
    expect(f.joined?.source).toBe('about');
    expect(f.activity).toEqual({ postCount: 2, newestAt: Date.UTC(2026, 9, 1), oldestAt: Date.UTC(2026, 5, 1), newestCommentAt: null, newestReactedPostAt: null });
  });

  test('reads role descriptions, the banner, and optional sections', () => {
    const f = extractProfileFacts(
      fakeSnapshot({
        positions: [{ title: 'Engineer', company: 'Example Corp', startYear: 2020, companyId: 42, description: 'Led the billing rewrite.' }],
        backgroundUploadedAt: 1_700_000_000_000,
        certifications: 2,
      }),
      NOW,
    );
    expect(f.positions[0]).toMatchObject({ companyId: 42, description: 'Led the billing rewrite.' });
    expect(f.background).toEqual({ present: true, uploadedAt: 1_700_000_000_000 });
    expect(f.sections).toEqual({ certifications: 2, projects: 0, volunteering: 0, honors: 0, organizations: 0, languages: 0, courses: 0, publications: 0 });
  });

  test('reads Featured, received recommendations and endorsements from the profile cards', () => {
    const f = extractProfileFacts(fakeSnapshot({ featured: true, recommendations: 2, endorsements: [6, 2, 1] }), NOW);
    expect(f).toMatchObject({ featured: { items: 1, types: { Article: 1 } }, recommendationsReceived: 2, endorsements: 9, endorsedSkills: 3 });
    const none = extractProfileFacts(fakeSnapshot({ featured: null, recommendations: null, endorsements: null }), NOW);
    expect(none).toMatchObject({ featured: null, recommendationsReceived: null, endorsements: null, endorsedSkills: null });
  });

  test('takes every role from the paged Experience list, past the first 10 companies', () => {
    const f = extractProfileFacts(fakeSnapshot({ olderPositions: [{ title: 'Analyst', company: 'Old Co', startYear: 2008, endYear: 2010 }] }), NOW);
    expect(f.positions.map((p) => p.title)).toEqual(['Software Engineer', 'Analyst']);
  });

  test('reads About lines from the card, keeping blank lines between paragraphs', () => {
    const f = extractProfileFacts(fakeSnapshot({ summary: 'One.Two.', aboutCardLines: ['One.', '', 'Two.'] }), NOW);
    expect(f.summaryLines).toEqual(['One.', '', 'Two.']);
    // Long sections send lines after the first as later rows.
    const lines = ['First line.', 'Second line, 40% faster.', '', 'Third line.'];
    const deferred = extractProfileFacts(fakeSnapshot({ summary: lines.join(''), aboutCardLines: lines, aboutCardDeferred: true }), NOW);
    expect(deferred.summaryLines).toEqual(lines);
    // Lines that hold only part of the text aren't used, so the rules guess the breaks instead.
    expect(extractProfileFacts(fakeSnapshot({ summary: lines.join(''), aboutCardLines: lines.slice(0, 1) }), NOW).summaryLines).toBeNull();
    // When the API text keeps its breaks, it's used as is.
    expect(extractProfileFacts(fakeSnapshot({ summary: 'One.\nTwo.' }), NOW).summaryLines).toEqual(['One.', 'Two.']);
  });

  test('parseFeatured counts labelled items and featured posts, at least one when the heading shows', () => {
    const post = (id: string) => `9:{"urn":"urn:li:activity:${id}"}`;
    const card = ['0:["$","p",null,{"children":["About"]}]', '1:["$","p",null,{"children":["Featured"]}]', '2:["$","p",null,{"children":["Post"]}]', post('7000000000000000001'), post('7000000000000000002')].join('\n');
    expect(parseFeatured(card)).toEqual({ items: 2, types: { Post: 1 } });
    expect(parseFeatured('1:["$","p",null,{"children":["Featured"]}]')).toEqual({ items: 1, types: {} });
    expect(parseFeatured('0:["$","p",null,{"children":["About"]}]')).toEqual({ items: 0, types: {} });
  });

  test('contactLabels keeps the labels and drops the values', () => {
    const rsc = ['Jordan’s profile', 'linkedin.com/in/jordan', 'Website', 'jordan.example', 'Email', 'jordan@example.com'].map((t, i) => `${i}:["$","p",null,{"children":["${t}"]}]`).join('\n');
    expect(contactLabels(rsc)).toEqual(['Website', 'Email']);
  });

  test('parseTopCard finds the custom button and Open to Work', () => {
    expect(parseTopCard('<a href="x"><span><span>View my newsletter</span></span></a><p>Open to work · Recruiters only</p>')).toEqual({ customButton: 'View my newsletter', openToWork: true });
    // The "Open to" menu lists "Open to work" as an option; that alone isn't the status.
    expect(parseTopCard('<button>Open to work</button>')).toEqual({ customButton: null, openToWork: false });
  });

  test('commentIds reads comment IDs, not the posts they belong to', () => {
    expect(commentIds('urn:li:comment:(activity:7000000000000000001,7000000000000000002) urn:li:activity:7000000000000000003')).toEqual(['7000000000000000002']);
  });

  test('skips Position entities that are bare references', () => {
    const snap = fakeSnapshot();
    const inc = (snap.payloads.fullProfile as { included: Record<string, unknown>[] }).included;
    inc.push({ $type: 'com.linkedin.voyager.dash.identity.profile.Position', entityUrn: `urn:li:fsd_profilePosition:(${snap.profileId},99)` });
    expect(extractProfileFacts(snap, NOW).positions.map((p) => p.title)).toEqual(['Software Engineer']);
  });

  test('counts every skill from the collection total, not just the ones in the payload', () => {
    expect(extractProfileFacts(fakeSnapshot({ skills: 20, skillsTotal: 39 }), NOW).skillCount).toBe(39);
    expect(extractProfileFacts(fakeSnapshot({ skills: 4 }), NOW).skillCount).toBe(4);
  });

  test('falls back to a member-ID join estimate without the About payload', () => {
    const f = extractProfileFacts(fakeSnapshot({ memberId: 251_749_025, joinedAt: null }), NOW);
    expect(f.joined?.source).toBe('memberId');
    expect(f.about).toBeNull();
  });

  test('survives a snapshot where every request failed', () => {
    const f = extractProfileFacts({ schema: 1, capturedAt: NOW, slug: 'x', profileId: null, payloads: {}, errors: { fullProfile: 'HTTP 500' } }, NOW);
    expect(f.memberId).toBeNull();
    expect(f.profileLoaded).toBe(false);
    expect(f.positions).toEqual([]);
  });

  test('malformed nested payloads parse to empty facts instead of throwing', () => {
    for (const payloads of [
      { resolve: { included: 'x' }, fullProfile: { included: {} } },
      { resolve: { included: [{ entityUrn: 123 }] }, fullProfile: { included: [null, 7, { $type: 'x.identity.profile.Profile', entityUrn: 5, firstName: {} }] } },
    ]) {
      const f = extractProfileFacts({ schema: 1, capturedAt: NOW, slug: 'x', profileId: null, payloads: payloads as any, errors: {} }, NOW);
      expect(f.memberId).toBeNull();
      expect(f.firstName).toBeNull();
    }
  });

  test('uses the requested profile when the payload bundles other people first', () => {
    const f = extractProfileFacts(fakeSnapshot({ strangers: 3 }), NOW);
    expect(f.firstName).toBe('Jordan');
    expect(f.positions.map((p) => p.company)).toEqual(['Example Corp']);
  });
});

test('captureProfile makes the expected requests and assembles a snapshot', async () => {
  const fixture = fakeSnapshot();
  const calls: string[] = [];
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url.split('?')[0]}`);
    const p = fixture.payloads;
    const json = (b: unknown) => new Response(JSON.stringify(b));
    if (url.includes('graphql')) return json(p.resolve);
    if (url.includes('dash/profiles')) return json(p.fullProfile);
    if (url.includes('followingStates')) return json(p.followingState);
    if (url.includes('ProfileVerificationDetailsDialog')) return new Response(p.about);
    if (url.includes('profileCardsActivity')) return new Response(p.activity);
    if (url.includes('profileCardsAboveActivity')) return new Response(p.aboveActivityCard);
    if (url.includes('profilePositionGroups')) return json(p.positionGroups![0]);
    if (url.includes('profileSkills')) return json(p.skills);
    if (url.includes('pagers.profile.details.skills')) return new Response(p.skillsDetails);
    if (url.includes('dash/recommendations')) return json(p.recommendations);
    if (url.includes('ProfileContactDetailsOverlay')) return new Response('0:["$","p",null,{"children":["Website"]}]\n1:["$","p",null,{"children":["jordan.example"]}]');
    // The posts are stale, so the capture looks at comments; a recent one there stops it before reactions.
    if (url.includes('/recent-activity/comments/')) return new Response(`<code>urn:li:comment:(activity:7000000000000000000,${postIdAt(Date.now() - 86_400_000)})</code>`);
    if (url.startsWith('/in/'))
      return new Response(
        // Real markup splits the number from the word.
        '<p class="a">300 followers</p><span>·</span><p class="b">500+</p></div><a href="#"><p class="c">connections</p>',
      );
    return new Response('nope', { status: 404 });
  }) as typeof fetch;

  const snap = await captureProfile('jordan-sample-0a1b2c', { fetch: fakeFetch, csrf: 'ajax:test', pauseMs: 0 });
  expect(snap.errors).toEqual({});
  expect(snap.profileId).toBe(fixture.profileId);
  expect(snap.payloads.profilePageCounts).toEqual(['300 followers', '500+ connections']);
  expect(calls).toHaveLength(13);
  expect(snap.payloads.contactFields).toEqual(['Website']);
  expect(snap.payloads.profilePageTopCard).toEqual({ customButton: null, openToWork: false });
  expect(calls.some((c) => c.includes('/recent-activity/reactions/'))).toBe(false);
  const f = extractProfileFacts(snap, NOW);
  expect(f.memberId).toBe(700_000_001);
  expect(f.activity?.newestCommentAt).toBeGreaterThan(Date.now() - 2 * 86_400_000);
});

test('captureProfile finds the profile ID without resolve, and pages Experience by what each page returned', async () => {
  const fixture = fakeSnapshot();
  const group = (g: number) => `urn:li:fsd_profilePositionGroup:(x,${g})`;
  const starts: number[] = [];
  const fakeFetch = (async (url: string) => {
    const json = (b: unknown) => new Response(JSON.stringify(b));
    if (url.includes('dash/profiles')) return json(fixture.payloads.fullProfile);
    if (url.includes('profilePositionGroups')) {
      // LinkedIn returns 20 of the 50 asked for, of 45 in all.
      const start = Number(/start=(\d+)/.exec(url)![1]);
      starts.push(start);
      const n = Math.min(20, 45 - start);
      return json({ data: { paging: { start, count: 50, total: 45 }, '*elements': Array.from({ length: n }, (_, i) => group(start + i)) }, included: [] });
    }
    return new Response('nope', { status: 404 });
  }) as typeof fetch;
  const snap = await captureProfile('jordan-sample-0a1b2c', { fetch: fakeFetch, csrf: 'ajax:test', pauseMs: 0, includeActivity: false });
  expect(snap.errors.resolve).toBeTruthy();
  expect(snap.profileId).toBe(fixture.profileId);
  expect(starts).toEqual([0, 20, 40]);
});

describe('Experience completeness', () => {
  const pages = (s: ReturnType<typeof fakeSnapshot>) => s.payloads.positionGroups as { data: { paging: { total: number } }; included: Record<string, unknown>[] }[];

  test('a bare reference ahead of the full role keeps the role', () => {
    const s = fakeSnapshot();
    const role = pages(s)[0]!.included.find((e) => String(e.$type).endsWith('.Position'))!;
    pages(s).unshift({ data: { paging: { total: 1 } }, included: [{ $type: role.$type, entityUrn: role.entityUrn }] });
    const f = extractProfileFacts(s, NOW);
    expect(f.positions).toHaveLength(1);
    expect(f.positionsComplete).toBe(true);
  });

  test('a listed role that came through only as a bare reference leaves the list incomplete', () => {
    const s = fakeSnapshot();
    const page = pages(s)[0]!;
    page.included = page.included.map((e) => (String(e.$type).endsWith('.Position') ? { $type: e.$type, entityUrn: e.entityUrn } : e));
    expect(positionPagesComplete(pages(s))).toBe(false);
  });

  test('a role listed twice counts once', () => {
    const s = fakeSnapshot();
    const roles = pages(s)[0]!.included.find((e) => String(e.entityUrn).includes('roles0')) as { '*elements': string[]; paging: { total: number } };
    roles['*elements'] = [roles['*elements'][0]!, roles['*elements'][0]!];
    roles.paging.total = 2;
    expect(positionPagesComplete(pages(s))).toBe(false);
  });

  test('a partial role list keeps the full profile roles too, so the current role stays', () => {
    const s = fakeSnapshot({
      positions: [{ title: 'Lead', company: 'Now Co', startYear: 2024 }],
      olderPositions: ['A', 'B', 'C'].map((t, i) => ({ title: t, company: `Old ${t}`, startYear: 2010 + i, endYear: 2011 + i })),
      groupsTotal: 9,
    });
    // The pages hold only the older companies; the full profile holds the current one.
    const page = pages(s)[0]!;
    page.included = page.included.filter((e) => !JSON.stringify(e).includes('Now Co') && !String(e.entityUrn).endsWith(',0)'));
    const f = extractProfileFacts(s, NOW);
    expect(f.positionsComplete).toBe(false);
    expect(f.positions.map((p) => p.title).sort()).toEqual(['A', 'B', 'C', 'Lead']);
  });

  test('a total that grows on a later page counts', () => {
    const s = fakeSnapshot();
    expect(positionPagesComplete([...pages(s), { data: { paging: { total: 2 } }, included: [] }])).toBe(false);
  });
});

test('profileIdInFullProfile matches the slug in any case, or takes the only profile', () => {
  const s = fakeSnapshot({ slug: 'jordan-sample' });
  expect(profileIdInFullProfile(s.payloads.fullProfile, 'Jordan-Sample')).toBe(s.profileId);
  expect(profileIdInFullProfile(s.payloads.fullProfile, 'old-slug')).toBe(s.profileId);
  expect(profileIdInFullProfile(fakeSnapshot({ strangers: 2 }).payloads.fullProfile, 'old-slug')).toBeNull();
  // A stray "%" doesn't throw.
  expect(profileIdInFullProfile(s.payloads.fullProfile, 'jordan-%')).toBe(s.profileId);
});
