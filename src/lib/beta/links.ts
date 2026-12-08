// =============================================================================
// PlayStake — Tracked links to the beta form
// =============================================================================
// Each social profile's bio links to the beta form with its own utm_source,
// so the funnel page can show which platform sign-ups came from. The form
// reads these from the page address when it's submitted; nothing is stored on
// the visitor's device.
// =============================================================================

import { SITE_URL } from "@/lib/seo";

export interface TrackedLink {
  label: string;
  url: string;
}

function betaLink(source: string, medium: string, campaign: string): string {
  const params = new URLSearchParams({ utm_source: source, utm_medium: medium, utm_campaign: campaign });
  return `${SITE_URL}/?${params.toString()}#join`;
}

export const BETA_BIO_LINKS: TrackedLink[] = [
  { label: "Instagram bio", url: betaLink("instagram", "social", "bio") },
  { label: "TikTok bio", url: betaLink("tiktok", "social", "bio") },
];

/** The utm_* values on the current page, for the beta form to send with a sign-up. */
export function currentUtm(): { utmSource?: string; utmMedium?: string; utmCampaign?: string } {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const value = (key: string) => params.get(key)?.trim() || undefined;
  return {
    utmSource: value("utm_source"),
    utmMedium: value("utm_medium"),
    utmCampaign: value("utm_campaign"),
  };
}
