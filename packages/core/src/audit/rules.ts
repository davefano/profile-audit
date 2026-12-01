// The deterministic audit rules. Each reads ProfileFacts and says what it saw.
// Add a rule here and it runs; keep ids stable once shipped. docs/rubric.md
// lists them as a reviewer would, core and bonus.
//
// Thresholds are rules of thumb, not LinkedIn requirements. LinkedIn's own
// limits are noted where a rule uses one.

import type { Position, ProfileFacts } from '../linkedin/profile/facts';
import type { Check, Rule } from './types';

const DAY = 86_400_000;
const YEAR = 365.25 * DAY;

/** LinkedIn's limits. */
export const HEADLINE_MAX = 220;
export const ABOUT_MAX = 2600;

/** Rules of thumb. */
export const HEADLINE_FULL = 160;
export const SKILLS_MIN = 30;
export const CONNECTIONS_MIN = 500;
export const ACTIVITY_DAYS = 30;
/** A role description this long says what you did, not just where. */
export const ROLE_DESCRIPTION_MIN = 100;
export const RECOMMENDATIONS_MIN = 2;
export const ENDORSED_SKILLS_MIN = 5;
/** Role media counts toward Featured on this many of the latest roles. */
export const RECENT_ROLES = 3;
/** Roughly what the About section shows before "see more". */
export const ABOUT_OPENING = 300;

/** Words that make a headline read as asking for a job instead of saying what you offer. */
const ASKING = /\b(aspiring|seeking|looking for|actively looking|open to (?:work|new|opportunit\w*|roles?)|job ?seeker|in transition|between (?:jobs|roles)|unemployed|available (?:for|immediately|now)|hire me|exploring (?:new )?opportunit\w*)\b/i;

/** A line that starts like a list item: a bullet character, a dash, or "1." / "1)". */
const BULLET_LINE = /^\s*(?:[•·▪‣◦●○■□✓✔➤►→*+]|[-–—](?=\s)|\d{1,2}[.)](?=\s))/;
const hasBullets = (text: string | null) => (text ?? '').split('\n').filter((l) => BULLET_LINE.test(l)).length >= 2;

/**
 * The About section's non-empty lines. The reader's `summaryLines` keeps
 * LinkedIn's line breaks; when it couldn't, a sentence end followed straight by
 * a capital letter ("…and technology.I increased…") counts as a break.
 */
export function aboutLines(f: Pick<ProfileFacts, 'summary' | 'summaryLines'>): string[] {
  const lines = f.summaryLines ?? (f.summary ?? '').replace(/([.!?])(?=\p{Lu})/gu, '$1\n').split('\n');
  return lines.map((l) => l.trim()).filter(Boolean);
}

