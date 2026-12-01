// Synthetic LinkedIn payloads for tests. Same shapes as the real responses
// (see docs/linkedin-data-sources.md), but entirely made-up people.

import type { RawSnapshot } from '../src/linkedin/profile/snapshot';

export const DAY = 86_400_000;

/** A profile ID (`ACoAA…`) that encodes `memberId`, like LinkedIn's. */
export function profileIdFor(memberId: number): string {
  const b = new Uint8Array(20);
  b.set([0x00, 0x2a, 0x00, 0x00]);
  new DataView(b.buffer).setUint32(4, memberId);
  b.set([0x01, 0x0a, 0x5e, 0x11, 0x7a, 0x33, 0x90, 0x01, 0x42, 0x24, 0x77, 0x18], 8);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A post ID created at `ms`, like LinkedIn's activity IDs. */
export function postIdAt(ms: number): string {
  return ((BigInt(ms) << 22n) | 1234n).toString();
}

/**
 * About lines the way the cards above Activity render them: a <br> before every
 * line but the first. `deferred` sends every line after the first as a reference
 * to a later row, as LinkedIn does for long About sections.
 */
function rscLines(lines: string[], deferred = false): string {
  const rows = lines.map((t, i) => ['$', '$7', String(i), { children: [i ? ['$', 'br', null, {}] : null, t] }]);
  if (!deferred) return `40:${JSON.stringify(['$', 'p', null, { children: [rows] }])}`;
  const later = rows.slice(1).map((r, i) => `${(0x50 + i).toString(16)}:${JSON.stringify(r)}`);
  return [`40:${JSON.stringify(['$', 'p', null, { children: [[rows[0], ...rows.slice(1).map((_, i) => `$L${(0x50 + i).toString(16)}`)]] }])}`, ...later].join('\n');
}

/** Serialize text nodes the way an RSC flight stream does. */
function rsc(texts: string[]): string {
  return texts.map((t, i) => `${i.toString(16)}:${JSON.stringify(['$', 'p', null, { className: 'x', children: [t] }])}`).join('\n');
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthYear = (ms: number) => `${MONTHS[new Date(ms).getUTCMonth()]} ${new Date(ms).getUTCFullYear()}`;

export interface FakePosition {
  title: string;
  company: string;
  startYear: number;
  endYear?: number;
  companyId?: number;
  description?: string;
  location?: string;
  /** "Full-time", "Contract", … */
  employmentType?: string;
  /** Media items attached to the role. */
  media?: number;
}

export interface FakeProfile {
  memberId?: number;
  slug?: string;
  firstName?: string;
  lastName?: string;
  headline?: string;
  summary?: string | null;
  premium?: boolean;
  influencer?: boolean;
  photoUploadedAt?: number | null;
  /** The member has a photo this viewer can't see: none in the profile, but listed in the About dialog. */
  photoHidden?: boolean;
  positions?: FakePosition[];
  /** Older roles that only the paged Experience list returns, not the full profile. */
  olderPositions?: FakePosition[];
  /** Companies the Experience list says it has, when more than it returned (a truncated list). */
  groupsTotal?: number;
  /** Roles the first company says it has beyond those it lists (a truncated group). */
  unlistedRoles?: number;
  /** Upload time of a custom background banner; none by default. */
  backgroundUploadedAt?: number | null;
  certifications?: number;
  projects?: number;
  languages?: number;
  volunteering?: number;
  /** Unrelated profiles LinkedIn bundles in (recommenders, people also viewed), placed first. */
  strangers?: number;
  educations?: number;
  /** Skills included in the payload. */
  skills?: number;
  /** The skills collection's paging total, when the profile has more than the payload includes. */
  skillsTotal?: number;
  joinedAt?: number | null;
  verifications?: Array<[string, string]>;
  connections?: string | null;
  followers?: number | null;
  postTimes?: number[] | null;
  /** When the member last commented / reacted to posts from; set only when posts are stale, as the capture does. */
  commentTimes?: number[];
  reactedPostTimes?: number[];
  /** Whether the Featured card shows; null drops the cards-above-Activity payload. */
  featured?: boolean | null;
  /** About as the card renders it, line by line; defaults to the summary split on newlines. */
  aboutCardLines?: string[];
  /** Send every About line after the first as a later row, as LinkedIn does for long sections. */
  aboutCardDeferred?: boolean;
  /** Recommendations received; null drops the payload. */
  recommendations?: number | null;
  /** Endorsement count per skill in the skills details list; null drops the payload. */
  endorsements?: number[] | null;
  /** Skill names, first to last; the rest are "Skill <n>". */
  skillNames?: string[];
  /** Kinds of contact details shared ("Website", …); none by default, null drops the payload. */
  contactFields?: string[] | null;
  /** The top card's custom button; null by default. */
  customButton?: string | null;
  /** False drops the profile page's top card. */
  topCard?: boolean;
  capturedAt?: number;
}

export function fakeSnapshot(p: FakeProfile = {}): RawSnapshot {
  const memberId = p.memberId ?? 700_000_001;
  const profileId = profileIdFor(memberId);
  const slug = p.slug ?? 'jordan-sample-0a1b2c';
  const urn = `urn:li:fsd_profile:${profileId}`;
  const summaryText = p.summary === undefined ? 'I build reliable systems and mentor new engineers on my team.' : p.summary;
  const image = (segment: string) => ({
    displayImageReference: { vectorImage: { rootUrl: 'https://media.example/', artifacts: [{ fileIdentifyingUrlPathSegment: segment }] } },
  });
  const photo =
    p.photoUploadedAt === null || p.photoHidden ? undefined : image(`100_100/profile-displayphoto-shrink_100_100/0/${p.photoUploadedAt ?? 1_600_000_000_000}?e=1&t=x`);
  const positions = p.positions ?? [{ title: 'Software Engineer', company: 'Example Corp', startYear: 2018 }];
  const positionEntities = (x: FakePosition, i: number) => [
    {
      $type: 'com.linkedin.voyager.dash.identity.profile.Position',
      entityUrn: `urn:li:fsd_profilePosition:(${profileId},${i})`,
      title: x.title,
      companyName: x.company,
      ...(x.companyId ? { companyUrn: `urn:li:fsd_company:${x.companyId}` } : {}),
      ...(x.description ? { description: x.description } : {}),
      ...(x.location ? { locationName: x.location } : {}),
      ...(x.employmentType ? { employmentTypeUrn: `urn:li:fsd_employmentType:${x.employmentType}` } : {}),
      ...(x.media ? { '*profileTreasuryMediaPosition': `urn:li:collectionResponse:media${i}` } : {}),
      dateRange: { start: { year: x.startYear, month: 1 }, ...(x.endYear ? { end: { year: x.endYear, month: 1 } } : {}) },
    },
    ...(x.employmentType ? [{ $type: 'com.linkedin.voyager.dash.hiring.EmploymentType', entityUrn: `urn:li:fsd_employmentType:${x.employmentType}`, name: x.employmentType }] : []),
    ...(x.media ? [{ $type: 'com.linkedin.restli.common.CollectionResponse', entityUrn: `urn:li:collectionResponse:media${i}`, paging: { start: 0, count: 10, total: x.media } }] : []),
  ];
  const skillName = (i: number) => p.skillNames?.[i] ?? `Skill ${i}`;
  const allPositions = [...positions, ...(p.olderPositions ?? [])];
  // The Experience list groups roles by company; each group lists its roles and says how many it has.
  const companies = [...new Set(allPositions.map((x) => x.company))];
  const groupEntities = companies.flatMap((company, g) => {
    const roles = allPositions.flatMap((x, i) => (x.company === company ? [`urn:li:fsd_profilePosition:(${profileId},${i})`] : []));
    const rolesUrn = `urn:li:collectionResponse:roles${g}`;
    return [
      { $type: 'com.linkedin.voyager.dash.identity.profile.PositionGroup', entityUrn: `urn:li:fsd_profilePositionGroup:(${profileId},${g})`, companyName: company, '*profilePositionInPositionGroup': rolesUrn },
      { $type: 'com.linkedin.restli.common.CollectionResponse', entityUrn: rolesUrn, '*elements': roles, paging: { start: 0, count: 20, total: roles.length + (g ? 0 : (p.unlistedRoles ?? 0)) } },
    ];
  });
  const strangers = Array.from({ length: p.strangers ?? 0 }, (_, i) => {
    const sid = profileIdFor(900_000_000 + i);
    return [
      {
        $type: 'com.linkedin.voyager.dash.identity.profile.Profile',
        entityUrn: `urn:li:fsd_profile:${sid}`,
        objectUrn: `urn:li:member:${900_000_000 + i}`,
        publicIdentifier: `stranger-${i}`,
        firstName: 'Other',
        lastName: `Person${i}`,
      },
      {
        $type: 'com.linkedin.voyager.dash.identity.profile.Position',
        entityUrn: `urn:li:fsd_profilePosition:(${sid},0)`,
        title: 'Unrelated role',
        companyName: 'Elsewhere Inc',
        dateRange: { start: { year: 1999, month: 1 } },
      },
    ];
  }).flat();
  const included: Record<string, unknown>[] = [
    ...strangers,
    {
      $type: 'com.linkedin.voyager.dash.identity.profile.Profile',
      entityUrn: urn,
      objectUrn: `urn:li:member:${memberId}`,
      publicIdentifier: slug,
      versionTag: '1000000001',
      firstName: p.firstName ?? 'Jordan',
      lastName: p.lastName ?? 'Sample',
      headline: p.headline ?? 'Software Engineer at Example Corp',
      summary: summaryText,
      premium: p.premium ?? false,
      creator: false,
      influencer: p.influencer ?? false,
      memorialized: false,
      location: { countryCode: 'US' },
      geoLocation: { geoUrn: 'urn:li:fsd_geo:1' },
      industryUrn: 'urn:li:fsd_industry:4',
      profilePicture: photo,
      ...(p.skillsTotal != null ? { '*profileSkills': 'urn:li:collectionResponse:skills' } : {}),
      ...(p.backgroundUploadedAt ? { backgroundPicture: image(`1584_396/profile-displaybackgroundimage-shrink_350_1400/0/${p.backgroundUploadedAt}?e=1&t=x`) } : {}),
    },
    { $type: 'com.linkedin.voyager.dash.common.Geo', entityUrn: 'urn:li:fsd_geo:1', defaultLocalizedName: 'Springfield, United States' },
    { $type: 'com.linkedin.voyager.dash.common.Industry', entityUrn: 'urn:li:fsd_industry:4', name: 'Software Development' },
    ...positions.flatMap(positionEntities),
    ...Array.from({ length: p.educations ?? 1 }, (_, i) => ({
      $type: 'com.linkedin.voyager.dash.identity.profile.Education',
      entityUrn: `urn:li:fsd_profileEducation:(${profileId},${i})`,
      schoolName: 'State University',
      degreeName: 'BS',
      fieldOfStudy: 'Computer Science',
      dateRange: { start: { year: 2010 }, end: { year: 2014 } },
    })),
    ...Array.from({ length: p.skills ?? 3 }, (_, i) => ({
      $type: 'com.linkedin.voyager.dash.identity.profile.Skill',
      entityUrn: `urn:li:fsd_skill:(${profileId},${i})`,
      name: skillName(i),
    })),
    ...(p.skillsTotal != null
      ? [{ $type: 'com.linkedin.restli.common.CollectionResponse', entityUrn: 'urn:li:collectionResponse:skills', paging: { start: 0, count: 20, total: p.skillsTotal } }]
      : []),
    ...(
      [
        ['Certification', p.certifications],
        ['Project', p.projects],
        ['Language', p.languages],
        ['VolunteerExperience', p.volunteering],
      ] as const
    ).flatMap(([type, n]) =>
      Array.from({ length: n ?? 0 }, (_, i) => ({
        $type: `com.linkedin.voyager.dash.identity.profile.${type}`,
        entityUrn: `urn:li:fsd_profile${type}:(${profileId},${i})`,
        name: `${type} ${i}`,
      })),
    ),
  ];

  const joinedAt = p.joinedAt === undefined ? Date.UTC(2016, 2, 15) : p.joinedAt;
  const verifications = p.verifications ?? [];
  const about =
    joinedAt === null
      ? undefined
      : rsc([
          'Account history',
          'Joined LinkedIn',
          monthYear(joinedAt),
          'Contact info',
          'Updated over 1 year ago',
          ...(p.photoUploadedAt === null && !p.photoHidden ? [] : ['Profile photo', 'Updated over 1 year ago']),
          'Verifications',
          ...(verifications.length ? verifications.flat() : [`${p.firstName ?? 'Jordan'} doesn’t have any verifications yet.`]),
          'Learn more about verifications',
        ]);

  const postTimes = p.postTimes === undefined ? [Date.UTC(2026, 9, 1)] : p.postTimes;
  const activity =
    postTimes === null
      ? undefined
      : rsc(['Activity', `${(p.followers ?? 300).toLocaleString('en-US')} followers`]) +
        '\n' +
        postTimes.map((t, i) => `${(100 + i).toString(16)}:{"urn":"urn:li:activity:${postIdAt(t)}"}`).join('\n');

  const aboutLines = p.aboutCardLines ?? (summaryText ? summaryText.split('\n') : []);
  const aboveActivityCard =
    p.featured === null
      ? undefined
      : [rsc(['About']), ...(aboutLines.length ? [rscLines(aboutLines, p.aboutCardDeferred)] : []), ...(p.featured ? [rsc(['Featured', 'How we cut checkout latency', 'Article'])] : [])].join('\n');
  const skillCount = p.skillsTotal ?? p.skills ?? 3;
  const recommendations =
    p.recommendations === null
      ? undefined
      : {
          data: { paging: { start: 0, count: 100, total: p.recommendations ?? 0 } },
          included: Array.from({ length: p.recommendations ?? 0 }, (_, i) => ({
            $type: 'com.linkedin.voyager.dash.identity.profile.Recommendation',
            entityUrn: `urn:li:fsd_recommendation:(${profileId},${i})`,
          })),
        };
  const skillsDetails =
    p.endorsements === null ? undefined : rsc((p.endorsements ?? []).flatMap((n, i) => [skillName(i), `${n} endorsement${n === 1 ? '' : 's'}`]));

  const connections = p.connections === undefined ? '500+ connections' : p.connections;
  return {
    schema: 1,
    capturedAt: p.capturedAt ?? Date.UTC(2026, 10, 17),
    slug,
    profileId,
    payloads: {
      resolve: { included: [{ entityUrn: urn, versionTag: '1000000001' }] },
      fullProfile: { data: {}, included },
      followingState: p.followers === null ? undefined : { data: { followerCount: p.followers ?? 300 } },
      about,
      activity,
      aboveActivityCard,
      positionGroups: [
        {
          data: {
            paging: { start: 0, count: 50, total: p.groupsTotal ?? companies.length },
            '*elements': companies.map((_, g) => `urn:li:fsd_profilePositionGroup:(${profileId},${g})`),
          },
          included: [...groupEntities, ...allPositions.flatMap(positionEntities)],
        },
      ],
      skills: {
        data: { paging: { start: 0, count: 100, total: skillCount } },
        included: Array.from({ length: skillCount }, (_, i) => ({
          $type: 'com.linkedin.voyager.dash.identity.profile.Skill',
          entityUrn: `urn:li:fsd_skill:(${profileId},${i})`,
          name: skillName(i),
        })),
      },
      skillsDetails,
      recommendations,
      ...(p.commentTimes ? { recentCommentIds: p.commentTimes.map(postIdAt) } : {}),
      ...(p.reactedPostTimes ? { recentReactedPostIds: p.reactedPostTimes.map(postIdAt) } : {}),
      profilePageCounts: connections ? [connections] : [],
      ...(p.contactFields === null ? {} : { contactFields: p.contactFields ?? [] }),
      ...(p.topCard === false ? {} : { profilePageTopCard: { customButton: p.customButton ?? null, openToWork: false } }),
    },
    errors: {},
  };
}
