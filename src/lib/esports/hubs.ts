// =============================================================================
// PlayStake — Esports hub copy
// =============================================================================
// Text for /esports and the two hub pages. Keep it factual and neutral: what
// the competitive scene is and what these pages list. Nothing about prizes
// beyond what an event page cites, nothing about odds, winnings or outcomes,
// and no betting language. PlayStake does not offer bets on these events.
//
// Every claim must be checkable. Anything not yet checked is marked
// TODO(verify) — confirm or remove it before relying on it.
// =============================================================================

import type { FaqItem } from "@/lib/faq";
import { ESPORTS_GAMES, type EsportsGameSlug } from "./games";

export interface EsportsHub {
  slug: EsportsGameSlug;
  name: string;
  /** Search title (the site name is appended). */
  title: string;
  description: string;
  summary: string;
  /** One line for the card on /esports. */
  blurb: string;
  intro: string[];
  faqs: FaqItem[];
  /** /games/<slug>: how to play this game on PlayStake. */
  playGuideSlug: string;
  playGuideLabel: string;
  playIntro: string;
}

const CORRECTIONS =
  "We enter each event by hand from the organiser's announcements and other published sources, which are listed on the event page. If you spot a mistake, email support@playstake.org and we'll correct it.";

const NOT_PLAYSTAKE =
  "No. These tournaments are run by the game's publisher and other organisers, and PlayStake is not involved in running them. PlayStake does not offer bets on these events. On PlayStake, players play their own head-to-head matches against each other.";

const game = (slug: EsportsGameSlug) => ESPORTS_GAMES.find((entry) => entry.slug === slug)!;

