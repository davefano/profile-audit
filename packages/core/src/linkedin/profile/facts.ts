// Structured facts extracted from a RawSnapshot. This is what the audit rules
// read. Every field may be null: LinkedIn changes
// shape, and any single request can fail.

import { mediaUploadedAt, safeDecode } from '../html';
import { estimateJoinedAt } from '../join-estimate';
import { memberIdFromProfileId, memberIdFromUrn, postTimestampMs, profileIdFromUrn } from '../ids';
import { parseCountText, postIds, rscTexts } from '../rsc';
import type { RawSnapshot } from './snapshot';

export interface YearMonth {
  year: number;
  month?: number;
}

export interface Position {
  title: string | null;
  company: string | null;
  /** LinkedIn company ID when the position links to a company page. */
  companyId: number | null;
  /** The role's description, as the member wrote it. */
  description: string | null;
  location: string | null;
  /** "Full-time", "Contract", … */
  employmentType: string | null;
  start: YearMonth | null;
  end: YearMonth | null;
  /** Media attached to the role: images, documents, links. */
  media: number;
}

export interface Education {
  school: string | null;
  degree: string | null;
  field: string | null;
  description: string | null;
  start: YearMonth | null;
  end: YearMonth | null;
}

export interface ProfileFacts {
  /** Whether the full profile record loaded. When false, history fields are unknown, not empty. */
  profileLoaded: boolean;
  /** Small profile photo URL for display. Signed and short-lived. */
  photoUrl: string | null;
  memberId: number | null;
  profileId: string | null;
  slug: string | null;
  versionTag: string | null;
  firstName: string | null;
  lastName: string | null;
  headline: string | null;
  summary: string | null;
  /** The About section's lines as LinkedIn shows them. Null when neither source kept the line breaks. */
  summaryLines: string[] | null;
  countryCode: string | null;
  geoName: string | null;
  industry: string | null;
  premium: boolean | null;
  creator: boolean | null;
  influencer: boolean | null;
  memorialized: boolean | null;
  photo: { present: boolean; uploadedAt: number | null } | null;
  background: { present: boolean; uploadedAt: number | null } | null;
  positions: Position[];
  /**
   * Whether `positions` is every role: the Experience pages loaded with every
   * company and every role in each. When false, `positions` may be the full
   * profile's first 10 companies.
   */
  positionsComplete: boolean;
  educations: Education[];
  /** Skill names included in the profile payload (LinkedIn returns a subset). */
  skills: string[];
  /** How many skills the profile lists in all: the collection's total, which counts past the subset above. */
  skillCount: number;
  /** Certification names in the profile payload; it may leave some out, see `sections.certifications`. */
  certificationNames: string[];
  /** Entries in the optional sections, counted. All 0 when the profile record didn't load. */
  sections: Sections;
  followers: number | null;
  connections: { count: number; capped: boolean } | null;
  /** Connections shared with whoever captured this. Relative to the viewer. */
  mutualConnections: number | null;
  /** When the account was created. `about` = LinkedIn's own "Joined" line; `memberId` = estimate. */
  joined: { at: number; source: 'about' | 'memberId' } | null;
  about: {
    contactInfoUpdated: string | null;
    photoUpdated: string | null;
    /** e.g. ["Identity: Verified by LinkedIn in April 2026"]. Empty = no verifications. */
    verifications: string[];
  } | null;
  /**
   * Posts from the Activity card. When none is recent, comments and reactions
   * are looked up too: `newestCommentAt` is when the latest comment was written,
   * `newestReactedPostAt` when the latest post the member reacted to was published
   * (the reaction came after). Null when not looked up or none.
   */
  activity: {
    postCount: number;
    newestAt: number | null;
    oldestAt: number | null;
    newestCommentAt: number | null;
    newestReactedPostAt: number | null;
  } | null;
  /**
   * The Featured section: items (0 when there is none) and how many of each
   * labelled type ("Post", "Article", …). Link items carry no label, so `items`
   * is a lower bound. Null when its card didn't load.
   */
  featured: { items: number; types: Record<string, number> } | null;
  /** Kinds of contact details shared ("Website", "Email", …), never the values. Null when not loaded. */
  contactFields: string[] | null;
  /** The top card's custom button ("View my newsletter"), or null. */
  customButton: string | null;
  /** Whether Open to Work shows on the top card. Null when the page didn't load. */
  openToWork: boolean | null;
  /** Recommendations others wrote for this member and show. Null when they didn't load. */
  recommendationsReceived: number | null;
  /** Endorsements summed over every skill. Null when they didn't load. */
  endorsements: number | null;
  /** Skills with at least one endorsement. Null when they didn't load. */
  endorsedSkills: number | null;
}

