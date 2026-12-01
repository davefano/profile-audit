// The audit feature: read the profile in the active tab and run the rules on it.

import { auditProfile, type AuditReport } from '@profile-audit/core/audit';
import { describeCareer, type Career } from '@profile-audit/core/career';
import type { ProfileFacts } from '@profile-audit/core/linkedin';
import { activeLinkedInTab, linkedin } from '@/lib/linkedin/client';

export interface AuditResult {
  slug: string;
  name: string | null;
  headline: string | null;
  photoUrl: string | null;
  capturedAt: number;
  report: AuditReport;
  /** Payloads that failed to load; their rules show as "not checked". */
  errors: Record<string, string>;
  /** What the profile has, shown beside the findings. */
  details: ProfileDetails;
  /** Experience and Education as dates, for the Career tab. Null when the profile record didn't load. */
  career: Career | null;
}

/** Counts and settings read from the profile; null where that part didn't load. */
export interface ProfileDetails {
  roles: number;
  roleMedia: number;
  skills: number;
  endorsements: number | null;
  endorsedSkills: number | null;
  recommendations: number | null;
  featured: ProfileFacts['featured'];
  contactFields: string[] | null;
  customButton: string | null;
  openToWork: boolean | null;
}

function details(f: ProfileFacts): ProfileDetails {
  return {
    roles: f.positions.length,
    roleMedia: f.positions.reduce((n, p) => n + p.media, 0),
    skills: f.skillCount,
    endorsements: f.endorsements,
    endorsedSkills: f.endorsedSkills,
    recommendations: f.recommendationsReceived,
    featured: f.featured,
    contactFields: f.contactFields,
    customButton: f.customButton,
    openToWork: f.openToWork,
  };
}

/** The profile slug in the active tab, or null when the tab isn't a LinkedIn profile. */
export async function activeProfileSlug(): Promise<string | null> {
  return (await activeLinkedInTab())?.profileSlug ?? null;
}

export async function auditActiveProfile(): Promise<AuditResult | null> {
  const tab = await activeLinkedInTab();
  if (!tab?.profileSlug) return null;
  const { slug, facts, capturedAt, errors } = await linkedin.profile(tab.profileSlug, { tab });
  return {
    slug,
    name: [facts.firstName, facts.lastName].filter(Boolean).join(' ') || null,
    headline: facts.headline,
    photoUrl: facts.photoUrl,
    capturedAt,
    report: auditProfile(facts, capturedAt),
    errors,
    details: details(facts),
    career: facts.profileLoaded ? describeCareer(facts, capturedAt) : null,
  };
}
