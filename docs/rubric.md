# Rubric

What the audit checks, in the order a reviewer would go down a profile. These
are rules of thumb from reviewing profiles, not LinkedIn requirements. Each row
is a rule in `packages/core/src/audit/rules.ts`.

## Core: what makes a good profile

The score is the earned weight over the checked weight of these rules. A rule
judged on every role earns the share of roles that pass it: 10 of 15 roles
filled out earns 2/3 of its weight. It counts as passed only when every role
passes, and its tip lists the roles still to fix. These rules wait for every
role: when the Experience list didn't fully load, they're not checked.

| Rule | Passes when | Weight |
|---|---|---|
| `basics.custom_url` | The URL doesn't end in a generated code | 2 |
| `photo.present` | There is a profile photo. Essential: without one the level is at most "good" | 3 |
| `photo.banner` | The background isn't LinkedIn's default | 2 |
| `headline.present` | There is a headline | 3 |
| `headline.length` | It uses at least 160 of its 220 characters | 2 |
| `headline.no_asks` | It doesn't ask for a job ("aspiring", "seeking", "looking for", "open to work"…) | 2 |
| `about.present` | There is an About section | 3 |
| `about.metrics_up_front` | A number appears in its first three lines, before "see more" | 2 |
| `experience.descriptions` | Every role is fully filled out: a description of 100+ characters, a location, an employment type and a start date (by share) | 2 |
| `experience.bullets` | Every described role is written as bullet points (by share) | 2 |
| `experience.company_pages` | Every role links to a company page, so its logo shows (by share) | 2 |
| `network.connections` | 500 or more connections | 2 |
| `activity.recent` | A post, comment or reaction in the last 30 days | 2 |
| `skills.count` | 30 or more skills, so the profile is findable | 2 |
| `skills.headline` | Every term in the headline has a matching skill | 1 |

`skills.headline` splits the headline into parts at separators (`|`, `·`,
` - `, `:`, "at", `@`…) and skips a part written as a sentence ("I help…").
The rest split into items at commas, slashes and `&`. An item with one to
three topic words is a term; stop words, seniority words ("senior", "lead"),
words under three letters (acronyms like "AI" excepted) aren't topic words,
and an item with a number (a result) or a web address isn't a term. Company
names are left out, by name or initials ("DCAA"). Skills and certification
names back up a term when each of its topic words appears in one, matched
loosely ("engineer" and "Software Engineering", "Postgres" and "PostgreSQL",
"QA" and "Quality Assurance"), or when the term ends in a whole name
("Illinois CPA" and "CPA"). The rule waits for the full skills list, and
lists the terms with no matching skill as a suggestion. A headline with no
terms isn't judged.

Every profile should have a photo, so `photo.present` is essential: when it
fails, the profile rates no higher than "good", whatever its score. A photo
can be hidden from viewers outside the member's network; the About-this-profile
dialog still lists it then, so that counts as a photo. When that dialog didn't
load, a missing photo can't be confirmed, so the rule is not checked and caps
nothing.

Smaller checks that round these out, weight 1 unless noted: location,
industry, verification, a photo less than five years old, a headline that is
more than the job title, an About section in short paragraphs, experience
listed (3), a current role (2), numbers in role descriptions, and education.

## Bonus: what makes it stand out

Not needed for a good profile, so they don't count toward the score. A profile
that scores 90 or more and passes every bonus rule is a standout profile.

| Rule | Passes when |
|---|---|
| `extras.sections` | It lists projects, certifications, languages and volunteering |
| `extras.recommendations` | 2 or more recommendations received, or endorsements on at least 5 skills |
| `extras.featured` | A Featured section (articles, posts, links or media), or media on one of the 3 latest roles |
| `extras.website` | A website in contact info, or a custom profile button |

Open to Work and gaps between roles aren't scored: whether to show either is
the member's call.
