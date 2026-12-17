// =============================================================================
// PlayStake — Esports structured data (JSON-LD)
// =============================================================================
// BreadcrumbList on every esports page, FAQPage on the hubs, SportsEvent on
// event pages. Everything here mirrors what the page visibly shows.
// =============================================================================

import type { FaqItem } from "@/lib/faq";
import { SITE_URL } from "@/lib/seo";
import { isoDay } from "./format";
import type { EsportsEventView } from "./types";

export interface Crumb {
  name: string;
  path: `/${string}`;
}

export function absoluteUrl(path: `/${string}`): string {
  return new URL(path, `${SITE_URL}/`).toString();
}

export function breadcrumbListJsonLd(crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  };
}

export function faqPageJsonLd(faqs: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

export function sportsEventJsonLd(event: EsportsEventView, input: { path: `/${string}`; description: string }) {
  const url = absoluteUrl(input.path);
  const location = event.online
    ? // Online events have no venue: point at the first source, else this page.
      { "@type": "VirtualLocation", url: event.sources[0]?.url ?? url }
    : event.location
      ? { "@type": "Place", name: event.location, address: event.location }
      : undefined;

  return {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: event.name,
    description: input.description,
    url,
    sport: event.gameName,
    startDate: isoDay(event.startDate),
    ...(event.endDate ? { endDate: isoDay(event.endDate) } : {}),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: event.online
      ? "https://schema.org/OnlineEventAttendanceMode"
      : "https://schema.org/OfflineEventAttendanceMode",
    ...(location ? { location } : {}),
    ...(event.organiser ? { organizer: { "@type": "Organization", name: event.organiser } } : {}),
  };
}

/** For <script type="application/ld+json">: "<" escaped so content can't close the tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