/** The first lines of the About section, as far as shows before "see more". */
export function aboutOpening(f: Pick<ProfileFacts, 'summary' | 'summaryLines'>): string {
  return aboutLines(f).slice(0, 3).join('\n').slice(0, ABOUT_OPENING);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

const current = (f: ProfileFacts) => f.positions.filter((p) => p.start && !p.end);

/** The latest roles by start date, newest first. */
const recentRoles = (f: ProfileFacts) =>
  f.positions
    .filter((p) => p.start)
    .sort((a, b) => b.start!.year * 12 + (b.start!.month ?? 0) - (a.start!.year * 12 + (a.start!.month ?? 0)))
    .slice(0, RECENT_ROLES);

/** What a role is missing to count as filled out, as short phrases. */
export function roleGaps(p: Position): string[] {
  const n = p.description?.trim().length ?? 0;
  return [
    n < ROLE_DESCRIPTION_MIN && (n ? 'a short description' : 'no description'),
    !p.location?.trim() && 'no location',
    !p.employmentType?.trim() && 'no employment type',
    !p.start && 'no start date',
  ].filter((x): x is string => !!x);
}

/**
 * A rule judged on every role: it passes when all of them do, and otherwise
 * earns the share that do, so one thin role from years ago costs a part of it.
 */
function everyRole(
  roles: Position[],
  fails: (p: Position) => string | null,
  text: { all: string; some: string; tip: string },
): Check | null {
  if (!roles.length) return null;
  const failing = roles.map(fails).filter((x): x is string => x != null);
  if (!failing.length) return pass(text.all);
  const ok = roles.length - failing.length;
  return {
    ...improve(`${ok} of ${plural(roles.length, 'role')} ${text.some}. To do: ${failing.join(', ')}.`, text.tip),
    share: ok / roles.length,
  };
}

/** Words a headline uses that aren't topics: function words, filler, seniority. */
const HEADLINE_STOP = new Set(
  (
    'a an the and or of for to in on at with by from as into onto via about over under across through ' +
    'who what which that this these those i me my we our you your he she they them their it its ' +
    'is are am be been being was were do does did have has had will would can could should may might must ' +
    'not no so but if then than also just more most very really all any each every some such own same other ' +
    'help helping helps build building builds work working works make making passionate driven dedicated ' +
    'experienced experience year years professional expert specialist enthusiast lover ex former currently now based ' +
    'senior junior staff principal lead head chief associate'
  ).split(' '),
);

/** A headline word that names a topic: not a stop word, not a number, three letters or an acronym. */
function topicWord(token: string): string | null {
  const w = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, '');
  if (!w || /^\d/.test(w) || HEADLINE_STOP.has(w.toLowerCase())) return null;
  return w.length >= 3 || /^\p{Lu}{2,}$/u.test(w) ? w.toLowerCase() : null;
}

/** Where a headline breaks into parts: bars, dots, dashes, and "at" / "@" before a company. */
const HEADLINE_PART = /\s*(?:[|·•▪●;:–—]|\s-\s|@|\sat\s)\s*/iu;
/** Where a part that lists things breaks into items: commas, slashes, "&", "+". */
const HEADLINE_ITEM = /\s*(?:[,/]|\s[&+]\s)\s*/u;
/** Words that make a part a sentence about the member ("I help teams…"), not a list of terms. */
const HEADLINE_PROSE = new Set(['i', "i'm", 'im', 'me', 'my', 'we', 'our', 'you', 'your', 'who', 'help', 'helps', 'helping']);
const URL_LIKE = /^(?:https?:\/\/|www\.)|\.(?:com|org|net|io|co|dev|app|me)(?:\/|$)/i;

/**
 * The terms a headline names, as written. The headline splits into parts at
 * separators; a part written as a sentence ("I help…") is skipped, and the
 * rest split into items at commas and "&". An item is a term when it has one
 * to three topic words, no number (that reads as a result) and no web address.
 */
export function headlineTerms(headline: string): string[] {
  const terms: string[] = [];
  for (const part of headline.split(HEADLINE_PART)) {
    const words = part.toLowerCase().replace(/’/g, "'").split(/\s+/).map((t) => t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''));
    if (words.some((w) => HEADLINE_PROSE.has(w))) continue;
    for (const item of part.split(HEADLINE_ITEM)) {
      const tokens = item.trim().split(/\s+/).filter(Boolean);
      if (tokens.some((t) => /^[^\p{L}\p{N}]*\d/u.test(t) || URL_LIKE.test(t))) continue;
      const n = tokens.filter(topicWord).length;
      if (n < 1 || n > 3) continue;
      const term = tokens.join(' ').replace(/[^\p{L}\p{N}+#]+$/u, '');
      if (!terms.some((t) => t.toLowerCase() === term.toLowerCase())) terms.push(term);
    }
  }
  return terms;
}

const stem = (w: string) => w.toLowerCase().replace(/(?<=\p{L}{3})s$/u, '');
/** Two words match when one is the other, or starts it ("engineer", "engineering"; "postgres", "PostgreSQL"). */
const sameWord = (a: string, b: string) => {
  const [x, y] = [stem(a), stem(b)].sort((p, q) => p.length - q.length) as [string, string];
  return x === y || (x.length >= 4 && y.startsWith(x));
};
const wordsOf = (s: string) => s.split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);
/** "Quality Assurance" → QA; also without stop words, "Bachelor of Science" → BS. */
const initials = (name: string) => {
  const words = wordsOf(name);
  const of = (ws: string[]) => ws.map((w) => w[0]!.toUpperCase()).join('');
  return [of(words), of(words.filter((w) => !HEADLINE_STOP.has(w.toLowerCase())))].filter((x) => x.length >= 2);
};
const isAcronym = (w: string) => /^\p{Lu}{2,6}$/u.test(w);

