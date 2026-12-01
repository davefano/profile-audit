# Architecture

Layers, kept apart so each can change without the others.

```
packages/core/src/
  linkedin/     data layer: fetch, parse, describe a profile. Never judges anything.
  audit/        rules: ProfileFacts in, findings out. Never fetches.
  career/       Experience and Education as dates and tenure. Never fetches, never scores.

apps/extension/lib/
  runtime.ts    typed messaging between extension contexts
  linkedin/     the extension's LinkedIn bridge (feature-free)
  audit/        the audit feature: read the active profile, run the rules
  panel/        the UI: an Audit tab and a Career tab over one read
```

`packages/core/test/layers.test.ts` fails if `src/linkedin` imports anything
outside itself, or if `src/audit` imports anything but its own files and the
profile facts types. `apps/extension/test/layers.test.ts` fails if
`lib/linkedin` imports anything but the LinkedIn layer and the runtime.

## The LinkedIn data layer (`@profile-audit/core/linkedin`)

Copied from Fake Profile Reporter's `packages/core/src/linkedin` (commit
7c80425), keeping the profile half. Its endpoint notes live there, in
`docs/linkedin-data-sources.md`.

| Module | What it gives you |
|---|---|
| `session.ts` | `createSession({ fetch, base, csrf })`: `voyager()`, `rsc()`, `html()`, signed in. |
| `endpoints.ts` | Every URL and query ID, in one place, because LinkedIn changes them. |
| `target.ts` | `profileSlugFromUrl(url)`. |
| `profile/` | `captureProfile()` → raw snapshot (12 requests); `extractProfileFacts()` → `ProfileFacts`. |
| `ids.ts`, `join-estimate.ts` | Member IDs from profile IDs; account age; post times from post IDs. |

Added here: `ProfileFacts` carries each role's description, location and
employment type, education descriptions, and counts of certifications,
projects, volunteering, honors and organizations.

Signed-in calls must run in a `www.linkedin.com` page context. In the
extension that is the content script, reached through `lib/linkedin/client.ts`:

```ts
const tab = await activeLinkedInTab();
const { facts } = await linkedin.profile(tab.profileSlug, { tab });
```

## The audit (`@profile-audit/core/audit`)

`auditProfile(facts, now)` runs every rule in `RULES` (`rules.ts`) and returns
an `AuditReport`: findings with a status (`pass`, `improve`, `not_checked`),
a 0–100 score (earned weight over checked weight, core rules only) and a
level. What the rules check, and why, is in [rubric.md](rubric.md).

A rule is `{ id, section, weight, bonus?, title, needs, check }`:

- `needs` names the parts of the capture it reads (`profile`, `about`,
  `connections`, `activity`, `featured`, `recommendations`, `skills` for the
  full skills list, `contact` for contact info and the top card). If one failed to load, the rule is reported as
  not checked and kept out of the score.
- `check(facts, now)` returns `{ pass, detail, tip, share? }`, or `null` when
  the rule doesn't apply (no headline means no headline-length rule). `share`
  (0–1) is partial credit for a rule judged on many items: a failing check
  earns `weight × share`. Each finding carries the `credit` it earned (1 for a
  pass). The every-role rules use `everyRole()` in `rules.ts`.
- `weight` is 1 (nice to have), 2 (matters) or 3 (fundamental).
- `needsToFail` names parts needed only to fail: a pass stands without them,
  and a fail without them is not checked. A visible photo passes even when the
  About dialog didn't load; only that dialog can confirm there is none.
- `essential: true` marks a core rule every profile should pass: failing it
  caps the level at `good` and lists it in the report's `capped`.
- `bonus: true` keeps a rule out of the score. The level is `standout` when the
  score is 90 or more and every bonus rule passes (one that wasn't checked
  counts as not passed).
- `id` is stable once shipped: saved audits and AI suggestions key on it.

To add a rule, add it to `RULES` and a case to `packages/core/test/audit.test.ts`;
the complete-profile test must still pass every rule.

### What a capture reads

`captureProfile()` reads the whole profile, one request at a time with a short
pause between them (12 requests, about 10 seconds):

| Request | Gives |
|---|---|
| full profile (voyager) | identity, photo, banner, headline, About, education, section totals |
| position groups (voyager, paged) | every role and its media count; the full profile stops at 10 companies |
| skills (voyager) | every skill's name; the full profile stops at 20 |
| skills details (RSC pager) | each skill's endorsement count (summed, and how many skills have one) |
| recommendations received (voyager) | how many recommendations others wrote |
| cards above Activity (RSC) | About with its real line breaks, and Featured (items, types) |
| Contact info overlay (RSC) | which contact details are shared; only the labels are kept |
| Activity card (RSC) | recent posts and followers |
| profile page HTML | connection and follower counts, custom button, Open to Work |
| About-this-member dialog (RSC) | join date, verifications |
| following state, resolve (voyager) | exact followers, profile ID |

