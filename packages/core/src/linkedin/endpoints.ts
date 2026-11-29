// LinkedIn's internal endpoints. Unofficial and versioned: when LinkedIn ships a
// new web build, query IDs and decoration versions can change. Keep them here.
// See docs/linkedin-data-sources.md.

export const endpoints = {
  /** Slug or profile ID → fsd_profile URN + versionTag. */
  resolve: (memberIdentity: string) =>
    `/voyager/api/graphql?includeWebMetadata=true&variables=(memberIdentity:${encodeURIComponent(memberIdentity)})` +
    '&queryId=voyagerIdentityDashProfiles.b5c27c04968c409fc0ed3546575b9b7a',

  /** Full profile: identity, flags, photos, positions, education, skills. */
  fullProfile: (slug: string) =>
    `/voyager/api/identity/dash/profiles?q=memberIdentity&memberIdentity=${encodeURIComponent(slug)}` +
    '&decorationId=com.linkedin.voyager.dash.deco.identity.profile.FullProfileWithEntities-93',

  /** Exact follower count. */
  followingState: (profileId: string) =>
    `/voyager/api/feed/dash/followingStates/urn:li:fsd_followingState:urn:li:fsd_profile:${profileId}`,

  /** Server-rendered profile page; we only keep its connection/follower count text. */
  profilePage: (slug: string) => `/in/${encodeURIComponent(slug)}/`,

  /** Every role, grouped by company. The full profile includes only the first 10 groups. */
  positionGroups: (profileId: string, start = 0, count = 50) =>
    `/voyager/api/identity/dash/profilePositionGroups?q=viewee&profileUrn=${encodeURIComponent(`urn:li:fsd_profile:${profileId}`)}` +
    `&decorationId=com.linkedin.voyager.dash.deco.identity.profile.FullProfilePositionGroup-61&start=${start}&count=${count}`,

  /** Every skill's name. The full profile includes only the first 20. */
  skills: (profileId: string, start = 0, count = 100) =>
    `/voyager/api/identity/dash/profileSkills?q=viewee&profileUrn=${encodeURIComponent(`urn:li:fsd_profile:${profileId}`)}&start=${start}&count=${count}`,

  /** Recommendations the member received and shows; `paging.total` counts them. */
  recommendationsReceived: (profileId: string) =>
    `/voyager/api/identity/dash/recommendations?q=received&profileUrn=${encodeURIComponent(`urn:li:fsd_profile:${profileId}`)}` +
    '&recommendationStatuses=List(VISIBLE)&start=0&count=100',

  /** A recent-activity tab, server-rendered. Large (10–30 MB): fetched only when needed. */
  recentActivity: (slug: string, tab: 'comments' | 'reactions') => `/in/${encodeURIComponent(slug)}/recent-activity/${tab}/`,

};

const ABOUT_SCREEN = 'com.linkedin.sdui.flagshipnav.trustverifications.ProfileVerificationDetailsDialog';

/** "About this member" dialog: join date, verifications, recent photo/contact changes. */
export function aboutRequest(profileId: string, slug: string) {
  return {
    url: `/flagship-web/rsc-action/actions/navigation?screenId=${ABOUT_SCREEN}&sduiid=${ABOUT_SCREEN}`,
    body: {
      clientArguments: {
        $type: 'proto.sdui.actions.requests.RequestedArguments',
        requestedStateKeys: [],
        payload: {
          vieweeProfileId: profileId,
          entryPoint: 6,
          profileRefreshKey: slug,
          triggerRefKey: `ProfileVerificationTriggerRef-${slug}`,
        },
        requestMetadata: { $type: 'proto.sdui.common.RequestMetadata' },
        states: [],
        screenId: ABOUT_SCREEN,
        knownTemplateIds: [],
      },
      isModal: true,
    },
  };
}

/** Profile cards, each a server-rendered component. */
export const PROFILE_CARDS = {
  /** Recent post IDs (which encode timestamps) and the follower count. */
  activity: 'profileCardsActivity',
  /** About, with its line breaks, and Featured. */
  aboveActivity: 'profileCardsAboveActivity',
} as const;

export function profileCardRequest(card: keyof typeof PROFILE_CARDS, slug: string) {
  const id = `com.linkedin.sdui.generated.profile.dsl.impl.${PROFILE_CARDS[card]}`;
  return {
    url: `/flagship-web/rsc-action/actions/component?componentId=${id}&sduiid=${id}`,
    body: {
      componentId: id,
      clientArguments: {
        payload: { isSelfView: false, vanityName: slug },
        states: [],
        requestMetadata: { $type: 'proto.sdui.common.RequestMetadata' },
        screenId: 'com.linkedin.sdui.flagshipnav.home.Home',
        knownTemplateIds: [],
      },
    },
  };
}

const SKILLS_PAGER = 'com.linkedin.sdui.pagers.profile.details.skills';

/** The skills details list, every skill with its endorsement count, in one page. */
export function skillsDetailsRequest(slug: string, profileId: string, count = 100) {
  const args = {
    $type: 'proto.sdui.actions.requests.RequestedArguments',
    requestedStateKeys: [],
    payload: { vanityName: slug, profileId, start: 0, count, filter: 'ProfileSkillCategory_ALL' },
    requestMetadata: { $type: 'proto.sdui.common.RequestMetadata' },
  };
  return {
    url: `/flagship-web/rsc-action/actions/pagination?sduiid=${SKILLS_PAGER}`,
    body: {
      pagerId: SKILLS_PAGER,
      clientArguments: { ...args, states: [], screenId: 'com.linkedin.sdui.flagshipnav.profile.ProfileSkillDetails', knownTemplateIds: [] },
      paginationRequest: {
        $type: 'proto.sdui.actions.requests.PaginationRequest',
        pagerId: SKILLS_PAGER,
        trigger: { $case: 'itemDistanceTrigger', itemDistanceTrigger: { $type: 'proto.sdui.actions.requests.ItemDistanceTrigger', preloadDistance: 3, preloadLength: 250 } },
        retryCount: 2,
        requestedArguments: args,
      },
    },
  };
}

const CONTACT_SCREEN = 'com.linkedin.sdui.flagshipnav.profile.ProfileContactDetailsOverlay';

/** The "Contact info" overlay: Website, Email, Phone and the like, label then value. */
export function contactInfoRequest(slug: string) {
  return {
    url: `/flagship-web/rsc-action/actions/navigation?screenId=${CONTACT_SCREEN}&sduiid=${CONTACT_SCREEN}`,
    body: {
      clientArguments: {
        $type: 'proto.sdui.actions.requests.RequestedArguments',
        requestedStateKeys: [],
        payload: { vanityName: slug, givenName: '', familyName: '', isVanityNameResolved: true },
        requestMetadata: { $type: 'proto.sdui.common.RequestMetadata' },
        states: [],
        screenId: CONTACT_SCREEN,
        knownTemplateIds: [],
      },
      isModal: true,
    },
  };
}
