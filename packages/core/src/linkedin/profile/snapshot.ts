// A raw snapshot is everything we captured for one profile at one moment,
// unparsed. It's what gets archived (e.g. to R2), so parsers can be improved
// and re-run over history later.

export const SNAPSHOT_SCHEMA = 1;

export interface RawSnapshot {
  schema: typeof SNAPSHOT_SCHEMA;
  capturedAt: number;
  /** Slug as requested (may differ from the canonical publicIdentifier). */
  slug: string;
  profileId: string | null;
  payloads: {
    resolve?: unknown;
    fullProfile?: unknown;
    followingState?: unknown;
    /** RSC flight text of the About-this-member dialog. */
    about?: string;
    /** RSC flight text of the profile Activity card. */
    activity?: string;
    /** RSC flight text of the cards above Activity: About and Featured. */
    aboveActivityCard?: string;
    /** Pages of every role (the full profile stops at 10 companies). */
    positionGroups?: unknown[];
    /** Every skill's name. */
    skills?: unknown;
    /** RSC flight text of the skills details list, with endorsement counts. */
    skillsDetails?: string;
    /** Recommendations received. */
    recommendations?: unknown;
    /**
     * IDs of recent comments (which encode when they were written), and of posts
     * the member reacted to. Fetched only when posts show no recent activity;
     * only the IDs are kept, since the pages are 10–30 MB.
     */
    recentCommentIds?: string[];
    recentReactedPostIds?: string[];
    /**
     * Which contact details the member shares ("Website", "Email", …). Only the
     * labels are kept: the values are personal and never leave the tab.
     */
    contactFields?: string[];
    /** From the profile page's top card: the custom button's label, and whether Open to Work shows. */
    profilePageTopCard?: { customButton: string | null; openToWork: boolean };
    /** Count phrases found in the profile page HTML, e.g. ["500+ connections"]. */
    profilePageCounts?: string[];
    /**
     * Connections the viewer shares with the profile. Only the count is kept:
     * the page's text names the viewer's contacts, which must not leave the tab.
     */
    profilePageMutualCount?: number | null;
  };
  /** Per-payload fetch failures, keyed like `payloads`. */
  errors: Record<string, string>;
}
