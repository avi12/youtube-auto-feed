// The guide is the payload the sidebar is built from. Its subscriptions section lists every channel
// the viewer follows: a handful of entries inline and the rest behind the "Show more" expander.
// That section is either one of its own or a collapsible entry of the main section, headed by the feed's link.

export interface InnerTubeGuideChannelEntry {
  navigationEndpoint?: {
    browseEndpoint?: {
      browseId?: string;
      canonicalBaseUrl?: string;
    };
  };
}

export interface InnerTubeGuideItem {
  guideEntryRenderer?: InnerTubeGuideChannelEntry;
  guideCollapsibleEntryRenderer?: {
    expandableItems?: { guideEntryRenderer?: InnerTubeGuideChannelEntry }[];
  };
}

export interface InnerTubeGuideResponse {
  items?: {
    guideSubscriptionsSectionRenderer?: {
      items?: InnerTubeGuideItem[];
    };
    guideSectionRenderer?: {
      items?: {
        guideCollapsibleSectionEntryRenderer?: {
          headerEntry?: { guideEntryRenderer?: InnerTubeGuideChannelEntry };
          sectionItems?: InnerTubeGuideItem[];
        };
      }[];
    };
  }[];
}