export interface Sections {
  certifications: number;
  projects: number;
  volunteering: number;
  honors: number;
  organizations: number;
  languages: number;
  courses: number;
  publications: number;
}

const NO_SECTIONS: Sections = { certifications: 0, projects: 0, volunteering: 0, honors: 0, organizations: 0, languages: 0, courses: 0, publications: 0 };

type Entity = Record<string, any>;

// Payloads may come from an untrusted upload: narrow every value we read.
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
/** The `included` entities of a normalized payload: objects only. */
function includedOf(json: unknown): Entity[] {
  const inc = (json as { included?: unknown } | null)?.included;
  return Array.isArray(inc) ? inc.filter((e): e is Entity => !!e && typeof e === 'object' && !Array.isArray(e)) : [];
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "May 2013" → ms at mid-month (UTC). */
export function parseMonthYear(s: string | null | undefined): number | null {
  const m = s?.trim().match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]!.toLowerCase());
  return month < 0 ? null : Date.UTC(Number(m[2]), month, 15);
}

function ym(d: any): YearMonth | null {
  if (!d || typeof d.year !== 'number') return null;
  return typeof d.month === 'number' ? { year: d.year, month: d.month } : { year: d.year };
}

/** Upload timestamp from a vector image's artifact paths (…/0/1696284332069). */
function imageInfo(pic: any): { present: boolean; uploadedAt: number | null } {
  const raw = pic?.displayImageReference?.vectorImage?.artifacts;
  const artifacts: any[] = Array.isArray(raw) ? raw : [];
  if (!artifacts.length) return { present: false, uploadedAt: null };
  return { present: true, uploadedAt: mediaUploadedAt(String(artifacts[0]?.fileIdentifyingUrlPathSegment ?? '')) };
}

function imageUrl(pic: any): string | null {
  const v = pic?.displayImageReference?.vectorImage;
  const seg = v?.artifacts?.[0]?.fileIdentifyingUrlPathSegment;
  return typeof v?.rootUrl === 'string' && typeof seg === 'string' ? v.rootUrl + seg : null;
}

/** Some Position entities are bare references (an entityUrn and nothing else); they aren't roles. */
const isRole = (e: Entity) => !!(e.title || e.companyName || e.dateRange);

/** Both lists' roles, each once (by title, company and start); the first list's copy wins. */
function mergeRoles(a: Position[], b: Position[]): Position[] {
  const key = (p: Position) => JSON.stringify([p.title, p.company, p.start]);
  const seen = new Set(a.map(key));
  return [...a, ...b.filter((p) => !seen.has(key(p)))];
}

/** Roles in a payload, keeping only the owner's (child URNs embed the owner's profile ID). */
function parsePositions(included: Entity[], pid: string | null): Position[] {
  const byUrn = new Map(included.filter((e) => typeof e.entityUrn === 'string').map((e) => [e.entityUrn as string, e]));
  const own = (e: Entity) => !String(e.entityUrn ?? '').includes('(') || (!!pid && String(e.entityUrn).includes(`(${pid},`));
  return (
    included
      .filter((e) => typeof e.$type === 'string' && e.$type.endsWith('.identity.profile.Position') && own(e))
      .filter(isRole)
      // Pages can repeat an entity; keep each role once.
      .filter((e, i, all) => typeof e.entityUrn !== 'string' || all.findIndex((x) => x.entityUrn === e.entityUrn) === i)
      .map((x) => ({
        title: str(x.title),
        company: str(x.companyName),
        companyId: Number(String(x.companyUrn ?? '').match(/fsd_company:(\d+)$/)?.[1]) || null,
        description: str(x.description),
        location: str(x.locationName) ?? str(x.geoLocationName),
        employmentType: str(byUrn.get(x.employmentTypeUrn)?.name),
        start: ym(x.dateRange?.start),
        end: ym(x.dateRange?.end),
        media: Number(byUrn.get(x['*profileTreasuryMediaPosition'])?.paging?.total) || 0,
      }))
  );
}

