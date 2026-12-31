// =============================================================================
// PlayStake — Playing a drawn (or admin-made) prize match
// =============================================================================
// A pairing waits as SCHEDULED until both players are live on Kick in the
// right game. Then:
//
//   1. requestDrawMatchStart  — one player presses Start (PENDING_START for
//                               DRAW_CONFIG.startRequestTtlMs).
//   2. respondToDrawMatchStart — the other accepts, and in one transaction a
//                               bet is created exactly as an accepted stream
//                               challenge creates one (refereed, both players
//                               live), except PlayStake funds the escrow:
//                               half the prize per side, 0% fee. Neither
//                               player's balance is touched.
//
// From there it's an ordinary refereed match: an admin claims it in the
// Referee Hub (staff referee every prize match, so no referee fee), and the
// settlement worker pays the winner. The player who wins more of the games
// takes the prize; if they're level, settlement's draw rule splits it.
// If the bet is voided, refundEscrow returns the money to PlayStake and the
// pairing goes back to SCHEDULED (reconcileDrawMatches).
// =============================================================================

import { Decimal } from "@prisma/client/runtime/client";
import {
  BetFundingSource,
  BetMatchType,
  BetStatus,
  DrawMatchSource,
  DrawMatchStatus,
  type DrawMatch,
} from "../../../generated/prisma/client";
import { prisma, withTransaction } from "@/lib/db/client";
import {
  AppError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
} from "@/lib/errors";
import { fundEscrowFromPlatform } from "@/lib/ledger/escrow";
import { assertWeeklyDrawEnabled } from "./guard";
import { assertMatchRulesAccepted } from "@/lib/compliance/rules-acceptance";
import { createRefereeAssignmentForBet } from "@/lib/referees/service";
import { getStreamGameId } from "@/lib/lobby/games";
import { isStreamGameType, STREAM_GAME_CATALOGUE, type StreamGameType } from "@/lib/games/catalogue";
import { emailDrawMatchStartedToStaff } from "@/lib/email/events";
import { DRAW_CONFIG } from "./config";
import { assertDrawEligible } from "./eligibility";

/** Same windows an accepted stream challenge uses; the bet is MATCHED at once. */
const BET_CONSENT_TTL_MS = 10 * 60 * 1000;
const BET_TTL_MS = 30 * 60 * 1000;

function gameTypeOf(match: Pick<DrawMatch, "gameType">): StreamGameType {
  if (!isStreamGameType(match.gameType)) {
    throw new ConflictError("This match is for a game that's no longer offered");
  }
  return match.gameType;
}

async function loadMatchForPlayer(userId: string, drawMatchId: string): Promise<DrawMatch> {
  const match = await prisma.drawMatch.findUnique({ where: { id: drawMatchId } });
  if (!match) throw new NotFoundError("Draw match not found");
  if (match.playerAId !== userId && match.playerBId !== userId) {
    throw new AuthorizationError("This isn't your match");
  }
  return match;
}

function opponentOf(match: Pick<DrawMatch, "playerAId" | "playerBId">, userId: string): string {
  return match.playerAId === userId ? match.playerBId : match.playerAId;
}

/** Both players may still play, and are live on Kick with the match's game. */
async function assertReadyToPlay(match: DrawMatch, userId: string, now: Date): Promise<string> {
  await assertDrawEligible(userId, now);
  try {
    await assertDrawEligible(opponentOf(match, userId), now);
  } catch (error) {
    // Why they can't play is theirs to know, not their opponent's.
    if (error instanceof AppError && error.statusCode < 500) {
      throw new ConflictError("Your opponent can't play right now.");
    }
    throw error;
  }

  const gameType = gameTypeOf(match);
  const gameId = await getStreamGameId(gameType);
  const accounts = await prisma.kickAccount.findMany({
    where: { userId: { in: [match.playerAId, match.playerBId] } },
    select: { isLive: true, declaredGameId: true },
  });
  if (
    accounts.length !== 2 ||
    accounts.some((account) => !account.isLive || account.declaredGameId !== gameId)
  ) {
    throw new ConflictError(
      `You both need to be live on Kick with ${STREAM_GAME_CATALOGUE[gameType].name} set as your game.`,
    );
  }
  return gameId;
}

function assertPlayable(match: DrawMatch, now: Date): void {
  if (now >= match.playBy) {
    throw new ConflictError("The deadline to play this match has passed.");
  }
}

export interface DrawMatchActionInput {
  userId: string;
  drawMatchId: string;
  /** Ticked "I accept the Match Rules" with this action. */
  acceptMatchRules?: boolean;
  now?: Date;
}

