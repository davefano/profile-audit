// The audit's vocabulary: rules read ProfileFacts and return findings.

import type { ProfileFacts } from '../linkedin/profile/facts';

export type Section = 'basics' | 'photo' | 'headline' | 'about' | 'experience' | 'education' | 'skills' | 'activity' | 'network' | 'extras';

export const SECTION_LABELS: Record<Section, string> = {
  basics: 'Basics',
  photo: 'Photo and banner',
  headline: 'Headline',
  about: 'About',
  experience: 'Experience',
  education: 'Education',
  skills: 'Skills',
  activity: 'Activity',
  network: 'Network',
  extras: 'Extra sections',
};

/**
 * Parts of a capture a rule depends on. If a part failed to load, the rule is
 * "not checked": a failed request is never reported as a weak profile.
 */
export type Part = 'profile' | 'about' | 'connections' | 'activity' | 'featured' | 'recommendations' | 'skills' | 'contact' | 'roles';

/** What a rule found. `null` from a check means the rule doesn't apply to this profile. */
export interface Check {
  pass: boolean;
  /** What was seen, in a sentence: "Your headline is 34 characters." */
  detail: string;
  /** What to do about it. Shown when the check doesn't pass. */
  tip?: string;
  /**
   * For a rule that judges many items (every role), the share that passes, 0–1.
   * A failing check earns its weight times this share; without it, nothing.
   */
  share?: number;
}

export interface Rule {
  /** Stable, dotted: "headline.length". AI suggestions and saved audits key on it. */
  id: string;
  section: Section;
  /** 1 = nice to have, 2 = matters, 3 = fundamental. */
  weight: 1 | 2 | 3;
  /**
   * A bonus rule isn't needed for a good profile, so it stays out of the score.
   * Passing every bonus rule on top of a strong score is what makes a standout profile.
   */
  bonus?: true;
  /**
   * A core rule every profile should pass. Failing it caps the level at
   * `good`, whatever the score. Not checked caps nothing.
   */
  essential?: true;
  title: string;
  needs: Part[];
  /** Parts needed only to fail: a pass stands without them, a fail without them is not checked. */
  needsToFail?: Part[];
  check(facts: ProfileFacts, now: number): Check | null;
}

export type Status = 'pass' | 'improve' | 'not_checked';

export interface Finding {
  id: string;
  section: Section;
  weight: number;
  bonus: boolean;
  essential: boolean;
  title: string;
  status: Status;
  detail: string;
  tip?: string;
  /** The share of the weight earned: 1 for a pass, 0–1 for an improve with partial credit, 0 otherwise. */
  credit: number;
}

export interface AuditReport {
  /** 0–100: earned weight over checked weight, core rules only; a rule judged by share earns part of its weight. Null when nothing could be checked. */
  score: number | null;
  /** `standout`: a score of 90+ and every bonus rule passes. A failed essential rule caps it at `good`. */
  level: 'standout' | 'strong' | 'good' | 'needs_work' | null;
  /** Essential rules that failed, which hold the level at `good` or below. */
  capped: Finding[];
  findings: Finding[];
}