function parseFullProfile(json: unknown, want: { profileId: string | null; slug: string }) {
  const included = includedOf(json);
  const ofType = (suffix: string) => included.filter((e) => typeof e.$type === 'string' && e.$type.endsWith(suffix));
  const byUrnMap = new Map(included.filter((e) => typeof e.entityUrn === 'string').map((e) => [e.entityUrn as string, e]));
  const byUrn = { get: (u: unknown) => (typeof u === 'string' ? byUrnMap.get(u) : undefined) };
  // The payload also carries other people's profiles (recommenders, people
  // also viewed), so pick the one that was asked for.
  const profiles = ofType('.identity.profile.Profile');
  const p =
    (want.profileId && profiles.find((e) => profileIdFromUrn(e.entityUrn) === want.profileId)) ||
    profiles.find((e) => e.publicIdentifier === want.slug) ||
    (profiles.length === 1 ? profiles[0] : undefined);
  if (!p) return null;
  const pid = profileIdFromUrn(p.entityUrn);
  // Child URNs embed the owner: urn:li:fsd_profilePosition:(<profileId>,<n>).
  const own = (e: Entity) => !String(e.entityUrn ?? '').includes('(') || (!!pid && String(e.entityUrn).includes(`(${pid},`));
  const byType = (suffix: string) => ofType(suffix).filter(own);
  const geo = byUrn.get(p.geoLocation?.geoUrn);
  // The profile points at a collection per section (*profileSkills, …). Its paging
  // total counts every entry, including ones the payload leaves out.
  const count = (collection: string, suffix: string) => {
    const total = byUrn.get(p[collection])?.paging?.total;
    const included = byType(suffix).length;
    return typeof total === 'number' ? Math.max(total, included) : included;
  };
  return {
    profileId: profileIdFromUrn(p.entityUrn),
    memberId: memberIdFromUrn(p.objectUrn),
    slug: str(p.publicIdentifier),
    versionTag: str(p.versionTag),
    firstName: str(p.firstName),
    lastName: str(p.lastName),
    headline: str(p.headline),
    summary: str(p.summary),
    countryCode: str(p.location?.countryCode),
    geoName: str(geo?.defaultLocalizedName) ?? str(geo?.defaultLocalizedNameWithoutCountryName),
    industry: str(byUrn.get(p.industryUrn)?.name),
    premium: bool(p.premium),
    creator: bool(p.creator),
    influencer: bool(p.influencer),
    memorialized: bool(p.memorialized),
    // A loaded profile without a picture field has no picture.
    photo: imageInfo(p.profilePicture),
    photoUrl: imageUrl(p.profilePicture),
    background: imageInfo(p.backgroundPicture),
    positions: parsePositions(included, pid),
    educations: byType('.identity.profile.Education').map((x) => ({
      school: str(x.schoolName),
      degree: str(x.degreeName),
      field: str(x.fieldOfStudy),
      description: str(x.description),
      start: ym(x.dateRange?.start),
      end: ym(x.dateRange?.end),
    })),
    skills: byType('.identity.profile.Skill').map((x) => str(x.name)).filter((x): x is string => !!x),
    skillCount: count('*profileSkills', '.identity.profile.Skill'),
    certificationNames: byType('.identity.profile.Certification').map((x) => str(x.name)?.trim()).filter((x): x is string => !!x),
    sections: {
      certifications: count('*profileCertifications', '.identity.profile.Certification'),
      projects: count('*profileProjects', '.identity.profile.Project'),
      volunteering: count('*profileVolunteerExperiences', '.identity.profile.VolunteerExperience'),
      honors: count('*profileHonors', '.identity.profile.Honor'),
      organizations: count('*profileOrganizations', '.identity.profile.Organization'),
      languages: count('*profileLanguages', '.identity.profile.Language'),
      courses: count('*profileCourses', '.identity.profile.Course'),
      publications: count('*profilePublications', '.identity.profile.Publication'),
    },
  };
}

