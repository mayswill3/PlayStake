// =============================================================================
// PlayStake — Weekly draw lifecycle
// =============================================================================
// Server side only. The weekly-draw worker calls runDueDraws every minute; an
// admin can run a draw early from /admin/draws.
//
// Running a draw (runDraw):
//   1. Check every qualified entrant is still eligible (outside the lock: the
//      GAMSTOP check can call out). If a check service is down, stop and try
//      again next minute rather than drop people.
//   2. Lock the draw row. Only an OPEN draw is run, and the same transaction
//      moves it to DRAWN or CANCELLED, so a second run (a retry, two workers,
//      an admin double-click) finds it no longer OPEN and creates nothing.
//   3. Seeded Fisher–Yates shuffle (random.ts), carried-over players first,
//      pair within game pools up to the cap (pairing.ts).
//   4. Fewer than 2 entrants: cancel and move them to next week. Otherwise
//      create the matches; anyone left unpaired (cap not reached) is moved to
//      next week with a guaranteed place. The prize never grows.
//   5. Store the seed, the starting order, the shuffled order and what
//      happened, so the run can be checked later (verifyDrawShuffle).
//
// Draw matches then follow their bets (reconcileDrawMatches): a settled bet
// marks the match PLAYED; a voided one puts it back to SCHEDULED so the
// players can start again, or LAPSED once the play-by date has passed.
// =============================================================================

import {
  BetStatus,
  DrawMatchSource,
  DrawMatchStatus,
  WeeklyDrawStatus,
  type Prisma,
  type WeeklyDraw,
} from "../../../generated/prisma/client";
import { prisma, withTransaction, type TxClient } from "@/lib/db/client";
import { NotFoundError } from "@/lib/errors";
import { recordAdminAction } from "@/lib/admin/audit";
import { centsToDollars } from "@/lib/utils/money";
import {
  emailDrawCarriedOver,
  emailDrawDeferredToStaff,
  emailDrawMatchDrawn,
  emailDrawRunSummaryToStaff,
} from "@/lib/email/events";
import { DRAW_CONFIG } from "./config";
import { checkDrawEligibility, type DrawEligibility } from "./eligibility";
import { WEEKLY_DRAW_ENABLED } from "./enabled";
import {
  addLondonDays,
  drawClosesAtFor,
  drawWeekStartFor,
  nextDrawWeekStart,
} from "./london-time";
import { drawOrder, pairCandidates, type DrawCandidate } from "./pairing";
import { createDrawSeed, SeededRandom, seededShuffle } from "./random";

type Db = TxClient | typeof prisma;

// ---------------------------------------------------------------------------
// Creating draws
// ---------------------------------------------------------------------------

/**
 * The draw for the week starting at weekStart, created with today's config
 * if it doesn't exist yet. Safe to call concurrently: weekStart is unique.
 */
export async function getOrCreateDrawForWeek(weekStart: Date, db: Db = prisma): Promise<WeeklyDraw> {
  const existing = await db.weeklyDraw.findUnique({ where: { weekStart } });
  if (existing) return existing;
  const create = {
    weekStart,
    closesAt: drawClosesAtFor(weekStart),
    prizeAmount: centsToDollars(DRAW_CONFIG.prizeAmountPence),
    gamesPerMatch: DRAW_CONFIG.gamesPerMatch,
    maxMatches: DRAW_CONFIG.maxMatchesPerDraw,
    entryMode: "free",
  };
  try {
    return await db.weeklyDraw.upsert({ where: { weekStart }, create, update: {} });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    return db.weeklyDraw.findUniqueOrThrow({ where: { weekStart } });
  }
}

/** This week's draw (Monday to Monday, London time), creating it on first visit. */
export function getCurrentDraw(now: Date = new Date()): Promise<WeeklyDraw> {
  return getOrCreateDrawForWeek(drawWeekStartFor(now));
}

/** Entries are open from the week's start until closesAt, while the draw is OPEN. */
export function isDrawOpenForEntries(
  draw: Pick<WeeklyDraw, "status" | "weekStart" | "closesAt">,
  now: Date = new Date(),
): boolean {
  return draw.status === WeeklyDrawStatus.OPEN && now >= draw.weekStart && now < draw.closesAt;
}

// ---------------------------------------------------------------------------
// Running a draw
// ---------------------------------------------------------------------------

export interface RunDrawOptions {
  now?: Date;
  runBy: "schedule" | "admin";
  /** The admin running it early or by hand. */
  actorId?: string;
  request?: Request | null;
}