export async function requestDrawMatchStart(input: DrawMatchActionInput): Promise<DrawMatch> {
  assertWeeklyDrawEnabled();
  const now = input.now ?? new Date();
  const match = await loadMatchForPlayer(input.userId, input.drawMatchId);
  const requestLive =
    match.status === DrawMatchStatus.PENDING_START &&
    match.startRequestExpiresAt !== null &&
    match.startRequestExpiresAt > now;

  if (requestLive && match.startRequestedById !== input.userId) {
    throw new ConflictError("Your opponent has already asked to start. Accept their request instead.");
  }
  if (requestLive) return match; // Already asked; still waiting.
  if (match.status !== DrawMatchStatus.SCHEDULED && match.status !== DrawMatchStatus.PENDING_START) {
    throw new ConflictError(`This match is ${match.status.toLowerCase().replace("_", " ")}.`);
  }
  assertPlayable(match, now);

  await assertMatchRulesAccepted(input.userId, input.acceptMatchRules === true);
  await assertReadyToPlay(match, input.userId, now);

  const updated = await prisma.drawMatch.updateMany({
    where: {
      id: match.id,
      OR: [
        { status: DrawMatchStatus.SCHEDULED },
        { status: DrawMatchStatus.PENDING_START, startRequestExpiresAt: { lte: now } },
      ],
    },
    data: {
      status: DrawMatchStatus.PENDING_START,
      startRequestedById: input.userId,
      startRequestExpiresAt: new Date(now.getTime() + DRAW_CONFIG.startRequestTtlMs),
    },
  });
  if (updated.count !== 1) throw new ConflictError("This match changed. Refresh and try again.");
  return prisma.drawMatch.findUniqueOrThrow({ where: { id: match.id } });
}

export interface RespondToStartInput extends DrawMatchActionInput {
  response: "ACCEPT" | "DECLINE";
}

export type RespondToStartResult =
  | { status: "DECLINED" }
  | { status: "STARTED"; betId: string };

export async function respondToDrawMatchStart(
  input: RespondToStartInput,
): Promise<RespondToStartResult> {
  assertWeeklyDrawEnabled();
  const now = input.now ?? new Date();
  const match = await loadMatchForPlayer(input.userId, input.drawMatchId);

  if (input.response === "DECLINE") {
    // Either player can call off a pending start: the requester cancelling, or
    // the opponent saying not now. The pairing stays; they can start later.
    const updated = await prisma.drawMatch.updateMany({
      where: { id: match.id, status: DrawMatchStatus.PENDING_START },
      data: {
        status: DrawMatchStatus.SCHEDULED,
        startRequestedById: null,
        startRequestExpiresAt: null,
      },
    });
    if (updated.count !== 1) throw new ConflictError("There's no start request to decline.");
    return { status: "DECLINED" };
  }

  if (match.status !== DrawMatchStatus.PENDING_START || !match.startRequestExpiresAt) {
    throw new ConflictError("There's no start request to accept.");
  }
  if (match.startRequestedById === input.userId) {
    throw new ConflictError("Waiting for your opponent to accept.");
  }
  if (match.startRequestExpiresAt <= now) {
    throw new ConflictError("That start request expired. Press Start to send a new one.");
  }
  assertPlayable(match, now);

  await assertMatchRulesAccepted(input.userId, input.acceptMatchRules === true);
  const gameId = await assertReadyToPlay(match, input.userId, now);
  const gameType = gameTypeOf(match);

  const prize = new Decimal(match.prizeAmount.toString());
  const perSide = prize.div(2);
  if (!perSide.mul(100).isInteger()) {
    throw new Error(`Prize ${prize} can't be split into two whole-penny halves`);
  }

  const betId = await withTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM draw_matches WHERE id = ${match.id}::uuid FOR UPDATE`;
    const current = await tx.drawMatch.findUniqueOrThrow({ where: { id: match.id } });
    if (
      current.status !== DrawMatchStatus.PENDING_START ||
      current.betId !== null ||
      !current.startRequestExpiresAt ||
      current.startRequestExpiresAt <= now ||
      current.startRequestedById === input.userId
    ) {
      throw new ConflictError("This start request is no longer open.");
    }

    const bet = await tx.bet.create({
      data: {
        gameId,
        playerAId: current.playerAId,
        playerBId: current.playerBId,
        amount: perSide,
        currency: "GBP",
        status: BetStatus.PENDING_CONSENT,
        matchType: BetMatchType.STREAM_VS_STREAM,
        fundingSource: BetFundingSource.PLATFORM,
        platformFeePercent: 0,
        gameMetadata: {
          gameType,
          source: current.source === DrawMatchSource.DRAW ? "weekly_draw" : "admin_prize",
          drawMatchId: current.id,
          drawId: current.drawId,
          gamesPerMatch: current.gamesPerMatch,
          prizeAmount: prize.toFixed(2),
        },
        consentExpiresAt: new Date(now.getTime() + BET_CONSENT_TTL_MS),
        expiresAt: new Date(now.getTime() + BET_TTL_MS),
      },
    });

    // Starting and accepting are both players' consent to play. PlayStake
    // funds each side; nothing is taken from either player.
    await fundEscrowFromPlatform(tx, {
      betId: bet.id,
      amount: perSide,
      idempotencyKey: `draw:fund-a:${bet.id}`,
    });
    await tx.bet.update({
      where: { id: bet.id },
      data: { status: BetStatus.OPEN, playerAConsentedAt: now },
    });
    await fundEscrowFromPlatform(tx, {
      betId: bet.id,
      amount: perSide,
      idempotencyKey: `draw:fund-b:${bet.id}`,
    });
    await tx.bet.update({
      where: { id: bet.id },
      data: { status: BetStatus.MATCHED, playerBConsentedAt: now, matchedAt: now },
    });

    await createRefereeAssignmentForBet(tx, { betId: bet.id, actorUserId: input.userId });

    await tx.drawMatch.update({
      where: { id: current.id },
      data: {
        status: DrawMatchStatus.STARTED,
        betId: bet.id,
        startRequestedById: null,
        startRequestExpiresAt: null,
      },
    });
    return bet.id;
  });

  // Staff referee every prize match: tell them straight away.
  await emailDrawMatchStartedToStaff(betId);
  return { status: "STARTED", betId };
}