/** The profile ID of `slug` in a full-profile payload, for when the slug didn't resolve. */
export function profileIdInFullProfile(json: unknown, slug: string): string | null {
  const profiles = includedOf(json).filter((e) => typeof e.$type === 'string' && e.$type.endsWith('.identity.profile.Profile'));
  const want = safeDecode(slug).toLowerCase();
  const p = profiles.find((e) => typeof e.publicIdentifier === 'string' && e.publicIdentifier.toLowerCase() === want) ?? (profiles.length === 1 ? profiles[0] : undefined);
  return profileIdFromUrn(p?.entityUrn);
}

/**
 * Whether the Experience pages hold every company group, and every role in
 * each: a group lists up to 20 roles inline and says how many it has, and
 * each role it lists must have come through as a role, not a bare reference.
 */
export function positionPagesComplete(pages: unknown[]): boolean {
  const totals = pages.map((p) => (p as { data?: { paging?: { total?: unknown } } } | null)?.data?.paging?.total);
  if (!totals.length || !totals.every((t) => typeof t === 'number')) return false;
  const total = Math.max(...(totals as number[]));
  const included = pages.flatMap(includedOf);
  const byUrn = new Map(included.filter((e) => typeof e.entityUrn === 'string').map((e) => [e.entityUrn as string, e]));
  const roleUrns = new Set(
    included.filter((e) => typeof e.$type === 'string' && e.$type.endsWith('.identity.profile.Position') && typeof e.entityUrn === 'string' && isRole(e)).map((e) => e.entityUrn),
  );
  const groups = [...new Map(included.filter((e) => typeof e.$type === 'string' && e.$type.endsWith('.identity.profile.PositionGroup')).map((g) => [g.entityUrn, g])).values()];
  if (groups.length < total) return false;
  return groups.every((g) => {
    const roles = byUrn.get(g['*profilePositionInPositionGroup']);
    const listed = roles?.['*elements'];
    return (
      typeof roles?.paging?.total === 'number' && Array.isArray(listed) && new Set(listed).size >= roles.paging.total && listed.every((u: unknown) => roleUrns.has(u))
    );
  });
}

/** Verifications LinkedIn names by kind, without a "Verified…" line. */
const VERIFICATION_KINDS = new Set(['Identity', 'Workplace', 'Education']);

/**
 * Read the About-this-member dialog's label/value text pairs. Null when its
 * English headings aren't there (another language, or a new layout), so a
 * missing label reads as unknown rather than absent.
 */
export function parseAbout(rsc: string) {
  const t = rscTexts(rsc);
  if (!t.includes('Joined LinkedIn') || !t.includes('Verifications')) return null;
  const after = (label: string) => {
    const i = t.indexOf(label);
    return i >= 0 ? (t[i + 1] ?? null) : null;
  };
  // Each verification is a label, followed by how it was verified ("Verified using…"),
  // or one of LinkedIn's own kinds on its own ("Identity"). Anything else, or a list
  // that doesn't end in "Learn more", is a layout we don't know.
  const vStart = t.indexOf('Verifications');
  const vEnd = t.findIndex((s, i) => i > vStart && /^Learn more/i.test(s));
  if (vEnd < 0) return null;
  const items = t.slice(vStart + 1, vEnd);
  const none = items.some((s) => /have any verifications/i.test(s));
  const verifications: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const label = items[i]!;
    if (/^Verified/i.test(label)) continue; // a detail line with no label above it
    if (/^Verified/i.test(items[i + 1] ?? '')) verifications.push(`${label}: ${items[++i]}`);
    else if (VERIFICATION_KINDS.has(label)) verifications.push(label);
  }
  // Rows and the "no verifications" line together, or neither, is a layout we don't know.
  if (none === verifications.length > 0) return null;
  return {
    joinedAt: parseMonthYear(after('Joined LinkedIn')),
    contactInfoUpdated: after('Contact info'),
    photoUpdated: after('Profile photo'),
    verifications,
  };
}