Experience is paged by company group, by however many groups each page
returned. Each group lists up to 20 roles and says how many it has, so the
facts know whether `positions` is every role (`positionsComplete`). When it
isn't (a page failed, a group or the list holds fewer than it says), the
every-role rules are not checked; the others use the roles that loaded (the
full profile's and the pages', each once), and
`experience.results` needs every role only to fail. Each role a group lists
must come through as a role, not a bare reference. When
the slug doesn't resolve, the profile ID comes from the full profile.

The About dialog counts as loaded only when its English headings ("Joined
LinkedIn", "Verifications") are there, so another language reads as unknown
rather than as "no verifications" or "no photo". A verification is a label
with a "Verified using…" line, or one of LinkedIn's kinds on its own
("Identity", "Workplace", "Education"). A list with neither those nor the "no
verifications" line, with both, or without its closing "Learn more" reads as
unknown too.

The Activity card shows posts only. When none is from the last 30 days, the
capture also reads the member's Comments tab (comment IDs encode when they
were written) and, if that has nothing recent either, the Reactions tab (the
reacted-to post's date bounds the reaction). Those pages are 10–30 MB, so only
their IDs are kept.

RSC cards are UI text in the viewer's language; Featured, the contact labels
and the custom button are found by their English text. Featured link items
carry no type label, so the item count is a lower bound. Open to Work is read
from the top card's status line ("Open to work · …", what the member sees on
their own profile) or the #OPENTOWORK photo frame. Not read yet: Services
(no example profile with it yet).

The panel shows what was read in an "On the profile" grid. Open to Work isn't
scored; contact info and the custom button count toward `extras.website`, and
role media toward `extras.featured`.

The profile API sometimes drops About's line breaks; `summaryLines` takes the
card's lines then, and the About rules fall back to reading "sentence.Capital"
as a break only when neither source kept them (`aboutLines()` in `rules.ts`).

## The career description (`@profile-audit/core/career`)

`describeCareer(facts, now)` turns `positions` and `educations` into a
`Career`: dated roles grouped by company, schools, months in work, overlaps,
gaps of two months or more, average and longest stay, cities, and a per-month
grid from the first year to now. It reads the same capture as the audit (no
extra requests) and feeds nothing into the score; the Career tab describes,
it doesn't judge. `packages/core/test/layers.test.ts` holds it to the same
rule as the audit: its own files and the profile facts types only.

- A role is `work`, `side` (Part-time, Self-employed, Freelance or Contract)
  or `intern`. LinkedIn often leaves the employment type empty, so
  "freelance" and "intern" are also read from the title.
- Average and longest count companies with a main (`work`) role only, so a
  part-time board seat or an internship doesn't win "longest".
- Dates are months. A year-only start counts from January, a year-only end to
  December. A role without a start date is listed under the charts as left
  out, never guessed.
- A school without a name (LinkedIn sometimes returns none) is labelled by its
  degree or field.

## The panel (`apps/extension/lib/panel`)

Two tabs over one read. **Audit** (`views.ts`): identity, the level, the
score and rules-passed gauges, Suggestions, Bonus, Looks good, On the profile.
**Career** (`career.ts`): year rings (a ring per year, an arc per month in
work), tenure numbers, a timeline with the current role on top, title
changes within a company, every month, and the record table. Loading, empty
and error states cover both tabs.

The look is grey cards on white, near-black in a dark colour scheme (it
follows the system; there is no picker). `theme.ts` holds both token sets and
`test/theme.test.ts` checks that `panel.css` matches them and that small text
reaches 4.5:1. Status is drawn by shape: solid passes, hollow is a
suggestion or side work. Coral is the only hue, used for the first suggestion
and for "now". Career charts draw at 1:1 with the card's width and redraw when
the side panel is resized, so their labels stay legible.

## Planned: AI suggestions

Bring your own key, for OpenRouter. Not built yet. The intended shape:

- `packages/core/src/coach/`: builds prompts from `ProfileFacts` and the
  `improve` findings (one prompt per section: headline, About, a role) and
  parses the model's answer. Pure, like `audit/`; it never fetches.
- `apps/extension/lib/coach/`: the key in `browser.storage.local`, the model
  choice, and the call to `https://openrouter.ai/api/v1/chat/completions`,
  with an optional host permission for openrouter.ai requested when the key
  is saved.
- The panel shows a "Draft with AI" action on a finding. Drafts are text to
  copy; the extension never edits the profile.
- Profile text goes only to OpenRouter, only when the member asks for a draft.
