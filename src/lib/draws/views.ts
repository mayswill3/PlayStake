// =============================================================================
// PlayStake — What the draw pages show
// =============================================================================
// One read for /weekly-draw, the homepage card and the dashboard card. Public
// fields are safe for anyone; `me` is only filled for a signed-in user and
// only ever describes their own entry and matches.
// =============================================================================

import {
  DrawMatchStatus,
  KycStatus,
  WeeklyDrawStatus,
  type DrawGameChoice,
  type DrawMatchSource,
  type BetOutcome,
} from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { dollarsToCents } from "@/lib/utils/money";
import { MATCH_RULES_VERSION } from "@/lib/rules";
import { STREAM_GAME_CATALOGUE, isStreamGameType } from "@/lib/games/catalogue";
import { getCurrentDraw, getOrCreateDrawForWeek, isDrawOpenForEntries } from "./service";
import { nextDrawWeekStart } from "./london-time";

export interface DrawMatchSummary {
  position: number | null;
  game: string;
  playerA: string;
  playerB: string;
  status: DrawMatchStatus;
  /** Display name of the winner once played; null if level or not played. */
  winner: string | null;
  level: boolean;
}

export interface MyDrawMatch {
  id: string;
  source: DrawMatchSource;
  gameType: string;
  gameName: string;
  gamesPerMatch: number;
  prizePence: number;
  playBy: string;
  status: DrawMatchStatus;
  opponent: string;
  /** A pending start request, and who sent it. */
  startRequest: { byMe: boolean; expiresAt: string } | null;
  betId: string | null;
  live: { me: boolean; opponent: boolean };
}

export interface DrawPageData {
  serverNow: string;
  draw: {
    id: string;
    weekStart: string;
    closesAt: string;
    status: WeeklyDrawStatus;
    open: boolean;
    prizePence: number;
    gamesPerMatch: number;
    maxMatches: number;
    entryCount: number;
  };
  nextDraw: { weekStart: string; closesAt: string };
  /** The most recent draw that has run: this week's once drawn, else last week's. */
  latestResults: {
    weekStart: string;
    status: WeeklyDrawStatus;
    drawnAt: string | null;
    matches: DrawMatchSummary[];
  } | null;
  me: {
    entry: { gameChoice: DrawGameChoice; guaranteed: boolean; excluded: boolean } | null;
    requirements: { idVerified: boolean; kickConnected: boolean; matchRulesAccepted: boolean };
    matches: MyDrawMatch[];
  } | null;
}

function gameName(gameType: string): string {
  return isStreamGameType(gameType) ? STREAM_GAME_CATALOGUE[gameType].name : gameType;
}

function winnerOf(
  match: { status: DrawMatchStatus; outcome: BetOutcome | null },
  playerA: string,
  playerB: string,
): { winner: string | null; level: boolean } {
  if (match.status !== DrawMatchStatus.PLAYED) return { winner: null, level: false };
  if (match.outcome === "PLAYER_A_WIN") return { winner: playerA, level: false };
  if (match.outcome === "PLAYER_B_WIN") return { winner: playerB, level: false };
  return { winner: null, level: match.outcome === "DRAW" };
}