export function parseActivity(rsc: string) {
  const times = postIds(rsc).map(postTimestampMs).sort((a, b) => b - a);
  const followers = rscTexts(rsc).map((s) => parseCountText(s, 'followers')).find(Boolean) ?? null;
  return {
    postCount: times.length,
    newestAt: times[0] ?? null,
    oldestAt: times.at(-1) ?? null,
    followers: followers?.count ?? null,
  };
}

// The profile cards are UI text in the viewer's language; these read the English copy.

const FEATURED_TYPES = new Set(['Post', 'Article', 'Newsletter', 'Document', 'Link', 'Image', 'Video', 'Media', 'Event']);

/** The Featured section in the cards above Activity: its heading, then each item, most with a type label. */
export function parseFeatured(rsc: string): { items: number; types: Record<string, number> } {
  const texts = rscTexts(rsc);
  const at = texts.indexOf('Featured');
  if (at < 0) return { items: 0, types: {} };
  const types: Record<string, number> = {};
  for (const t of texts.slice(at + 1)) if (FEATURED_TYPES.has(t)) types[t] = (types[t] ?? 0) + 1;
  const from = rsc.indexOf('"children":["Featured"]');
  const posts = new Set([...rsc.slice(from).matchAll(/urn:li:(?:activity|ugcPost|share):(\d{15,20})/g)].map((m) => m[1])).size;
  const labelled = Object.values(types).reduce((a, b) => a + b, 0);
  return { items: Math.max(1, labelled, posts), types };
}

const CONTACT_LABELS = ['Website', 'Websites', 'Email', 'Phone', 'Address', 'Birthday', 'IM', 'Twitter', 'WeChat'];

/** Which contact details the overlay lists: its labels only, never the values beside them. */
export function contactLabels(rsc: string): string[] {
  return [...new Set(rscTexts(rsc).filter((t) => CONTACT_LABELS.includes(t)))].map((t) => (t === 'Websites' ? 'Website' : t));
}

/** The custom button labels LinkedIn offers for the top card. */
const CUSTOM_BUTTONS = ['Visit my website', 'Book an appointment', 'View my portfolio', 'View my newsletter', 'Visit my blog'];

/** The profile page's top card: its custom button, and the Open to Work status or photo frame. */
export function parseTopCard(html: string): { customButton: string | null; openToWork: boolean } {
  return {
    customButton: CUSTOM_BUTTONS.find((b) => html.includes(`>${b}<`)) ?? null,
    openToWork: /Open to work · |#OPENTOWORK/.test(html),
  };
}

/** Recommendations received: the collection's total, or the entries included. */
export function parseRecommendationsReceived(json: unknown): number {
  const total = (json as { data?: { paging?: { total?: unknown } } } | null)?.data?.paging?.total;
  const n = includedOf(json).filter((e) => typeof e.$type === 'string' && e.$type.endsWith('.Recommendation')).length;
  return typeof total === 'number' ? Math.max(total, n) : n;
}

/** Skill names from the skills collection. */
export function parseSkillNames(json: unknown): string[] {
  return includedOf(json)
    .filter((e) => typeof e.$type === 'string' && e.$type.endsWith('.identity.profile.Skill'))
    .map((e) => str(e.name))
    .filter((x): x is string => !!x);
}

/** IDs of comments (`urn:li:comment:(activity:<post>,<comment>)`); a comment ID encodes when it was written. */
export function commentIds(html: string): string[] {
  return [...new Set([...html.matchAll(/urn:li:comment:\((?:activity|ugcPost):\d+,(\d{15,20})\)/g)].map((m) => m[1]!))];
}

/**
 * The About section's lines from the cards above Activity. Each line renders as
 * its own element, a <br> before every line but the first; an empty line is a
 * paragraph break. Lines holding links or hashtags render differently and end
 * the run, so this returns the leading run of plain lines.
 */