export type RunDrawResult =
  | { outcome: "not_due" | "already_run"; drawId: string }
  | { outcome: "deferred"; drawId: string; reason: string }
  | {
      outcome: "drawn" | "cancelled";
      drawId: string;
      matches: number;
      carriedOver: number;
      excluded: number;
      notDrawn: number;
    };

interface DrawLog {
  version: 1;
  /** Entry ids that went into the shuffle, in entrantOrder sequence. */
  candidates: string[];
  /** shuffledOrder with carried-over entries moved to the front. */
  drawOrder: string[];
  pairs: Array<{ position: number; gameType: string; playerAEntryId: string; playerBEntryId: string }>;
  leftovers: string[];
  notDrawn: string[];
  excluded: Array<{ entryId: string; reason: string }>;
  capped: boolean;
  cancelledReason?: string;
  nextDrawId: string;
}

export async function runDraw(drawId: string, options: RunDrawOptions): Promise<RunDrawResult> {
  const now = options.now ?? new Date();
  const draw = await prisma.weeklyDraw.findUnique({ where: { id: drawId } });
  if (!draw) throw new NotFoundError("Draw not found");
  if (draw.status !== WeeklyDrawStatus.OPEN) return { outcome: "already_run", drawId };
  if (options.runBy === "schedule" && now < draw.closesAt) return { outcome: "not_due", drawId };

  // Eligibility first, outside the lock.
  const eligibility = new Map<string, DrawEligibility>();
  const qualifiedEntries = await prisma.drawEntry.findMany({
    where: { drawId, qualified: true },
    select: { id: true, userId: true },
  });
  for (const entry of qualifiedEntries) {
    const check = await checkDrawEligibility(entry.userId, now);
    if (check.eligible === "unknown") return { outcome: "deferred", drawId, reason: check.reason };
    eligibility.set(entry.id, check);
  }

  const result = await withTransaction(async (tx) => {
    const locked: Array<{ status: WeeklyDrawStatus }> = await tx.$queryRaw`
      SELECT status FROM weekly_draws WHERE id = ${drawId}::uuid FOR UPDATE
    `;
    if (locked[0]?.status !== WeeklyDrawStatus.OPEN) return null;

    // Read entries under the lock: entering takes a share lock on this row,
    // so nothing can be added between here and the status change below.
    const entries = await tx.drawEntry.findMany({
      where: { drawId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const entrantOrder = entries.map((entry) => entry.id);

    const excluded: DrawLog["excluded"] = [];
    const candidates: DrawCandidate[] = [];
    for (const entry of entries) {
      // FUTURE: a skill stage sets `qualified` from a pass mark before the draw
      // runs. Only qualified entries are ever drawn.
      if (!entry.qualified) {
        excluded.push({ entryId: entry.id, reason: "NOT_QUALIFIED" });
        continue;
      }
      // An entry made in the moment before an early admin run took the lock
      // wasn't checked above; check it now.
      const check = eligibility.get(entry.id) ?? (await checkDrawEligibility(entry.userId, now));
      if (check.eligible === "unknown") throw new DrawDeferredError(check.reason);
      if (check.eligible === false) {
        excluded.push({ entryId: entry.id, reason: check.reason });
        await tx.drawEntry.update({
          where: { id: entry.id },
          data: { ineligibleReason: check.reason },
        });
        continue;
      }
      candidates.push({
        entryId: entry.id,
        userId: entry.userId,
        choice: entry.gameChoice,
        guaranteed: entry.guaranteed,
      });
    }

    const seed = createDrawSeed();
    const rng = new SeededRandom(seed);
    const shuffled = seededShuffle(candidates, rng);
    const ordered = drawOrder(shuffled);
    const nextDraw = await getOrCreateDrawForWeek(nextDrawWeekStart(draw.weekStart), tx);

    const log: DrawLog = {
      version: 1,
      candidates: candidates.map((c) => c.entryId),
      drawOrder: ordered.map((c) => c.entryId),
      pairs: [],
      leftovers: [],
      notDrawn: [],
      excluded,
      capped: false,
      nextDrawId: nextDraw.id,
    };

    let carry: DrawCandidate[];
    let status: WeeklyDrawStatus;
    const createdMatchIds: string[] = [];

    if (candidates.length < 2) {
      status = WeeklyDrawStatus.CANCELLED;
      carry = candidates;
      log.cancelledReason = "FEWER_THAN_TWO_ENTRIES";
      log.leftovers = carry.map((c) => c.entryId);
    } else {
      status = WeeklyDrawStatus.DRAWN;
      const pairing = pairCandidates(ordered, draw.maxMatches, rng);
      const playBy = addLondonDays(now, DRAW_CONFIG.playByDays);
      for (const pair of pairing.pairs) {
        const match = await tx.drawMatch.create({
          data: {
            drawId: draw.id,
            source: DrawMatchSource.DRAW,
            position: pair.position,
            playerAId: pair.playerA.userId,
            playerBId: pair.playerB.userId,
            gameType: pair.gameType,
            prizeAmount: draw.prizeAmount,
            gamesPerMatch: draw.gamesPerMatch,
            playBy,
          },
        });
        createdMatchIds.push(match.id);
      }
      // A guaranteed player keeps the guarantee if even the guaranteed group
      // outnumbered the match places.
      carry = [...pairing.leftovers, ...pairing.notDrawn.filter((c) => c.guaranteed)];
      log.pairs = pairing.pairs.map((pair) => ({
        position: pair.position,
        gameType: pair.gameType,
        playerAEntryId: pair.playerA.entryId,
        playerBEntryId: pair.playerB.entryId,
      }));
      log.leftovers = carry.map((c) => c.entryId);
      log.notDrawn = pairing.notDrawn.map((c) => c.entryId);
      log.capped = pairing.capped;
    }

    if (carry.length > 0) {
      await tx.drawEntry.createMany({
        data: carry.map((c) => ({
          drawId: nextDraw.id,
          userId: c.userId,
          gameChoice: c.choice,
          guaranteed: true,
          carriedFromDrawId: draw.id,
        })),
        skipDuplicates: true,
      });
      // Anyone already entered next week (not normally possible, as entries
      // open on Monday) still gets the guarantee.
      await tx.drawEntry.updateMany({
        where: { drawId: nextDraw.id, userId: { in: carry.map((c) => c.userId) }, guaranteed: false },
        data: { guaranteed: true, carriedFromDrawId: draw.id },
      });
    }

    await tx.weeklyDraw.update({
      where: { id: draw.id },
      data: {
        status,
        randomSeed: seed,
        entrantOrder,
        shuffledOrder: shuffled.map((c) => c.entryId),
        drawLog: log as unknown as Prisma.InputJsonValue,
        drawnAt: now,
        runBy: options.runBy,
        runByUserId: options.actorId ?? null,
      },
    });

    if (options.runBy === "admin" && options.actorId) {
      await recordAdminAction(
        {
          actorId: options.actorId,
          action: "draw.run",
          targetType: "weekly_draw",
          targetId: draw.id,
          details: {
            status,
            early: now < draw.closesAt,
            matches: createdMatchIds.length,
            carriedOver: carry.length,
            excluded: excluded.length,
          },
          request: options.request,
        },
        tx,
      );
    }

    return {
      status,
      createdMatchIds,
      carriedUserIds: carry.map((c) => c.userId),
      cancelled: status === WeeklyDrawStatus.CANCELLED,
      nextDraw,
      excluded: excluded.length,
      notDrawn: log.notDrawn.length,
    };
  }).catch((error) => {
    if (error instanceof DrawDeferredError) return error;
    throw error;
  });

  if (result instanceof DrawDeferredError) {
    return { outcome: "deferred", drawId, reason: result.message };
  }
  if (!result) return { outcome: "already_run", drawId };

  // Emails after commit: a mail failure must never undo a draw.
  for (const matchId of result.createdMatchIds) {
    await emailDrawMatchDrawn(matchId);
  }
  for (const userId of result.carriedUserIds) {
    await emailDrawCarriedOver({
      userId,
      fromDrawId: drawId,
      reason: result.cancelled ? "cancelled" : "unpaired",
      nextClosesAt: result.nextDraw.closesAt,
    });
  }
  // Every admin gets the summary: entries, matches, carry-overs or cancellation.
  await emailDrawRunSummaryToStaff(drawId).catch((error) => {
    console.error("[draws] run summary email failed", drawId, error);
  });

  return {
    outcome: result.cancelled ? "cancelled" : "drawn",
    drawId,
    matches: result.createdMatchIds.length,
    carriedOver: result.carriedUserIds.length,
    excluded: result.excluded,
    notDrawn: result.notDrawn,
  };
}

class DrawDeferredError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "DrawDeferredError";
  }
}

/**
 * Re-run a finished draw's shuffle from its stored seed and starting order,
 * and confirm it gives the stored shuffled order.
 */
export function verifyDrawShuffle(
  draw: Pick<WeeklyDraw, "randomSeed" | "shuffledOrder" | "drawLog">,
): boolean {
  const log = draw.drawLog as unknown as DrawLog | null;
  const stored = draw.shuffledOrder as string[] | null;
  if (!draw.randomSeed || !log || !Array.isArray(stored)) return false;
  const replayed = seededShuffle(log.candidates, new SeededRandom(draw.randomSeed));
  return replayed.length === stored.length && replayed.every((id, i) => id === stored[i]);
}

// ---------------------------------------------------------------------------
// The scheduled job
// ---------------------------------------------------------------------------

export interface DrawScanResult {
  runs: RunDrawResult[];
  matchesUpdated: number;
}

/**
 * Every minute: make sure this week's and next week's draws exist, run any
 * draw whose entries have closed, then bring draw matches up to date. While
 * the draw is switched off (enabled.ts) only that last part happens.
 */
export async function runDueDraws(now: Date = new Date()): Promise<DrawScanResult> {
  if (!WEEKLY_DRAW_ENABLED) return { runs: [], matchesUpdated: await reconcileDrawMatches(now) };

  const current = await getCurrentDraw(now);
  await getOrCreateDrawForWeek(nextDrawWeekStart(current.weekStart));

  const due = await prisma.weeklyDraw.findMany({
    where: { status: WeeklyDrawStatus.OPEN, closesAt: { lte: now } },
    orderBy: { closesAt: "asc" },
    select: { id: true },
  });
  const runs: RunDrawResult[] = [];
  const failures: string[] = [];
  for (const draw of due) {
    // One draw failing mustn't stop the others, or the match updates below.
    try {
      const run = await runDraw(draw.id, { runBy: "schedule", now });
      runs.push(run);
      if (run.outcome === "deferred") await emailDrawDeferredToStaff(draw.id, run.reason);
    } catch (error) {
      failures.push(`draw ${draw.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const matchesUpdated = await reconcileDrawMatches(now);
  // Fail the job so it's retried, reported to Sentry and emailed to admins
  // (see the weekly-draw worker).
  if (failures.length > 0) throw new Error(`Draw run failed: ${failures.join("; ")}`);
  return { runs, matchesUpdated };
}

/**
 * Keep each draw match in step with its bet and its deadline. Every update is
 * conditional on the state it read, so a player action racing this is never
 * overwritten.
 */
export async function reconcileDrawMatches(now: Date = new Date()): Promise<number> {
  let changed = 0;

  // A start request nobody answered goes back to waiting.
  changed += (
    await prisma.drawMatch.updateMany({
      where: { status: DrawMatchStatus.PENDING_START, startRequestExpiresAt: { lt: now } },
      data: {
        status: DrawMatchStatus.SCHEDULED,
        startRequestedById: null,
        startRequestExpiresAt: null,
      },
    })
  ).count;

  const started = await prisma.drawMatch.findMany({
    where: { status: DrawMatchStatus.STARTED },
    select: {
      id: true,
      betId: true,
      playBy: true,
      bet: { select: { status: true, outcome: true, settledAt: true } },
    },
  });
  for (const match of started) {
    if (!match.bet || !match.betId) continue;
    const where = { id: match.id, status: DrawMatchStatus.STARTED, betId: match.betId };
    if (match.bet.status === BetStatus.SETTLED) {
      changed += (
        await prisma.drawMatch.updateMany({
          where,
          data: {
            status: DrawMatchStatus.PLAYED,
            outcome: match.bet.outcome,
            playedAt: match.bet.settledAt ?? now,
          },
        })
      ).count;
    } else if (match.bet.status === BetStatus.VOIDED || match.bet.status === BetStatus.CANCELLED) {
      // The prize went back to PlayStake with the void. The pairing stands:
      // the players can start again until the play-by date.
      changed += (
        await prisma.drawMatch.updateMany({
          where,
          data: {
            status: now < match.playBy ? DrawMatchStatus.SCHEDULED : DrawMatchStatus.LAPSED,
            betId: null,
          },
        })
      ).count;
    }
  }

  // Past the play-by date without being started: no prize.
  changed += (
    await prisma.drawMatch.updateMany({
      where: {
        status: { in: [DrawMatchStatus.SCHEDULED, DrawMatchStatus.PENDING_START] },
        playBy: { lt: now },
      },
      data: {
        status: DrawMatchStatus.LAPSED,
        startRequestedById: null,
        startRequestExpiresAt: null,
      },
    })
  ).count;

  return changed;
}