export async function getDrawPageData(
  userId: string | null,
  now: Date = new Date(),
): Promise<DrawPageData> {
  const draw = await getCurrentDraw(now);
  const nextDraw = await getOrCreateDrawForWeek(nextDrawWeekStart(draw.weekStart));

  const [entryCount, latest] = await Promise.all([
    prisma.drawEntry.count({ where: { drawId: draw.id } }),
    prisma.weeklyDraw.findFirst({
      where: {
        status: { in: [WeeklyDrawStatus.DRAWN, WeeklyDrawStatus.CANCELLED] },
        weekStart: { lte: draw.weekStart },
      },
      orderBy: { weekStart: "desc" },
      select: {
        weekStart: true,
        status: true,
        drawnAt: true,
        matches: {
          orderBy: { position: "asc" },
          select: {
            position: true,
            gameType: true,
            status: true,
            outcome: true,
            playerA: { select: { displayName: true } },
            playerB: { select: { displayName: true } },
          },
        },
      },
    }),
  ]);

  const data: DrawPageData = {
    serverNow: now.toISOString(),
    draw: {
      id: draw.id,
      weekStart: draw.weekStart.toISOString(),
      closesAt: draw.closesAt.toISOString(),
      status: draw.status,
      open: isDrawOpenForEntries(draw, now),
      prizePence: dollarsToCents(draw.prizeAmount),
      gamesPerMatch: draw.gamesPerMatch,
      maxMatches: draw.maxMatches,
      entryCount,
    },
    nextDraw: {
      weekStart: nextDraw.weekStart.toISOString(),
      closesAt: nextDraw.closesAt.toISOString(),
    },
    latestResults: latest
      ? {
          weekStart: latest.weekStart.toISOString(),
          status: latest.status,
          drawnAt: latest.drawnAt?.toISOString() ?? null,
          matches: latest.matches.map((match) => ({
            position: match.position,
            game: gameName(match.gameType),
            playerA: match.playerA.displayName,
            playerB: match.playerB.displayName,
            status: match.status,
            ...winnerOf(match, match.playerA.displayName, match.playerB.displayName),
          })),
        }
      : null,
    me: null,
  };

  if (!userId) return data;

  const [user, entry, matches] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        kycStatus: true,
        matchRulesVersion: true,
        kickAccount: { select: { channelSlug: true, isLive: true } },
      },
    }),
    prisma.drawEntry.findUnique({
      where: { drawId_userId: { drawId: draw.id, userId } },
      select: { gameChoice: true, guaranteed: true, ineligibleReason: true },
    }),
    prisma.drawMatch.findMany({
      where: {
        OR: [{ playerAId: userId }, { playerBId: userId }],
        status: {
          in: [DrawMatchStatus.SCHEDULED, DrawMatchStatus.PENDING_START, DrawMatchStatus.STARTED],
        },
      },
      orderBy: { playBy: "asc" },
      select: {
        id: true,
        source: true,
        gameType: true,
        gamesPerMatch: true,
        prizeAmount: true,
        playBy: true,
        status: true,
        betId: true,
        playerAId: true,
        startRequestedById: true,
        startRequestExpiresAt: true,
        playerA: { select: { displayName: true, kickAccount: { select: { isLive: true } } } },
        playerB: { select: { displayName: true, kickAccount: { select: { isLive: true } } } },
      },
    }),
  ]);
  if (!user) return data;

  data.me = {
    entry: entry
      ? { gameChoice: entry.gameChoice, guaranteed: entry.guaranteed, excluded: Boolean(entry.ineligibleReason) }
      : null,
    requirements: {
      idVerified: user.kycStatus === KycStatus.VERIFIED,
      kickConnected: Boolean(user.kickAccount?.channelSlug),
      matchRulesAccepted: user.matchRulesVersion === MATCH_RULES_VERSION,
    },
    matches: matches.map((match) => {
      const iAmA = match.playerAId === userId;
      const me = iAmA ? match.playerA : match.playerB;
      const them = iAmA ? match.playerB : match.playerA;
      const pending =
        match.status === DrawMatchStatus.PENDING_START &&
        match.startRequestExpiresAt &&
        match.startRequestExpiresAt > now;
      return {
        id: match.id,
        source: match.source,
        gameType: match.gameType,
        gameName: gameName(match.gameType),
        gamesPerMatch: match.gamesPerMatch,
        prizePence: dollarsToCents(match.prizeAmount),
        playBy: match.playBy.toISOString(),
        status: pending || match.status !== DrawMatchStatus.PENDING_START ? match.status : DrawMatchStatus.SCHEDULED,
        opponent: them.displayName,
        startRequest: pending
          ? { byMe: match.startRequestedById === userId, expiresAt: match.startRequestExpiresAt!.toISOString() }
          : null,
        betId: match.betId,
        live: { me: Boolean(me.kickAccount?.isLive), opponent: Boolean(them.kickAccount?.isLive) },
      };
    }),
  };
  return data;
}
