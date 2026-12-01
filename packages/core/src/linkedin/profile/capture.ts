// Captures a RawSnapshot (the raw payloads) for one profile. Signed in, so it
// must run in a www.linkedin.com page context. Makes 12 requests, a short pause
// apart, plus up to 2 large activity pages when posts show no recent activity;
// keep usage to one profile at a time. Turn it into facts with extractProfileFacts().

import { aboutRequest, contactInfoRequest, endpoints, profileCardRequest, skillsDetailsRequest } from '../endpoints';
import { errorText } from '../errors';
import { postTimestampMs, profileIdFromUrn } from '../ids';
import { sessionFrom, type ReaderOptions } from '../session';
import { postIds } from '../rsc';
import { commentIds, contactLabels, parseActivity, parseMutual, parseTopCard, profileIdInFullProfile, resolvedProfile } from './facts';
import { SNAPSHOT_SCHEMA, type RawSnapshot } from './snapshot';

export interface CaptureOptions extends ReaderOptions {
  /** The Activity card is several MB; skip it when you don't need activity. */
  includeActivity?: boolean;
  /** Pause between requests, so a capture reads at a human pace. */
  pauseMs?: number;
}

/** Comments and reactions are looked up only when no post is this recent. */
export const RECENT_ACTIVITY_MS = 30 * 86_400_000;

export async function captureProfile(slug: string, opts: CaptureOptions = {}): Promise<RawSnapshot> {
  const s = sessionFrom(opts);
  const snap: RawSnapshot = { schema: SNAPSHOT_SCHEMA, capturedAt: Date.now(), slug, profileId: null, payloads: {}, errors: {} };
  const pause = opts.pauseMs ?? 400;
  let first = true;
  const attempt = async <K extends keyof RawSnapshot['payloads']>(key: K, fn: () => Promise<RawSnapshot['payloads'][K]>) => {
    if (!first && pause) await new Promise((r) => setTimeout(r, pause));
    first = false;
    try {
      snap.payloads[key] = await fn();
    } catch (e) {
      snap.errors[key] = errorText(e);
    }
  };

  await attempt('resolve', () => s.voyager(endpoints.resolve(slug)));
  snap.profileId = profileIdFromUrn(resolvedProfile(snap.payloads.resolve)?.entityUrn);

  await attempt('fullProfile', () => s.voyager(endpoints.fullProfile(slug)));
  // The full profile names the profile ID too, so a failed resolve doesn't skip the requests that need it.
  snap.profileId ??= profileIdInFullProfile(snap.payloads.fullProfile, slug);
  await attempt('profilePageCounts', async () => {
    const html = await s.html(endpoints.profilePage(slug));
    // The number and the word can sit in separate elements:
    // <p>500+</p></div>…<p>connections</p>. Normalise to "500+ connections".
    const re = />\s*([\d,.]+\+?)\s*(?:<[^>]{0,300}>\s*){0,8}(connections?|followers?)\b|([\d,.]+\+?)\s+(connections?|followers?)\b/g;
    // "Avery and Quinn are mutual connections", "Sam, Lee, and 12 other mutual connections".
    // Names are wrapped in inline tags (<strong>Avery</strong> and <strong>Quinn</strong> …), so
    // take the whole run of text and inline tags, then strip the tags.
    const run = />((?:[^<]|<\/?(?:strong|span|b|em)\b[^>]*>){0,800}?\bmutual connections?)/.exec(html)?.[1];
    snap.payloads.profilePageMutualCount = run ? parseMutual(run.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()) : null;
    snap.payloads.profilePageTopCard = parseTopCard(html);
    return [...new Set([...html.matchAll(re)].map((m) => `${m[1] ?? m[3]} ${m[2] ?? m[4]}`))];
  });

  if (snap.profileId) {
    const profileId = snap.profileId;
    await attempt('followingState', () => s.voyager(endpoints.followingState(profileId)));
    await attempt('about', () => s.rsc(aboutRequest(profileId, slug)));
    await attempt('positionGroups', async () => {
      // Page by the groups each page returned, in case LinkedIn sends fewer than asked.
      // The facts check the pages hold every group and role before the rules trust them.
      const pages: unknown[] = [];
      for (let start = 0; pages.length < 4; ) {
        if (pages.length && pause) await new Promise((r) => setTimeout(r, pause));
        const page = await s.voyager(endpoints.positionGroups(profileId, start, 50));
        pages.push(page);
        const data = (page as { data?: { paging?: { total?: unknown }; '*elements'?: unknown } } | null)?.data;
        const n = Array.isArray(data?.['*elements']) ? data['*elements'].length : 0;
        start += n;
        if (!n || typeof data?.paging?.total !== 'number' || start >= data.paging.total) break;
      }
      return pages;
    });
    await attempt('skills', () => s.voyager(endpoints.skills(profileId)));
    await attempt('skillsDetails', () => s.rsc(skillsDetailsRequest(slug, profileId)));
    await attempt('recommendations', () => s.voyager(endpoints.recommendationsReceived(profileId)));
  } else {
    for (const k of ['followingState', 'about', 'positionGroups', 'skills', 'skillsDetails', 'recommendations'] as const) snap.errors[k] = 'no profileId';
  }
  await attempt('aboveActivityCard', () => s.rsc(profileCardRequest('aboveActivity', slug)));
  await attempt('contactFields', async () => contactLabels(await s.rsc(contactInfoRequest(slug))));
  if (opts.includeActivity !== false) {
    await attempt('activity', () => s.rsc(profileCardRequest('activity', slug)));
    // The Activity card shows posts only. A member who comments or reacts
    // without posting is active too, so look there when posts are stale.
    const recent = (at: number | null | undefined) => !!at && snap.capturedAt - at <= RECENT_ACTIVITY_MS;
    if (snap.payloads.activity != null && !recent(parseActivity(snap.payloads.activity).newestAt)) {
      await attempt('recentCommentIds', async () => commentIds(await s.html(endpoints.recentActivity(slug, 'comments'))));
      const newestComment = Math.max(0, ...(snap.payloads.recentCommentIds ?? []).map(postTimestampMs));
      if (!recent(newestComment)) await attempt('recentReactedPostIds', async () => postIds(await s.html(endpoints.recentActivity(slug, 'reactions'))));
    }
  }

  return snap;
}