export function parseAboutLines(rsc: string): string[] | null {
  const from = rsc.indexOf('"children":["About"]');
  if (from < 0) return null;
  // Long About sections send the first line inline and the rest as references
  // ("$L16") to rows sent later in the stream ("16:[…]"); put those rows in place.
  const rows = new Map([...rsc.matchAll(/^([0-9a-f]+):(\[.*)$/gm)].map((m) => [m[1]!, m[2]!]));
  const text = rsc.slice(from).replace(/"\$L([0-9a-f]+)"/g, (ref, id: string) => rows.get(id) ?? ref);
  const re = /\["\$","\$\w+","\d+",\{"children":\[(null|\["\$","br",null,\{\}\]),"((?:[^"\\]|\\.)*)"\]\}\]/g;
  const lines: string[] = [];
  let end = -1;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (end >= 0 && m.index - end > 2) break; // a gap: the run of lines is over
    let line: string;
    try {
      line = JSON.parse(`"${m[2]}"`) as string;
    } catch {
      break;
    }
    if (m[1] === 'null' && lines.length) lines[lines.length - 1] += line;
    else lines.push(line);
    end = m.index + m[0].length;
  }
  return lines.length ? lines : null;
}

/** Whether the card's lines hold all of the About text, not just its first lines. */
function coversSummary(lines: string[], summary: string): boolean {
  const chars = (s: string) => s.replace(/\s/g, '').length;
  return chars(lines.join('')) >= 0.9 * chars(summary);
}

/** The "6 endorsements", "1 endorsement" lines in the skills details list: one per endorsed skill. */
export function parseEndorsements(rsc: string): number[] {
  return rscTexts(rsc)
    .map((t) => Number(/^(\d[\d,]*) endorsements?$/.exec(t)?.[1]?.replace(/,/g, '') ?? 0))
    .filter((n) => n > 0);
}

/** "Avery and Quinn are mutual connections" → 2; "A, B, and 12 other mutual connections" → 14. */
export function parseMutual(text: string | null | undefined): number | null {
  if (!text) return null;
  const others = Number(/(\d[\d,]*)\s+other mutual/.exec(text)?.[1]?.replace(/,/g, '') ?? 0);
  const head = text.replace(/,?\s*and\s+\d[\d,]*\s+other mutual connections?.*$/i, '').replace(/\s+(?:is a|are)\s+mutual connections?.*$/i, '');
  // A bare "are mutual connections" (names lost) counts as unknown, not one.
  const named = head.trim() && !/^(?:is a|are)\b/i.test(head.trim()) ? head.split(/,\s*|\s+and\s+/).filter((s) => s.trim()).length : 0;
  return named + others || null;
}

/** The profile entity in the slug-resolve payload. */
export function resolvedProfile(resolve: unknown): { entityUrn: string; versionTag: string | null } | undefined {
  const e = includedOf(resolve).find((x) => typeof x.entityUrn === 'string' && x.entityUrn.startsWith('urn:li:fsd_profile:'));
  return e ? { entityUrn: e.entityUrn, versionTag: str(e.versionTag) } : undefined;
}