/**
 * Headline terms no skill or certification backs up, leaving out company
 * names. A term is backed up when each of its topic words is in some name
 * ("engineer" in "Software Engineering", "QA" as "Quality Assurance"), or
 * when it ends in a whole name ("Illinois CPA" ends in "CPA").
 */
export function termsWithoutSkills(headline: string, names: string[], companies: string[] = []): string[] {
  const nameWords = names.flatMap(wordsOf);
  const nameInitials = new Set(names.flatMap(initials));
  const companyWords = companies.flatMap(wordsOf).map((w) => w.toLowerCase());
  const companyInitials = new Set(companies.flatMap(initials));
  const known = (w: string) => nameWords.some((n) => sameWord(w, n)) || (isAcronym(w) && nameInitials.has(w));
  return headlineTerms(headline).filter((term) => {
    const all = wordsOf(term);
    const words = all.filter((w) => topicWord(w));
    const ofCompany = words.every((w) => companyWords.includes(w.toLowerCase())) || (words.length === 1 && isAcronym(words[0]!) && companyInitials.has(words[0]!));
    if (ofCompany) return false;
    if (words.every(known)) return false;
    // A name qualified by words before it: "Illinois CPA", "IT Project Management".
    const last = words.at(-1)!;
    return !names.some((n) => {
      const ws = wordsOf(n).filter((w) => topicWord(w));
      return ws.some((w) => sameWord(last, w)) && ws.every((w) => all.some((t) => sameWord(t, w)));
    });
  });
}

/**
 * Slugs LinkedIn generates: a name followed by a hex or numeric tail
 * ("jordan-sample-0a1b2c3d", "jordan-sample-123456789"). The tail must contain
 * a digit so words made of a–f letters ("decade") don't count.
 */
export function looksAutoSlug(slug: string): boolean {
  return /-(?=[0-9a-f]*\d)[0-9a-f]{6,}$/i.test(slug) || /-\d{5,}$/.test(slug);
}

/** "4 posts and an article", or "at least 1 item" when nothing is labelled. */
function featuredSummary(fe: { items: number; types: Record<string, number> }): string {
  const parts = Object.entries(fe.types).map(([t, n]) => plural(n, t.toLowerCase()));
  return parts.length ? parts.join(', ') : plural(fe.items, 'item');
}

const pass = (detail: string): Check => ({ pass: true, detail });
const improve = (detail: string, tip: string): Check => ({ pass: false, detail, tip });