export const ESPORTS_HUBS: EsportsHub[] = [
  {
    slug: "eafc",
    name: game("eafc").name,
    title: "EA SPORTS FC Esports: Tournament Results and Upcoming Events",
    description:
      "Results, final standings and upcoming events from professional EA SPORTS FC tournaments, with links to the published sources for each event.",
    summary:
      "Results and schedules from professional EA SPORTS FC tournaments, entered from published results, with the sources listed on every event.",
    blurb: "Electronic Arts' football series, played one against one.",
    intro: [
      // TODO(verify): EA SPORTS FC replaced the FIFA series in 2023 after
      // EA's licence with FIFA ended, and FC 24 was the first edition.
      "EA SPORTS FC is Electronic Arts' football video game series. It replaced EA's long-running FIFA series in 2023, after EA's licensing agreement with FIFA ended, and a new edition is released each year.",
      "Competitive EA SPORTS FC is played one against one, online or at live events, under rules set by each tournament organiser. Formats, team-building rules and prize pools differ from event to event.",
      "This page lists the tournaments we have recorded: dates, locations, final standings once an event has finished, and links to the sources each result was taken from.",
    ],
    faqs: [
      {
        id: "eafc-what-covered",
        q: "What does this page cover?",
        a: "Professional and organised EA SPORTS FC tournaments: when and where they take place, final standings once they have finished, and the published sources each result was taken from. Each event has its own page.",
      },
      {
        id: "eafc-playstake-matches",
        q: "Are these PlayStake matches?",
        a: NOT_PLAYSTAKE,
      },
      {
        id: "eafc-who-runs",
        q: "Who runs EA SPORTS FC esports?",
        // TODO(verify): the official programme is still called "EA SPORTS FC
        // Pro" for the current season.
        a: "Electronic Arts runs the official competitive programme, EA SPORTS FC Pro. Independent organisers also run tournaments under their own rules. Each event page names its organiser where it is known.",
      },
      {
        id: "eafc-corrections",
        q: "Where do the results come from?",
        a: CORRECTIONS,
      },
      {
        id: "eafc-play",
        q: "Can I play EA SPORTS FC on PlayStake?",
        a: "Yes. You can play one-against-one EA SPORTS FC 27 matches against other players, with both players streaming on Kick and an independent referee recording the result. PlayStake is in a test beta and is 21+ only.",
        links: [{ href: "/games/ea-sports-fc-27", label: "How EA SPORTS FC 27 matches work" }],
      },
    ],
    playGuideSlug: game("eafc").playGuideSlug,
    playGuideLabel: "How EA SPORTS FC 27 matches work on PlayStake",
    playIntro:
      "PlayStake hosts one-against-one EA SPORTS FC 27 matches between players. Both players stream on Kick and an independent referee watches both streams and records the result. These matches are separate from the tournaments listed here.",
  },
  {
    slug: "tekken-8",
    name: game("tekken-8").name,
    title: "Tekken 8 Esports: Tournament Results and Upcoming Events",
    description:
      "Results, final standings and upcoming events from professional Tekken 8 tournaments, with links to the published sources for each event.",
    summary:
      "Results and schedules from professional Tekken 8 tournaments, entered from published results, with the sources listed on every event.",
    blurb: "Bandai Namco's 3D fighting game, played one against one.",
    intro: [
      // TODO(verify): published by Bandai Namco Entertainment; released in
      // January 2024 on PS5, Xbox Series X|S and PC; the first Tekken was an
      // arcade game in 1994.
      "Tekken 8 is a 3D fighting game published by Bandai Namco Entertainment and released in January 2024 for PlayStation 5, Xbox Series X|S and PC. It is the eighth main game in the Tekken series, which began in arcades in 1994.",
      // TODO(verify): double elimination is the usual bracket format.
      "Competitive Tekken is played one against one. A match is made up of games, each won over several rounds, and tournament brackets are often double elimination, so a player has to lose twice to be knocked out. The exact formats are set by each organiser.",
      // TODO(verify): the Tekken World Tour is running for the current
      // season, and Tekken 8 is on the current Evo line-up.
      "Bandai Namco's official global circuit is the Tekken World Tour, and Tekken also features at major fighting game events such as Evo. This page lists the tournaments we have recorded, with dates, locations, final standings and links to the published sources.",
    ],
    faqs: [
      {
        id: "tekken-what-covered",
        q: "What does this page cover?",
        a: "Professional and organised Tekken 8 tournaments: when and where they take place, final standings once they have finished, and the published sources each result was taken from. Each event has its own page.",
      },
      {
        id: "tekken-playstake-matches",
        q: "Are these PlayStake matches?",
        a: NOT_PLAYSTAKE,
      },
      {
        id: "tekken-world-tour",
        q: "What is the Tekken World Tour?",
        // TODO(verify): the current season still qualifies players for the
        // Finals through points earned at events.
        a: "Bandai Namco Entertainment's official global tournament circuit for Tekken. Players earn points at events through the season, and the highest-ranked players qualify for the season's finals.",
      },
      {
        id: "tekken-match-format",
        q: "How is a Tekken match decided?",
        a: "A game is won by winning a set number of rounds, and a match is won by winning a set number of games. The exact numbers are set by each tournament's rules, and finals are often longer than earlier matches.",
      },
      {
        id: "tekken-corrections",
        q: "Where do the results come from?",
        a: CORRECTIONS,
      },
      {
        id: "tekken-play",
        q: "Can I play Tekken 8 on PlayStake?",
        a: "Yes. You can play one-against-one Tekken 8 matches against other players, with both players streaming on Kick and an independent referee recording the result. PlayStake is in a test beta and is 21+ only.",
        links: [{ href: "/games/tekken-8", label: "How Tekken 8 matches work" }],
      },
    ],
    playGuideSlug: game("tekken-8").playGuideSlug,
    playGuideLabel: "How Tekken 8 matches work on PlayStake",
    playIntro:
      "PlayStake hosts one-against-one Tekken 8 matches between players. Both players stream on Kick and an independent referee watches both streams and records the result. These matches are separate from the tournaments listed here.",
  },
];

export function esportsHub(slug: string): EsportsHub | null {
  return ESPORTS_HUBS.find((hub) => hub.slug === slug) ?? null;
}

/** When the copy in this file was last reviewed: the hubs' "Last updated" floor. */
export const ESPORTS_COPY_UPDATED = new Date("2026-12-11T00:00:00Z");

export const ESPORTS_INDEX = {
  title: "Esports Results and Events: EA SPORTS FC and Tekken 8",
  description:
    "Results, final standings and upcoming events from professional EA SPORTS FC and Tekken 8 tournaments, with links to the published sources for each event.",
  summary:
    "Results and schedules from professional EA SPORTS FC and Tekken 8 tournaments, entered by hand from published results, with the sources listed on every event.",
  about: [
    "These pages record professional tournaments for the two games played on PlayStake. Each event is entered by hand from the organiser's announcements and other published sources, which are listed on the event page.",
    "PlayStake is not affiliated with the games' publishers or the tournament organisers, and does not offer bets on these events. Game names are trademarks of their owners.",
  ],
};
