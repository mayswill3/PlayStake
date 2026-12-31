// =============================================================================
// PlayStake — Weekly draw admin
// =============================================================================
// Everything /admin/draws does. Every change is written to the admin audit log.
// =============================================================================

import { Decimal } from "@prisma/client/runtime/client";
import {
  BetFundingSource,
  BetStatus,
  DrawMatchSource,
  DrawMatchStatus,
  RefereeAssignmentStatus,
  RefereeProfileStatus,
  WeeklyDrawStatus,
  type Prisma,
} from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { AppError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { recordAdminAction } from "@/lib/admin/audit";
import { centsToDollars, dollarsToCents } from "@/lib/utils/money";
import { hasAcceptedRefereeCode } from "@/lib/compliance/rules-acceptance";
import { STREAM_GAME_CATALOGUE, isStreamGameType, type StreamGameType } from "@/lib/games/catalogue";
import { emailDrawMatchCreatedToStaff, emailDrawMatchDrawn } from "@/lib/email/events";
import { DRAW_CONFIG } from "./config";
import { assertDrawEligible } from "./eligibility";
import { assertWeeklyDrawEnabled } from "./guard";
import { addLondonDays, nextDrawWeekStart } from "./london-time";
import { getCurrentDraw, getOrCreateDrawForWeek, runDraw, verifyDrawShuffle } from "./service";

export interface AdminActor {
  actorId: string;
  request?: Request | null;
}

function gameName(gameType: string): string {
  return isStreamGameType(gameType) ? STREAM_GAME_CATALOGUE[gameType].name : gameType;
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

const matchSelect = {
  id: true,
  drawId: true,
  source: true,
  position: true,
  gameType: true,
  gamesPerMatch: true,
  prizeAmount: true,
  playBy: true,
  status: true,
  outcome: true,
  betId: true,
  createdAt: true,
  playerA: { select: { id: true, displayName: true, email: true } },
  playerB: { select: { id: true, displayName: true, email: true } },
  bet: {
    select: {
      status: true,
      refereeAssignment: {
        select: {
          id: true,
          status: true,
          refereeProfile: { select: { user: { select: { displayName: true } } } },
        },
      },
    },
  },
} as const;

type MatchRow = Awaited<ReturnType<typeof loadMatches>>[number];

function loadMatches(where: Prisma.DrawMatchWhereInput) {
  return prisma.drawMatch.findMany({ where, select: matchSelect, orderBy: [{ createdAt: "desc" }, { position: "asc" }] });
}

function matchJson(match: MatchRow) {
  return {
    id: match.id,
    source: match.source,
    position: match.position,
    game: gameName(match.gameType),
    gamesPerMatch: match.gamesPerMatch,
    prizePence: dollarsToCents(match.prizeAmount),
    playBy: match.playBy.toISOString(),
    status: match.status,
    outcome: match.outcome,
    betId: match.betId,
    betStatus: match.bet?.status ?? null,
    referee: match.bet?.refereeAssignment
      ? {
          assignmentId: match.bet.refereeAssignment.id,
          status: match.bet.refereeAssignment.status,
          name: match.bet.refereeAssignment.refereeProfile?.user.displayName ?? null,
        }
      : null,
    playerA: match.playerA,
    playerB: match.playerB,
  };
}

export async function getDrawAdminDashboard(actorId: string, now: Date = new Date()) {
  // Loading it creates this week's draw, so not while the draw is off.
  assertWeeklyDrawEnabled();
  const current = await getCurrentDraw(now);
  const next = await getOrCreateDrawForWeek(nextDrawWeekStart(current.weekStart));

  const entries = await prisma.drawEntry.findMany({
    where: { drawId: current.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      gameChoice: true,
      guaranteed: true,
      qualified: true,
      ineligibleReason: true,
      createdAt: true,
      user: { select: { id: true, displayName: true, email: true } },
    },
  });
  const nextEntries = await prisma.drawEntry.count({ where: { drawId: next.id } });

  const history = await prisma.weeklyDraw.findMany({
    where: { status: { in: [WeeklyDrawStatus.DRAWN, WeeklyDrawStatus.CANCELLED] } },
    orderBy: { weekStart: "desc" },
    take: 12,
    include: { _count: { select: { entries: true } } },
  });
  const historyMatches = await loadMatches({ drawId: { in: history.map((d) => d.id) } });
  const active = await loadMatches({
    status: { in: [DrawMatchStatus.SCHEDULED, DrawMatchStatus.PENDING_START, DrawMatchStatus.STARTED] },
  });
  const recentAdminMatches = await loadMatches({ source: DrawMatchSource.ADMIN, status: { notIn: [DrawMatchStatus.SCHEDULED, DrawMatchStatus.PENDING_START, DrawMatchStatus.STARTED] } });

  const awaitingReferee = await prisma.refereeAssignment.count({
    where: {
      status: RefereeAssignmentStatus.OPEN,
      bet: { status: BetStatus.MATCHED, fundingSource: BetFundingSource.PLATFORM },
    },
  });
  const staffProfile = await prisma.refereeProfile.findUnique({
    where: { userId: actorId },
    select: { status: true, codeVersion: true },
  });

  const prizePence = dollarsToCents(current.prizeAmount);
  const eligibleCount = entries.filter((e) => e.qualified && !e.ineligibleReason).length;
  const likelyMatches = Math.min(Math.floor(eligibleCount / 2), current.maxMatches);

  return {
    serverNow: now.toISOString(),
    config: {
      prizePence: DRAW_CONFIG.prizeAmountPence,
      gamesPerMatch: DRAW_CONFIG.gamesPerMatch,
      maxMatchesPerDraw: DRAW_CONFIG.maxMatchesPerDraw,
      playByDays: DRAW_CONFIG.playByDays,
      refereeClaimWindowMinutes: Math.round(DRAW_CONFIG.refereeClaimWindowMs / 60_000),
      adminMatch: DRAW_CONFIG.adminMatch,
    },
    current: {
      id: current.id,
      weekStart: current.weekStart.toISOString(),
      closesAt: current.closesAt.toISOString(),
      status: current.status,
      prizePence,
      gamesPerMatch: current.gamesPerMatch,
      maxMatches: current.maxMatches,
      entryCount: entries.length,
      cost: { likelyPence: likelyMatches * prizePence, maxPence: current.maxMatches * prizePence },
      entries: entries.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
    },
    next: { weekStart: next.weekStart.toISOString(), closesAt: next.closesAt.toISOString(), entryCount: nextEntries },
    active: active.map(matchJson),
    awaitingReferee,
    staffReferee: {
      status: staffProfile?.status ?? null,
      codeAccepted: staffProfile ? hasAcceptedRefereeCode(staffProfile) : false,
    },
    history: history.map((draw) => ({
      id: draw.id,
      weekStart: draw.weekStart.toISOString(),
      closesAt: draw.closesAt.toISOString(),
      status: draw.status,
      drawnAt: draw.drawnAt?.toISOString() ?? null,
      runBy: draw.runBy,
      prizePence: dollarsToCents(draw.prizeAmount),
      entryCount: draw._count.entries,
      randomSeed: draw.randomSeed,
      entrantOrder: draw.entrantOrder,
      shuffledOrder: draw.shuffledOrder,
      drawLog: draw.drawLog,
      shuffleVerified: verifyDrawShuffle(draw),
      matches: historyMatches.filter((m) => m.drawId === draw.id).map(matchJson),
    })),
    recentAdminMatches: recentAdminMatches.slice(0, 20).map(matchJson),
  };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** Run a draw now, before its closing time if need be. */
export async function runDrawAsAdmin(drawId: string, actor: AdminActor) {
  assertWeeklyDrawEnabled();
  const result = await runDraw(drawId, { runBy: "admin", actorId: actor.actorId, request: actor.request });
  if (result.outcome === "deferred") {
    throw new AppError(
      `An eligibility check service didn't answer, so the draw wasn't run. Try again in a few minutes. (${result.reason})`,
      503,
      "DRAW_DEFERRED",
    );
  }
  if (result.outcome === "already_run") throw new ConflictError("This draw has already been run.");
  return result;
}

export interface AdminPrizeMatchInput {
  playerAId: string;
  playerBId: string;
  gameType: StreamGameType;
  prizePence: number;
  gamesPerMatch: number;
}

/**
 * Two players an admin picked play for a prize PlayStake funds. Same
 * mechanism as a drawn match: neither player stakes anything, and both must
 * pass the same eligibility check as a draw entrant.
 */
export async function createAdminPrizeMatch(input: AdminPrizeMatchInput, actor: AdminActor, now: Date = new Date()) {
  assertWeeklyDrawEnabled();
  if (input.playerAId === input.playerBId) {
    throw new ValidationError("Pick two different players");
  }
  const { minPrizePence, maxPrizePence, minGames, maxGames } = DRAW_CONFIG.adminMatch;
  if (!Number.isInteger(input.prizePence) || input.prizePence < minPrizePence || input.prizePence > maxPrizePence || input.prizePence % 100 !== 0) {
    throw new ValidationError(`The prize must be whole pounds between £${minPrizePence / 100} and £${maxPrizePence / 100}`);
  }
  if (!Number.isInteger(input.gamesPerMatch) || input.gamesPerMatch < minGames || input.gamesPerMatch > maxGames) {
    throw new ValidationError(`Games must be between ${minGames} and ${maxGames}`);
  }

  const players = await prisma.user.findMany({
    where: { id: { in: [input.playerAId, input.playerBId] }, deletedAt: null },
    select: { id: true, displayName: true },
  });
  if (players.length !== 2) throw new NotFoundError("Player not found");
  for (const player of players) {
    try {
      await assertDrawEligible(player.id, now);
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) {
        throw new ConflictError(`${player.displayName} can't play a prize match: ${error.message}`);
      }
      throw error;
    }
  }

  const match = await prisma.$transaction(async (tx) => {
    const created = await tx.drawMatch.create({
      data: {
        source: DrawMatchSource.ADMIN,
        playerAId: input.playerAId,
        playerBId: input.playerBId,
        gameType: input.gameType,
        prizeAmount: centsToDollars(input.prizePence),
        gamesPerMatch: input.gamesPerMatch,
        playBy: addLondonDays(now, DRAW_CONFIG.playByDays),
        createdById: actor.actorId,
      },
    });
    await recordAdminAction(
      {
        actorId: actor.actorId,
        action: "draw.prize_match_created",
        targetType: "draw_match",
        targetId: created.id,
        details: {
          playerAId: input.playerAId,
          playerBId: input.playerBId,
          gameType: input.gameType,
          prize: new Decimal(created.prizeAmount).toFixed(2),
          gamesPerMatch: input.gamesPerMatch,
        },
        request: actor.request,
      },
      tx,
    );
    return created;
  });

  await emailDrawMatchDrawn(match.id);
  await emailDrawMatchCreatedToStaff(match.id);
  return match;
}

const CHANGEABLE: DrawMatchStatus[] = [
  DrawMatchStatus.SCHEDULED,
  DrawMatchStatus.PENDING_START,
  DrawMatchStatus.LAPSED,
];

/** Give the players more time. A lapsed match comes back to SCHEDULED. */
export async function extendDrawMatch(id: string, days: number, actor: AdminActor, now: Date = new Date()) {
  if (!Number.isInteger(days) || days < 1 || days > 14) {
    throw new ValidationError("Extend by 1 to 14 days");
  }
  const match = await prisma.drawMatch.findUnique({ where: { id } });
  if (!match) throw new NotFoundError("Draw match not found");
  if (!CHANGEABLE.includes(match.status)) {
    throw new ConflictError(`A ${match.status.toLowerCase()} match can't be extended`);
  }
  const from = match.playBy > now ? match.playBy : now;
  const playBy = addLondonDays(from, days);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.drawMatch.updateMany({
      where: { id, status: match.status },
      data: {
        playBy,
        status: match.status === DrawMatchStatus.LAPSED ? DrawMatchStatus.SCHEDULED : match.status,
      },
    });
    if (updated.count !== 1) throw new ConflictError("The match changed. Refresh and try again.");
    await recordAdminAction(
      {
        actorId: actor.actorId,
        action: "draw.match_extended",
        targetType: "draw_match",
        targetId: id,
        details: { days, previousPlayBy: match.playBy.toISOString(), playBy: playBy.toISOString(), previousStatus: match.status },
        request: actor.request,
      },
      tx,
    );
    return tx.drawMatch.findUniqueOrThrow({ where: { id } });
  });
}