export const RULES: Rule[] = [
  // --- basics ---
  {
    id: 'basics.custom_url',
    section: 'basics',
    weight: 2,
    title: 'Custom profile URL',
    needs: ['profile'],
    check: (f) => {
      if (!f.slug) return null;
      return looksAutoSlug(f.slug)
        ? improve(`Your URL ends in a generated code (/in/${f.slug}).`, 'Set a custom URL under "Edit public profile & URL" so it reads cleanly on a résumé or card.')
        : pass(`Your URL is /in/${f.slug}.`);
    },
  },
  {
    id: 'basics.location',
    section: 'basics',
    weight: 1,
    title: 'Location',
    needs: ['profile'],
    check: (f) =>
      f.geoName ? pass(`Location: ${f.geoName}.`) : improve('No location is set.', 'Add your city or region; recruiters filter searches by location.'),
  },
  {
    id: 'basics.industry',
    section: 'basics',
    weight: 1,
    title: 'Industry',
    needs: ['profile'],
    check: (f) => (f.industry ? pass(`Industry: ${f.industry}.`) : improve('No industry is set.', 'Pick the industry you work in, or want to work in.')),
  },
  {
    id: 'basics.verified',
    section: 'basics',
    weight: 1,
    title: 'Verification',
    needs: ['about'],
    check: (f) => {
      const v = f.about!.verifications;
      return v.length
        ? pass(`${plural(v.length, 'verification')}: ${v.join('; ')}.`)
        : improve('No verifications show on your profile.', 'Verify your identity or your work email in LinkedIn\'s "Verifications" settings; it shows a badge to visitors.');
    },
  },

  // --- photo ---
  {
    id: 'photo.present',
    section: 'photo',
    weight: 3,
    title: 'Profile photo',
    essential: true,
    // The photo can be hidden from viewers outside the member's network; the
    // About-this-profile dialog still lists "Profile photo" then, and only then.
    needs: ['profile'],
    needsToFail: ['about'],
    check: (f) => {
      if (f.photo?.present) return pass('You have a profile photo.');
      if (f.about?.photoUpdated) return pass('You have a profile photo, though not every viewer can see it.');
      return improve(
        'There is no profile photo.',
        'Add a clear, recent photo of your face. It is the first thing people see, and profiles without one get far fewer visits. Until there is one, the profile rates no higher than "good".',
      );
    },
  },
  {
    id: 'photo.recent',
    section: 'photo',
    weight: 1,
    title: 'Photo is recent',
    needs: ['profile'],
    check: (f, now) => {
      const at = f.photo?.present ? f.photo.uploadedAt : null;
      if (!at) return null;
      const years = Math.floor((now - at) / YEAR);
      return years >= 5
        ? improve(`Your photo was uploaded about ${plural(years, 'year')} ago.`, 'Consider a newer photo so people recognise you when you meet.')
        : pass(years < 1 ? 'Your photo was uploaded in the last year.' : `Your photo was uploaded about ${plural(years, 'year')} ago.`);
    },
  },
  {
    id: 'photo.banner',
    section: 'photo',
    weight: 2,
    title: 'Background banner',
    needs: ['profile'],
    check: (f) =>
      f.background?.present
        ? pass('You have a custom background banner.')
        : improve('You are using the default background.', 'Add a banner that says something about your work: a product, a talk, your city, or a simple branded image.'),
  },

  // --- headline ---
  {
    id: 'headline.present',
    section: 'headline',
    weight: 3,
    title: 'Headline',
    needs: ['profile'],
    check: (f) => (f.headline?.trim() ? pass(`"${f.headline.trim()}"`) : improve('There is no headline.', 'Write a headline: what you do and who you do it for.')),
  },
  {
    id: 'headline.length',
    section: 'headline',
    weight: 2,
    title: 'Headline uses the full length',
    needs: ['profile'],
    check: (f) => {
      const n = f.headline?.trim().length ?? 0;
      if (!n) return null;
      return n < HEADLINE_FULL
        ? improve(
            `Your headline is ${plural(n, 'character')} of ${HEADLINE_MAX}.`,
            `Use most of the ${HEADLINE_MAX}: add your specialty, the results you deliver, and the keywords people search to find someone like you.`,
          )
        : pass(`Your headline is ${plural(n, 'character')} of ${HEADLINE_MAX}.`);
    },
  },
  {
    id: 'headline.no_asks',
    section: 'headline',
    weight: 2,
    title: 'Headline says what you offer',
    needs: ['profile'],
    check: (f) => {
      const h = f.headline?.trim();
      if (!h) return null;
      const ask = ASKING.exec(h)?.[0];
      return ask
        ? improve(
            `Your headline says "${ask}".`,
            'Lead with what you do and the results you bring instead of what you are looking for. "Aspiring" and "seeking" read as asking; the Open to Work setting can carry that message.',
          )
        : pass('Your headline says what you do, not what you are looking for.');
    },
  },
  {
    id: 'headline.not_default',
    section: 'headline',
    weight: 1,
    title: 'Headline says more than your job title',
    needs: ['profile'],
    check: (f) => {
      const h = f.headline?.trim();
      if (!h) return null;
      const isTitle = current(f).some(
        (p) => p.title && (norm(h) === norm(p.title) || (p.company && norm(h) === norm(`${p.title} at ${p.company}`))),
      );
      return isTitle
        ? improve('Your headline is just your current job title.', 'Add what you specialise in or the results you deliver, e.g. "Backend engineer · payments and reliability".')
        : pass('Your headline goes beyond your job title.');
    },
  },

  // --- about ---
  {
    id: 'about.present',
    section: 'about',
    weight: 3,
    title: 'About section',
    needs: ['profile'],
    check: (f) =>
      f.summary?.trim() ? pass('You have an About section.') : improve('There is no About section.', 'Write a short, punchy summary: what you do, the results you have delivered, and what you want next.'),
  },
  {
    id: 'about.metrics_up_front',
    section: 'about',
    weight: 2,
    title: 'About leads with results',
    needs: ['profile'],
    check: (f) => {
      const s = f.summary?.trim();
      if (!s) return null;
      return /\d/.test(aboutOpening(f))
        ? pass('Your About section has numbers in its opening lines, before "see more".')
        : improve(
            'The opening lines of your About section, before "see more", have no numbers.',
            'Put one or two measured results in the first three lines, e.g. "Grew signups 40% in a year". Most visitors never click "see more".',
          );
    },
  },
  {
    id: 'about.paragraphs',
    section: 'about',
    weight: 1,
    title: 'About is easy to scan',
    needs: ['profile'],
    check: (f) => {
      const s = f.summary?.trim() ?? '';
      if (s.length < ABOUT_OPENING) return null;
      return aboutLines(f).length > 1
        ? pass('Your About section is broken into short paragraphs.')
        : improve('Your About section is one block of text.', 'Break it into short paragraphs or a list so it reads on a phone.');
    },
  },

  // --- experience ---
  {
    id: 'experience.present',
    section: 'experience',
    weight: 3,
    title: 'Experience listed',
    needs: ['profile'],
    check: (f) =>
      f.positions.length
        ? pass(`${plural(f.positions.length, 'role')} listed.`)
        : improve('No experience is listed.', 'Add your roles, including internships, freelance and volunteer work if you are early in your career.'),
  },
  {
    id: 'experience.current',
    section: 'experience',
    weight: 2,
    title: 'Current role',
    needs: ['profile'],
    check: (f) => {
      if (!f.positions.length) return null;
      const now = current(f);
      return now.length
        ? pass(`Current: ${now.map((p) => [p.title, p.company].filter(Boolean).join(' at ')).join('; ')}.`)
        : improve('No role is marked as current.', 'If you are working, mark the role as current. If you are between roles, say what you do best in your headline and About section.');
    },
  },
  {
    id: 'experience.descriptions',
    section: 'experience',
    weight: 2,
    title: 'Every role is filled out',
    needs: ['profile', 'roles'],
    check: (f) =>
      everyRole(f.positions, (p) => (roleGaps(p).length ? `${p.title ?? 'untitled'} (${roleGaps(p).join(', ')})` : null), {
        all: `All ${plural(f.positions.length, 'role')} are filled out: a description, location, employment type and start date.`,
        some: f.positions.length === 1 ? 'is filled out' : 'are filled out',
        tip: `Fill out every role: ${ROLE_DESCRIPTION_MIN}+ characters on what you owned and what changed because of you, plus its location, employment type and start date.`,
      }),
  },
  {
    id: 'experience.bullets',
    section: 'experience',
    weight: 2,
    title: 'Roles use bullet points',
    needs: ['profile', 'roles'],
    check: (f) => {
      const described = f.positions.filter((p) => p.description?.trim());
      return everyRole(described, (p) => (hasBullets(p.description) ? null : (p.title ?? 'untitled')), {
        all: 'Your role descriptions use bullet points.',
        some: `with a description ${described.length === 1 ? 'uses' : 'use'} bullet points`,
        tip: 'Write each role as three to five bullets, one result per line, starting with "•".',
      });
    },
  },
  {
    id: 'experience.results',
    section: 'experience',
    weight: 1,
    title: 'Results are quantified',
    needs: ['profile'],
    // A partial list could leave out the role with the numbers.
    needsToFail: ['roles'],
    check: (f) => {
      const text = f.positions.map((p) => p.description ?? '').join('\n');
      if (!text.trim()) return null;
      return /\d/.test(text)
        ? pass('Your role descriptions include numbers.')
        : improve('Your role descriptions have no numbers.', 'Where you can, size your impact: users, revenue, time saved, team size, percentages.');
    },
  },
  {
    id: 'experience.company_pages',
    section: 'experience',
    weight: 2,
    title: 'Roles link to company pages',
    needs: ['profile', 'roles'],
    check: (f) =>
      everyRole(f.positions, (p) => (p.companyId ? null : (p.company ?? 'unnamed')), {
        all: 'Every role links to its company page.',
        some: `${f.positions.length === 1 ? 'links' : 'link'} to a company page, which shows its logo`,
        tip: 'Edit the role and pick the company from the suggestions so its logo and page link appear.',
      }),
  },

  // --- education ---
  {
    id: 'education.present',
    section: 'education',
    weight: 1,
    title: 'Education',
    needs: ['profile'],
    check: (f) =>
      f.educations.length
        ? pass(`${plural(f.educations.length, 'school')} listed.`)
        : improve('No education is listed.', 'Add schools, bootcamps or long-form courses; alumni search uses them.'),
  },

  // --- skills ---
  {
    id: 'skills.count',
    section: 'skills',
    weight: 2,
    title: `${SKILLS_MIN} or more skills`,
    needs: ['profile'],
    check: (f) => {
      const n = f.skillCount;
      return n >= SKILLS_MIN
        ? pass(`${plural(n, 'skill')} listed.`)
        : improve(
            n ? `${plural(n, 'skill')} listed.` : 'No skills are listed.',
            `Add skills until you have at least ${SKILLS_MIN}; each one is a search term you can be found by. You can list up to 100.`,
          );
    },
  },

  {
    id: 'skills.headline',
    section: 'skills',
    weight: 1,
    title: 'Skills back up the headline',
    needs: ['profile', 'skills'],
    check: (f) => {
      const h = f.headline?.trim();
      if (!h || !headlineTerms(h).length) return null;
      const missing = termsWithoutSkills(h, [...f.skills, ...f.certificationNames], f.positions.map((p) => p.company ?? ''));
      return missing.length
        ? improve(
            `Your headline mentions ${missing.map((t) => `"${t}"`).join(', ')}, but no skill or certification does.`,
            'If they fit, consider adding them as skills, so your skills back up what your headline says.',
          )
        : pass('Each term in your headline has a matching skill or certification.');
    },
  },

  // --- activity ---
  {
    id: 'activity.recent',
    section: 'activity',
    weight: 2,
    title: `Active in the last ${ACTIVITY_DAYS} days`,
    needs: ['activity'],
    check: (f, now) => {
      const a = f.activity!;
      const tip = 'Post, comment or react at least a few times a month. You don\'t have to write posts; comments and reactions count.';
      const ago = (at: number) => Math.max(0, Math.floor((now - at) / DAY));
      const when = (at: number) => (ago(at) ? `${plural(ago(at), 'day')} ago` : 'today');
      // A reaction came after the post it reacts to, so that post's date bounds it.
      const recent = [
        a.newestAt && { at: a.newestAt, what: `You posted ${when(a.newestAt)}.` },
        a.newestCommentAt && { at: a.newestCommentAt, what: `You commented ${when(a.newestCommentAt)}.` },
        a.newestReactedPostAt && { at: a.newestReactedPostAt, what: `You reacted to a post from ${when(a.newestReactedPostAt)}.` },
      ].filter((x): x is { at: number; what: string } => !!x && ago(x.at) <= ACTIVITY_DAYS);
      if (recent.length) return pass(recent.sort((x, y) => y.at - x.at)[0]!.what);
      return a.newestAt
        ? improve(`Your latest post is ${plural(ago(a.newestAt), 'day')} old, with no comments or reactions since.`, tip)
        : improve('No posts, comments or reactions show on your profile.', tip);
    },
  },

  // --- network ---
  {
    id: 'network.connections',
    section: 'network',
    weight: 2,
    title: `${CONNECTIONS_MIN}+ connections`,
    needs: ['connections'],
    check: (f) => {
      const c = f.connections!;
      return c.count >= CONNECTIONS_MIN
        ? pass(`${c.count}${c.capped ? '+' : ''} connections.`)
        : improve(
            `${plural(c.count, 'connection')}.`,
            `Work toward ${CONNECTIONS_MIN}: connect with people you have worked or studied with. A large network makes an account look established.`,
          );
    },
  },

  // --- bonus ---
  {
    id: 'extras.sections',
    section: 'extras',
    weight: 1,
    bonus: true,
    title: 'Projects, certifications, languages and volunteering',
    needs: ['profile'],
    check: (f) => {
      const s = f.sections;
      const parts = [
        [s.projects, 'project', 'projects'],
        [s.certifications, 'certification', 'certifications'],
        [s.languages, 'language', 'languages'],
        [s.volunteering, 'volunteer role', 'volunteering'],
      ] as const;
      const have = parts.filter(([n]) => n > 0).map(([n, one]) => plural(n, one));
      const missing = parts.filter(([n]) => n === 0).map(([, , name]) => name);
      return missing.length
        ? improve(
            have.length ? `You list ${have.join(', ')}. No ${missing.join(', ')}.` : 'No projects, certifications, languages or volunteering are listed.',
            `Add ${missing.join(', ')}. You don't need them for a good profile, but they round it out.`,
          )
        : pass(`You list ${have.join(', ')}.`);
    },
  },
  {
    id: 'extras.recommendations',
    section: 'extras',
    weight: 1,
    bonus: true,
    title: 'Recommendations or endorsements',
    needs: ['recommendations'],
    check: (f) => {
      const recs = f.recommendationsReceived!;
      const skills = f.endorsedSkills!;
      const seen = `You have ${recs ? plural(recs, 'recommendation') : 'no recommendations'} and ${skills ? `endorsements on ${plural(skills, 'skill')}` : 'no endorsements'}.`;
      return recs >= RECOMMENDATIONS_MIN || skills >= ENDORSED_SKILLS_MIN
        ? pass(seen)
        : improve(
            seen,
            `Ask former managers or colleagues for a short recommendation about a result you delivered together. ${RECOMMENDATIONS_MIN} recommendations, or endorsements on ${ENDORSED_SKILLS_MIN} skills, show others vouch for you. You don't need them for a good profile.`,
          );
    },
  },
  {
    id: 'extras.featured',
    section: 'extras',
    weight: 1,
    bonus: true,
    title: 'Featured content or role media',
    needs: ['featured', 'profile'],
    check: (f) => {
      const withMedia = recentRoles(f).filter((p) => p.media > 0);
      const media = withMedia.length ? `media on ${withMedia.map((p) => p.title ?? 'a role').join(', ')}` : '';
      if (f.featured!.items) return pass(`You feature ${featuredSummary(f.featured!)}${media ? `, and have ${media}` : ''}.`);
      return media
        ? pass(`There is no Featured section, but you have ${media}.`)
        : improve(
            'There is no Featured section, and your recent roles have no media.',
            'Feature an article, a post, a talk or a project link at the top of your profile, or attach media to a recent role; either shows your work instead of describing it.',
          );
    },
  },
  {
    id: 'extras.website',
    section: 'extras',
    weight: 1,
    bonus: true,
    title: 'Website or profile button',
    needs: ['contact'],
    check: (f) => {
      const seen = [f.contactFields!.includes('Website') && 'Your contact info lists a website', f.customButton && `Your profile has a "${f.customButton}" button`].filter(Boolean);
      return seen.length
        ? pass(`${seen.join('. ')}.`)
        : improve(
            'Your contact info has no website, and your profile has no custom button.',
            'Add a website, portfolio or blog to your contact info, or a custom button to your profile, so visitors can see your work beyond LinkedIn.',
          );
    },
  },
];