export function extractProfileFacts(snap: RawSnapshot, now = Date.now()): ProfileFacts {
  const resolved = resolvedProfile(snap.payloads.resolve);
  const wantId = snap.profileId ?? profileIdFromUrn(resolved?.entityUrn);
  const full = snap.payloads.fullProfile ? parseFullProfile(snap.payloads.fullProfile, { profileId: wantId, slug: snap.slug }) : null;
  const about = snap.payloads.about ? parseAbout(snap.payloads.about) : null;
  const activity = snap.payloads.activity ? parseActivity(snap.payloads.activity) : null;
  // A failed comments or reactions lookup leaves activity unknown, not absent.
  const activityKnown = !!activity && !snap.errors.recentCommentIds && !snap.errors.recentReactedPostIds;
  const newest = (ids: string[] | undefined) => (ids?.length ? Math.max(...ids.map(postTimestampMs)) : null);

  // Later payloads complete what the full profile cuts short.
  const groupPages = snap.payloads.positionGroups;
  const allPositions = groupPages?.length ? parsePositions(groupPages.flatMap(includedOf), full?.profileId ?? wantId) : null;
  const positionsComplete = !!full && !!groupPages?.length && positionPagesComplete(groupPages);
  const skillNames = snap.payloads.skills != null ? parseSkillNames(snap.payloads.skills) : null;
  const summary = full?.summary ?? null;
  // The profile API sometimes drops About's line breaks; the card keeps them.
  const cardLines = snap.payloads.aboveActivityCard != null ? parseAboutLines(snap.payloads.aboveActivityCard) : null;
  // When the card's lines fall short of the text, the About rules guess the breaks instead.
  const summaryLines = summary?.includes('\n') ? summary.split('\n') : cardLines && summary && coversSummary(cardLines, summary) ? cardLines : null;

  const profileId = full?.profileId ?? snap.profileId ?? profileIdFromUrn(resolved?.entityUrn);
  const memberId = full?.memberId ?? memberIdFromProfileId(profileId);

  const endorsements = snap.payloads.skillsDetails != null ? parseEndorsements(snap.payloads.skillsDetails) : null;

  const pageCounts = snap.payloads.profilePageCounts ?? [];
  const connections = pageCounts.map((s) => parseCountText(s, 'connections')).find(Boolean) ?? null;
  const pageFollowers = pageCounts.map((s) => parseCountText(s, 'followers')).find(Boolean)?.count ?? null;
  const followerState = (snap.payloads.followingState as any)?.data?.followerCount;

  let joined: ProfileFacts['joined'] = null;
  if (about?.joinedAt) joined = { at: about.joinedAt, source: 'about' };
  else if (memberId) {
    const est = estimateJoinedAt(memberId, now);
    if (est) joined = { at: est, source: 'memberId' };
  }

  return {
    profileLoaded: !!full,
    photoUrl: full?.photoUrl ?? null,
    memberId,
    profileId,
    slug: full?.slug ?? snap.slug,
    versionTag: full?.versionTag ?? resolved?.versionTag ?? null,
    firstName: full?.firstName ?? null,
    lastName: full?.lastName ?? null,
    headline: full?.headline ?? null,
    summary,
    summaryLines,
    countryCode: full?.countryCode ?? null,
    geoName: full?.geoName ?? null,
    industry: full?.industry ?? null,
    premium: full?.premium ?? null,
    creator: full?.creator ?? null,
    influencer: full?.influencer ?? null,
    memorialized: full?.memorialized ?? null,
    photo: full?.photo ?? null,
    background: full?.background ?? null,
    // Partial pages and the full profile's 10 companies each hold roles the other may lack;
    // the pages' copy of a role carries its media, so it wins.
    positions: full && allPositions ? (positionsComplete ? allPositions : mergeRoles(allPositions, full.positions)) : (full?.positions ?? []),
    positionsComplete,
    educations: full?.educations ?? [],
    skills: skillNames?.length ? skillNames : (full?.skills ?? []),
    skillCount: Math.max(full?.skillCount ?? 0, skillNames?.length ?? 0),
    certificationNames: full?.certificationNames ?? [],
    sections: full?.sections ?? NO_SECTIONS,
    followers: typeof followerState === 'number' ? followerState : (activity?.followers ?? pageFollowers),
    connections,
    mutualConnections: snap.payloads.profilePageMutualCount ?? null,
    joined,
    about: about && { contactInfoUpdated: about.contactInfoUpdated, photoUpdated: about.photoUpdated, verifications: about.verifications },
    activity: activityKnown
      ? {
          postCount: activity!.postCount,
          newestAt: activity!.newestAt,
          oldestAt: activity!.oldestAt,
          newestCommentAt: newest(snap.payloads.recentCommentIds),
          newestReactedPostAt: newest(snap.payloads.recentReactedPostIds),
        }
      : null,
    featured: snap.payloads.aboveActivityCard != null ? parseFeatured(snap.payloads.aboveActivityCard) : null,
    contactFields: snap.payloads.contactFields ?? null,
    customButton: snap.payloads.profilePageTopCard?.customButton ?? null,
    openToWork: snap.payloads.profilePageTopCard?.openToWork ?? null,
    recommendationsReceived: snap.payloads.recommendations != null ? parseRecommendationsReceived(snap.payloads.recommendations) : null,
    endorsements: endorsements && endorsements.reduce((a, b) => a + b, 0),
    endorsedSkills: endorsements && endorsements.length,
  };
}