/** Call off a match that hasn't started. A started one goes through the referee. */
export async function cancelDrawMatch(id: string, actor: AdminActor) {
  const match = await prisma.drawMatch.findUnique({ where: { id } });
  if (!match) throw new NotFoundError("Draw match not found");
  if (!CHANGEABLE.includes(match.status)) {
    throw new ConflictError(`A ${match.status.toLowerCase()} match can't be cancelled here`);
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.drawMatch.updateMany({
      where: { id, status: match.status },
      data: { status: DrawMatchStatus.CANCELLED, startRequestedById: null, startRequestExpiresAt: null },
    });
    if (updated.count !== 1) throw new ConflictError("The match changed. Refresh and try again.");
    await recordAdminAction(
      {
        actorId: actor.actorId,
        action: "draw.match_cancelled",
        targetType: "draw_match",
        targetId: id,
        details: { previousStatus: match.status },
        request: actor.request,
      },
      tx,
    );
    return tx.drawMatch.findUniqueOrThrow({ where: { id } });
  });
}

/**
 * Give this admin an approved referee profile for prize matches. It has no
 * game qualifications, so it can't be used to claim ordinary paid matches.
 */
export async function setUpStaffRefereeProfile(actor: AdminActor) {
  const existing = await prisma.refereeProfile.findUnique({ where: { userId: actor.actorId } });
  if (existing) {
    if (existing.status !== RefereeProfileStatus.APPROVED) {
      throw new ConflictError(
        `Your referee profile is ${existing.status.toLowerCase()}. Ask another admin to review it before refereeing prize matches.`,
      );
    }
    return existing;
  }
  return prisma.$transaction(async (tx) => {
    const profile = await tx.refereeProfile.create({
      data: {
        userId: actor.actorId,
        status: RefereeProfileStatus.APPROVED,
        approvedAt: new Date(),
        bio: "PlayStake staff: referees weekly draw and prize matches.",
      },
    });
    await recordAdminAction(
      {
        actorId: actor.actorId,
        action: "draw.staff_referee_profile_created",
        targetType: "referee_profile",
        targetId: profile.id,
        request: actor.request,
      },
      tx,
    );
    return profile;
  });
}
