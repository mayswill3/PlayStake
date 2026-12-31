// =============================================================================
// Integration Tests: Weekly prize draw
// =============================================================================
// Hits the real Docker Postgres. The draw code uses the application's global
// Prisma client, so setup is committed and torn down in afterEach.
//
// Draws here use weeks in early 2031 (GMT, no clock change) so they never
// collide with the real current draw. Every money movement in this file nets
// to zero on PLATFORM_REVENUE (each funded match is voided back), so the
// shared system account ends where it started.
// =============================================================================

import { describe, it, expect, afterEach, afterAll, beforeAll, vi } from "vitest";
import * as crypto from "crypto";
import { Decimal } from "@prisma/client/runtime/client";
import {
  BetFundingSource,
  BetStatus,
  DrawMatchStatus,
  LedgerAccountType,
  RefereeAssignmentStatus,
  WeeklyDrawStatus,
  type DrawGameChoice,
} from "../../generated/prisma/client.js";
import {
  getTestPrisma,
  disconnectTestPrisma,
  createTestSession,
  callApi,
  purgeComplianceRecords,
  withLedgerMutationsAllowed,
  approveTestIdentity,
} from "./helpers.js";
import { MATCH_RULES_VERSION, REFEREE_CODE_VERSION } from "../../src/lib/rules.js";
import { getOrCreateDrawForWeek, runDraw, reconcileDrawMatches, verifyDrawShuffle } from "../../src/lib/draws/service.js";
import { enterDraw } from "../../src/lib/draws/entry.js";
import { nextDrawWeekStart } from "../../src/lib/draws/london-time.js";
import { DRAW_CONFIG, maxWeeklyCostPence } from "../../src/lib/draws/config.js";
import { claimAssignment, listRefereeAssignments, sweepRefereeAssignment } from "../../src/lib/referees/service.js";
import { voidNoShowMatch } from "../../src/lib/lobby/match-lifecycle.js";
import { withTransaction } from "../../src/lib/db/client.js";
import { AppError } from "../../src/lib/errors/index.js";

// The draw ships switched off; these tests cover it switched on. The off state
// is covered in weekly-draw-off.test.ts.
vi.mock("../../src/lib/draws/enabled", () => ({ WEEKLY_DRAW_ENABLED: true }));

const prisma = getTestPrisma();

const FIRST_TEST_WEEK = new Date("2031-01-06T00:00:00Z"); // a Monday, GMT
const DAY = 24 * 60 * 60 * 1000;

/** Test week n: when it starts, a moment while entries are open, and just after they close. */
function week(n: number) {
  const start = new Date(FIRST_TEST_WEEK.getTime() + n * 7 * DAY);
  return {
    start,
    during: new Date(start.getTime() + 2.5 * DAY),
    afterClose: new Date(start.getTime() + 6 * DAY + 20.5 * 60 * 60 * 1000), // Sunday 20:30
  };
}

let fcGameId: string;
const createdUserIds: string[] = [];

beforeAll(async () => {
  const devUser = await prisma.user.upsert({
    where: { email: "challenge-test-dev@playstake-test.com" },
    update: {},
    create: {
      email: "challenge-test-dev@playstake-test.com",
      role: "DEVELOPER",
      displayName: "Challenge Test Dev",
      emailVerified: true,
    },
  });
  const profile = await prisma.developerProfile.upsert({
    where: { userId: devUser.id },
    update: {},
    create: {
      userId: devUser.id,
      companyName: "Challenge Test Studio",
      contactEmail: "challenge-test-dev@playstake-test.com",
      isApproved: true,
    },
  });
  const game = await prisma.game.upsert({
    where: { slug: "ea-sports-fc-27" },
    update: {},
    create: {
      developerProfileId: profile.id,
      name: "EA SPORTS FC 27",
      slug: "ea-sports-fc-27",
      isActive: true,
      platformFeePercent: 0,
    },
  });
  fcGameId = game.id;
});

afterEach(async () => {
  const users = { in: createdUserIds };
  const draws = await prisma.weeklyDraw.findMany({
    where: { weekStart: { gte: FIRST_TEST_WEEK } },
    select: { id: true },
  });
  const drawIds = draws.map((d) => d.id);
  const bets = await prisma.bet.findMany({
    where: { OR: [{ playerAId: users }, { playerBId: users }] },
    select: { id: true },
  });
  const betIds = bets.map((b) => b.id);
  const matchWhere = { OR: [{ drawId: { in: drawIds } }, { playerAId: users }, { playerBId: users }] };
  const matchIds = (await prisma.drawMatch.findMany({ where: matchWhere, select: { id: true } })).map((m) => m.id);

  await prisma.drawMatch.deleteMany({ where: matchWhere });
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "referee_audit_events" DISABLE TRIGGER "referee_audit_events_immutable"',
  );
  try {
    await prisma.refereeAuditEvent.deleteMany({ where: { assignment: { betId: { in: betIds } } } });
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "referee_audit_events" ENABLE TRIGGER "referee_audit_events_immutable"',
    );
  }
  await prisma.refereeAssignment.deleteMany({ where: { betId: { in: betIds } } });
  await withLedgerMutationsAllowed(prisma, () =>
    prisma.ledgerEntry.deleteMany({
      where: {
        OR: [
          { transaction: { betId: { in: betIds } } },
          { ledgerAccount: { userId: users } },
          { ledgerAccount: { betId: { in: betIds } } },
        ],
      },
    }),
  );
  await prisma.transaction.deleteMany({ where: { betId: { in: betIds } } });
  await prisma.ledgerAccount.deleteMany({
    where: { OR: [{ userId: users }, { betId: { in: betIds } }] },
  });
  await prisma.bet.deleteMany({ where: { id: { in: betIds } } });
  await prisma.drawEntry.deleteMany({ where: { OR: [{ drawId: { in: drawIds } }, { userId: users }] } });
  await prisma.weeklyDraw.deleteMany({ where: { id: { in: drawIds } } });
  await prisma.emailOutbox.deleteMany({
    where: {
      OR: [
        { userId: users },
        // Admin alerts go to every admin, including ones outside this test.
        ...betIds.map((id) => ({ dedupeKey: { startsWith: `draw-start-${id}` } })),
        ...matchIds.map((id) => ({ dedupeKey: { startsWith: `draw-created-${id}` } })),
        ...drawIds.map((id) => ({ dedupeKey: { startsWith: `draw-summary-${id}` } })),
        ...drawIds.map((id) => ({ dedupeKey: { startsWith: `draw-deferred-${id}` } })),
        { dedupeKey: { startsWith: "draw-failed-2031-" } },
      ],
    },
  });
  await prisma.session.deleteMany({ where: { userId: users } });
  await prisma.kickAccount.deleteMany({ where: { userId: users } });
  await prisma.refereeProfile.deleteMany({ where: { userId: users } });
  await purgeComplianceRecords(prisma, createdUserIds);
  await prisma.user.deleteMany({ where: { id: users } });
  createdUserIds.length = 0;
});

afterAll(async () => {
  await disconnectTestPrisma();
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

async function makeUser(
  opts: { name?: string; role?: "PLAYER" | "ADMIN"; kyc?: "VERIFIED" | "PENDING"; kick?: boolean; live?: boolean } = {},
) {
  const uid = crypto.randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      email: `draw-${uid}@playstake-test.com`,
      displayName: opts.name ?? `Player ${uid}`,
      role: opts.role ?? "PLAYER",
      emailVerified: true,
      kycStatus: opts.kyc ?? "VERIFIED",
      matchRulesVersion: MATCH_RULES_VERSION,
    },
  });
  createdUserIds.push(user.id);
  if (user.kycStatus === "VERIFIED") await approveTestIdentity(prisma, user.id);
  if (opts.kick ?? true) {
    await prisma.kickAccount.create({
      data: {
        userId: user.id,
        kickUserId: `kick-${crypto.randomUUID()}`,
        channelSlug: `draw-${uid}`,
        displayName: user.displayName,
        accessTokenEnc: "enc",
        refreshTokenEnc: "enc",
        tokenExpiresAt: new Date(Date.now() + 3_600_000),
        scope: "user:read",
        isLive: opts.live ?? false,
        declaredGameId: opts.live ? fcGameId : null,
      },
    });
  }
  return user;
}

async function goLive(userId: string) {
  await prisma.kickAccount.update({ where: { userId }, data: { isLive: true, declaredGameId: fcGameId } });
}

async function session(userId: string) {
  return (await createTestSession(prisma as never, userId)).sessionToken;
}

async function enter(userId: string, n: number, choice: DrawGameChoice = "EA_SPORTS_FC_27") {
  return enterDraw({ userId, gameChoice: choice, now: week(n).during });
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error("Expected an error");
}

async function platformRevenue(): Promise<Decimal> {
  const account = await prisma.ledgerAccount.findFirst({
    where: { accountType: LedgerAccountType.PLATFORM_REVENUE, userId: null, betId: null },
    select: { balance: true },
  });
  return new Decimal(account?.balance ?? 0);
}

async function escrowOf(betId: string): Promise<Decimal> {
  const account = await prisma.ledgerAccount.findFirst({
    where: { betId, accountType: LedgerAccountType.ESCROW },
    select: { balance: true },
  });
  return new Decimal(account?.balance ?? 0);
}

// ---------------------------------------------------------------------------
// Entering
// ---------------------------------------------------------------------------

describe("Entering the weekly draw", () => {
  it("records one free entry and emails a confirmation", async () => {
    const player = await makeUser();
    const entry = await enter(player.id, 0, "EITHER");
    expect(entry).toMatchObject({ entryType: "FREE", gameChoice: "EITHER", qualified: true, guaranteed: false });

    const draw = await prisma.weeklyDraw.findUniqueOrThrow({ where: { id: entry.drawId } });
    expect(draw.weekStart.toISOString()).toBe(week(0).start.toISOString());
    expect(draw.prizeAmount.toString()).toBe(String(DRAW_CONFIG.prizeAmountPence / 100));
    expect(draw.gamesPerMatch).toBe(DRAW_CONFIG.gamesPerMatch);

    const email = await prisma.emailOutbox.findFirst({ where: { userId: player.id, template: "draw.entered" } });
    expect(email).not.toBeNull();
  });

  it("refuses a second entry the same week, in the service and in the database", async () => {
    const player = await makeUser();
    const entry = await enter(player.id, 0);
    const error = await errorOf(enter(player.id, 0, "TEKKEN_8"));
    expect(error.code).toBe("ALREADY_ENTERED");
    await expect(
      prisma.drawEntry.create({ data: { drawId: entry.drawId, userId: player.id, gameChoice: "TEKKEN_8" } }),
    ).rejects.toThrow();
    expect(await prisma.drawEntry.count({ where: { userId: player.id } })).toBe(1);
  });

  it("refuses entry once entries have closed", async () => {
    const player = await makeUser();
    const error = await errorOf(
      enterDraw({ userId: player.id, gameChoice: "EA_SPORTS_FC_27", now: week(0).afterClose }),
    );
    expect(error.code).toBe("DRAW_CLOSED");
    expect(await prisma.drawEntry.count({ where: { userId: player.id } })).toBe(0);
  });

  it("refuses a player whose ID isn't verified", async () => {
    const player = await makeUser({ kyc: "PENDING" });
    const error = await errorOf(enter(player.id, 0));
    expect(error.statusCode).toBe(403);
    expect(await prisma.drawEntry.count({ where: { userId: player.id } })).toBe(0);
  });

  it("refuses a player under 21", async () => {
    const player = await makeUser();
    // 19 in January 2031.
    await approveTestIdentity(prisma, player.id, { dateOfBirth: new Date("2011-06-01") });
    const error = await errorOf(enter(player.id, 0));
    expect(error.code).toBe("OUTSIDE_LAUNCH_SCOPE");
  });

  it("refuses a player marked verified with no approved ID on file", async () => {
    const player = await makeUser();
    await prisma.kycSubmission.deleteMany({ where: { userId: player.id } });
    const error = await errorOf(enter(player.id, 0));
    expect(error.code).toBe("IDENTITY_RECORD_MISSING");
    expect(await prisma.drawEntry.count({ where: { userId: player.id } })).toBe(0);
  });

  it("refuses a player without a connected Kick channel", async () => {
    const player = await makeUser({ kick: false });
    const error = await errorOf(enter(player.id, 0));
    expect(error.code).toBe("KICK_REQUIRED");
  });

  it("the entry API needs a session and a valid game choice", async () => {
    const anonymous = await callApi("POST", "/api/draws/current/enter", { body: { gameChoice: "EITHER" } });
    expect(anonymous.status).toBe(401);
    const player = await makeUser();
    const bad = await callApi("POST", "/api/draws/current/enter", {
      sessionToken: await session(player.id),
      body: { gameChoice: "CHESS" },
    });
    expect(bad.status).toBe(422);
  });
});

// ---------------------------------------------------------------------------
// Running the draw
// ---------------------------------------------------------------------------

describe("Running the weekly draw", () => {
  it("pairs players, carries the odd one over with a guarantee, and records an auditable seed", async () => {
    const admin = await makeUser({ role: "ADMIN", kick: false });
    const players = await Promise.all([makeUser(), makeUser(), makeUser()]);
    for (const p of players) await enter(p.id, 1);
    const draw = await getOrCreateDrawForWeek(week(1).start);

    const early = await runDraw(draw.id, { runBy: "schedule", now: week(1).during });
    expect(early.outcome).toBe("not_due");

    const result = await runDraw(draw.id, { runBy: "schedule", now: week(1).afterClose });
    expect(result).toMatchObject({ outcome: "drawn", matches: 1, carriedOver: 1, excluded: 0 });

    const ran = await prisma.weeklyDraw.findUniqueOrThrow({ where: { id: draw.id } });
    expect(ran.status).toBe(WeeklyDrawStatus.DRAWN);
    expect(ran.randomSeed).toMatch(/^[0-9a-f]{64}$/);
    expect(ran.entrantOrder).toHaveLength(3);
    expect(ran.shuffledOrder).toHaveLength(3);
    expect(verifyDrawShuffle(ran)).toBe(true);

    const matches = await prisma.drawMatch.findMany({ where: { drawId: draw.id } });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ status: DrawMatchStatus.SCHEDULED, gameType: "ea-sports-fc-27", gamesPerMatch: 3 });
    expect(matches[0].playerAId).not.toBe(matches[0].playerBId);
    expect(matches[0].playBy.getTime()).toBe(week(1).afterClose.getTime() + 7 * DAY);

    const paired = new Set([matches[0].playerAId, matches[0].playerBId]);
    const oddOneOut = players.find((p) => !paired.has(p.id))!;
    const next = await getOrCreateDrawForWeek(nextDrawWeekStart(draw.weekStart));
    const carried = await prisma.drawEntry.findMany({ where: { drawId: next.id } });
    expect(carried).toHaveLength(1);
    expect(carried[0]).toMatchObject({ userId: oddOneOut.id, guaranteed: true, carriedFromDrawId: draw.id });

    // Both drawn players are told; the odd one out is told they're through.
    expect(await prisma.emailOutbox.count({ where: { template: "draw.match-drawn", userId: { in: [...paired] } } })).toBe(2);
    expect(await prisma.emailOutbox.count({ where: { template: "draw.carried-over", userId: oddOneOut.id } })).toBe(1);

    // Every admin gets one summary: entries, matches, who was carried over.
    const summary = await prisma.emailOutbox.findUniqueOrThrow({ where: { dedupeKey: `draw-summary-${draw.id}-${admin.id}` } });
    expect(summary).toMatchObject({ template: "admin.alert", toEmail: admin.email });
    const payload = summary.payload as { title: string; facts: Array<{ label: string; value: string }>; lines: string[] };
    expect(payload.title).toMatch(/^Weekly draw run: 1 match/);
    const facts = Object.fromEntries(payload.facts.map((f) => [f.label, f.value]));
    expect(facts).toMatchObject({ Entries: "3", "Matches created": "1", "Carried over": "1", "Not eligible": "0" });
    expect(payload.lines.join("\n")).toContain(oddOneOut.displayName);
    const adminCount = await prisma.user.count({
      where: { role: "ADMIN", accountStatus: "ACTIVE", emailVerified: true, deletedAt: null },
    });
    expect(await prisma.emailOutbox.count({ where: { dedupeKey: { startsWith: `draw-summary-${draw.id}-` } } })).toBe(
      adminCount,
    );
  });

  it("cancels with fewer than two entries and moves them to next week without growing the prize", async () => {
    const admin = await makeUser({ role: "ADMIN", kick: false });
    const player = await makeUser();
    await enter(player.id, 2);
    const draw = await getOrCreateDrawForWeek(week(2).start);

    const result = await runDraw(draw.id, { runBy: "schedule", now: week(2).afterClose });
    expect(result).toMatchObject({ outcome: "cancelled", matches: 0, carriedOver: 1 });
    expect((await prisma.weeklyDraw.findUniqueOrThrow({ where: { id: draw.id } })).status).toBe(
      WeeklyDrawStatus.CANCELLED,
    );
    expect(await prisma.drawMatch.count({ where: { drawId: draw.id } })).toBe(0);

    const next = await getOrCreateDrawForWeek(nextDrawWeekStart(draw.weekStart));
    expect(next.prizeAmount.toString()).toBe(draw.prizeAmount.toString());
    const carried = await prisma.drawEntry.findFirstOrThrow({ where: { drawId: next.id, userId: player.id } });
    expect(carried.guaranteed).toBe(true);

    const summary = await prisma.emailOutbox.findUniqueOrThrow({ where: { dedupeKey: `draw-summary-${draw.id}-${admin.id}` } });
    const payload = summary.payload as { title: string; lines: string[] };
    expect(payload.title).toMatch(/^Weekly draw cancelled/);
    expect(payload.lines.join("\n")).toMatch(/fewer than two eligible entries/);
  });

  it("creates no more matches than the configured cap, so the weekly cost stays at most £150", async () => {
    const cap = DRAW_CONFIG.maxMatchesPerDraw;
    expect(cap).toBe(3);
    expect(maxWeeklyCostPence()).toBe(15_000);

    const players = await Promise.all(Array.from({ length: cap * 2 + 2 }, () => makeUser()));
    for (const p of players) await enter(p.id, 9);
    const draw = await getOrCreateDrawForWeek(week(9).start);
    expect(draw.maxMatches).toBe(cap);

    const result = await runDraw(draw.id, { runBy: "schedule", now: week(9).afterClose });
    // Two players were never reached: not paired, not carried (nobody was guaranteed).
    expect(result).toMatchObject({ outcome: "drawn", matches: cap, carriedOver: 0, notDrawn: 2 });
    expect(await prisma.drawMatch.count({ where: { drawId: draw.id } })).toBe(cap);
  });

  it("running a draw twice creates nothing new", async () => {
    const players = await Promise.all([makeUser(), makeUser(), makeUser(), makeUser(), makeUser()]);
    for (const p of players) await enter(p.id, 3);
    const draw = await getOrCreateDrawForWeek(week(3).start);

    await runDraw(draw.id, { runBy: "schedule", now: week(3).afterClose });
    const before = await prisma.weeklyDraw.findUniqueOrThrow({ where: { id: draw.id } });
    const matchesBefore = await prisma.drawMatch.count({ where: { drawId: draw.id } });
    const next = await getOrCreateDrawForWeek(nextDrawWeekStart(draw.weekStart));
    const carriedBefore = await prisma.drawEntry.count({ where: { drawId: next.id } });

    const again = await runDraw(draw.id, { runBy: "schedule", now: week(3).afterClose });
    expect(again.outcome).toBe("already_run");
    const after = await prisma.weeklyDraw.findUniqueOrThrow({ where: { id: draw.id } });
    expect(after.randomSeed).toBe(before.randomSeed);
    expect(await prisma.drawMatch.count({ where: { drawId: draw.id } })).toBe(matchesBefore);
    expect(await prisma.drawEntry.count({ where: { drawId: next.id } })).toBe(carriedBefore);
    expect(matchesBefore).toBe(2);
    expect(carriedBefore).toBe(1);
  });

  it("leaves out entries that aren't qualified, without carrying them over", async () => {
    const [a, b, unqualified] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    await enter(a.id, 4);
    await enter(b.id, 4);
    const skipped = await enter(unqualified.id, 4);
    await prisma.drawEntry.update({ where: { id: skipped.id }, data: { qualified: false } });
    const draw = await getOrCreateDrawForWeek(week(4).start);

    const result = await runDraw(draw.id, { runBy: "schedule", now: week(4).afterClose });
    expect(result).toMatchObject({ outcome: "drawn", matches: 1, carriedOver: 0, excluded: 1 });
    const match = await prisma.drawMatch.findFirstOrThrow({ where: { drawId: draw.id } });
    expect([match.playerAId, match.playerBId].sort()).toEqual([a.id, b.id].sort());
    const next = await getOrCreateDrawForWeek(nextDrawWeekStart(draw.weekStart));
    expect(await prisma.drawEntry.count({ where: { drawId: next.id, userId: unqualified.id } })).toBe(0);
  });

  it("rechecks eligibility when the draw runs", async () => {
    const [a, b, suspended] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    for (const p of [a, b, suspended]) await enter(p.id, 5);
    await prisma.user.update({ where: { id: suspended.id }, data: { accountStatus: "SUSPENDED" } });
    const draw = await getOrCreateDrawForWeek(week(5).start);

    const result = await runDraw(draw.id, { runBy: "schedule", now: week(5).afterClose });
    expect(result).toMatchObject({ outcome: "drawn", matches: 1, carriedOver: 0, excluded: 1 });
    const entry = await prisma.drawEntry.findFirstOrThrow({ where: { drawId: draw.id, userId: suspended.id } });
    expect(entry.ineligibleReason).toMatch(/^ACCOUNT_RESTRICTED/);
  });

  it("the database refuses a match between a player and themselves", async () => {
    const player = await makeUser();
    await expect(
      prisma.drawMatch.create({
        data: {
          source: "ADMIN",
          playerAId: player.id,
          playerBId: player.id,
          gameType: "ea-sports-fc-27",
          prizeAmount: new Decimal(50),
          gamesPerMatch: 3,
          playBy: new Date(Date.now() + DAY),
        },
      }),
    ).rejects.toThrow();
  });

  it("an admin can run a draw early, once, with a typed confirmation", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const [a, b] = await Promise.all([makeUser(), makeUser()]);
    await enter(a.id, 6);
    await enter(b.id, 6);
    const draw = await getOrCreateDrawForWeek(week(6).start);
    const token = await session(admin.id);

    const unconfirmed = await callApi("POST", `/api/admin/draws/${draw.id}/run`, { sessionToken: token, body: {} });
    expect(unconfirmed.status).toBe(422);
    const player = await callApi("POST", `/api/admin/draws/${draw.id}/run`, {
      sessionToken: await session(a.id),
      body: { confirm: "RUN" },
    });
    expect(player.status).toBe(403);

    const run = await callApi("POST", `/api/admin/draws/${draw.id}/run`, { sessionToken: token, body: { confirm: "RUN" } });
    expect(run.status).toBe(200);
    expect(run.body.result).toMatchObject({ outcome: "drawn", matches: 1 });
    expect((await prisma.weeklyDraw.findUniqueOrThrow({ where: { id: draw.id } })).runByUserId).toBe(admin.id);

    const again = await callApi("POST", `/api/admin/draws/${draw.id}/run`, { sessionToken: token, body: { confirm: "RUN" } });
    expect(again.status).toBe(409);
  });
});

// ---------------------------------------------------------------------------
// Playing a prize match
// ---------------------------------------------------------------------------

async function createPrizeMatch(adminToken: string, playerAId: string, playerBId: string) {
  const res = await callApi("POST", "/api/admin/draws/matches", {
    sessionToken: adminToken,
    body: { playerAId, playerBId, gameType: "ea-sports-fc-27", prizePence: 5000, gamesPerMatch: 3 },
  });
  expect(res.status).toBe(201);
  return res.body.match.id as string;
}

async function startAndAccept(matchId: string, aToken: string, bToken: string): Promise<string> {
  const start = await callApi("POST", `/api/draws/matches/${matchId}/start`, { sessionToken: aToken, body: {} });
  expect(start.status).toBe(200);
  expect(start.body.status).toBe("PENDING_START");
  const accept = await callApi("POST", `/api/draws/matches/${matchId}/respond`, {
    sessionToken: bToken,
    body: { response: "ACCEPT" },
  });
  expect(accept.status).toBe(200);
  expect(accept.body.status).toBe("STARTED");
  return accept.body.betId as string;
}

describe("Playing a prize match", () => {
  it("an admin-made match is funded by PlayStake when both players start it, and a void returns the money", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const a = await makeUser({ name: "Alpha" });
    const b = await makeUser({ name: "Bravo" });
    const [adminToken, aToken, bToken] = await Promise.all([session(admin.id), session(a.id), session(b.id)]);

    const notAdmin = await callApi("POST", "/api/admin/draws/matches", {
      sessionToken: aToken,
      body: { playerAId: a.id, playerBId: b.id, gameType: "ea-sports-fc-27", prizePence: 5000, gamesPerMatch: 3 },
    });
    expect(notAdmin.status).toBe(403);

    const matchId = await createPrizeMatch(adminToken, a.id, b.id);
    expect(await prisma.emailOutbox.count({ where: { template: "draw.match-drawn", userId: { in: [a.id, b.id] } } })).toBe(2);
    // Every admin hears the match was made, including the one who made it.
    const created = await prisma.emailOutbox.findUniqueOrThrow({ where: { dedupeKey: `draw-created-${matchId}-${admin.id}` } });
    expect(created).toMatchObject({ template: "admin.alert", toEmail: admin.email });
    expect((created.payload as { title: string }).title).toBe("Prize match created: Alpha vs Bravo");

    // Not live yet: can't start.
    const offline = await callApi("POST", `/api/draws/matches/${matchId}/start`, { sessionToken: aToken, body: {} });
    expect(offline.status).toBe(409);
    await goLive(a.id);
    await goLive(b.id);

    const start = await callApi("POST", `/api/draws/matches/${matchId}/start`, { sessionToken: aToken, body: {} });
    expect(start.status).toBe(200);
    // The requester can't accept their own request.
    const self = await callApi("POST", `/api/draws/matches/${matchId}/respond`, {
      sessionToken: aToken,
      body: { response: "ACCEPT" },
    });
    expect(self.status).toBe(409);

    const revenueBefore = await platformRevenue();
    const accept = await callApi("POST", `/api/draws/matches/${matchId}/respond`, {
      sessionToken: bToken,
      body: { response: "ACCEPT" },
    });
    expect(accept.status).toBe(200);
    const betId = accept.body.betId as string;

    const bet = await prisma.bet.findUniqueOrThrow({ where: { id: betId } });
    expect(bet).toMatchObject({
      status: BetStatus.MATCHED,
      fundingSource: BetFundingSource.PLATFORM,
      playerAId: a.id,
      playerBId: b.id,
    });
    expect(bet.amount.toString()).toBe("25");
    expect(Number(bet.platformFeePercent)).toBe(0);
    expect((await escrowOf(betId)).toString()).toBe("50");
    expect((await platformRevenue()).sub(revenueBefore).toString()).toBe("-50");
    // Neither player was charged: no balance account was even needed.
    expect(await prisma.ledgerAccount.count({ where: { userId: { in: [a.id, b.id] } } })).toBe(0);

    const match = await prisma.drawMatch.findUniqueOrThrow({ where: { id: matchId } });
    expect(match).toMatchObject({ status: DrawMatchStatus.STARTED, betId });
    expect(await prisma.emailOutbox.count({ where: { dedupeKey: `draw-start-${betId}-${admin.id}` } })).toBe(1);

    // Staff get longer than the usual 10 minutes to claim a prize match.
    const assignment = await prisma.refereeAssignment.findUniqueOrThrow({ where: { betId } });
    const at = (minutes: number) => new Date(assignment.updatedAt.getTime() + minutes * 60_000);
    expect(await withTransaction((tx) => sweepRefereeAssignment(tx, assignment.id, at(11)))).toBeNull();
    expect(await withTransaction((tx) => sweepRefereeAssignment(tx, assignment.id, at(31)))).toBe("expired_unclaimed");

    expect((await prisma.bet.findUniqueOrThrow({ where: { id: betId } })).status).toBe(BetStatus.VOIDED);
    expect((await escrowOf(betId)).toString()).toBe("0");
    expect((await platformRevenue()).toString()).toBe(revenueBefore.toString());

    // The pairing goes back to waiting, so they can start again before the deadline.
    expect(await reconcileDrawMatches()).toBeGreaterThanOrEqual(1);
    const reverted = await prisma.drawMatch.findUniqueOrThrow({ where: { id: matchId } });
    expect(reverted).toMatchObject({ status: DrawMatchStatus.SCHEDULED, betId: null });
  });

  it("only admins can referee a prize match, and ordinary referees don't see it", async () => {
    const admin = await makeUser({ role: "ADMIN" });
    const a = await makeUser({ live: true });
    const b = await makeUser({ live: true });
    const referee = await makeUser();
    const refereeProfile = await prisma.refereeProfile.create({
      data: {
        userId: referee.id,
        status: "APPROVED",
        isAvailable: true,
        approvedAt: new Date(),
        codeVersion: REFEREE_CODE_VERSION,
        codeAcceptedAt: new Date(),
      },
    });
    await prisma.refereeQualification.create({ data: { refereeProfileId: refereeProfile.id, gameId: fcGameId } });

    const adminToken = await session(admin.id);
    const matchId = await createPrizeMatch(adminToken, a.id, b.id);
    const betId = await startAndAccept(matchId, await session(a.id), await session(b.id));
    const assignment = await prisma.refereeAssignment.findUniqueOrThrow({ where: { betId } });

    try {
      const visible = await listRefereeAssignments(referee.id, "available");
      expect(visible.map((x) => x.id)).not.toContain(assignment.id);
      await expect(claimAssignment(referee.id, assignment.id)).rejects.toThrow(/staff/);

      // An admin needs a staff referee profile and the Referee Code first.
      await expect(claimAssignment(admin.id, assignment.id)).rejects.toThrow(/Weekly Draw page/);
      const setUp = await callApi("POST", "/api/admin/draws/referee-profile", { sessionToken: adminToken });
      expect(setUp.status).toBe(200);
      expect(setUp.body.profile.status).toBe("APPROVED");
      expect(await prisma.refereeQualification.count({ where: { refereeProfileId: setUp.body.profile.id } })).toBe(0);
      await prisma.refereeProfile.update({
        where: { userId: admin.id },
        data: { codeVersion: REFEREE_CODE_VERSION, codeAcceptedAt: new Date() },
      });

      const adminView = await listRefereeAssignments(admin.id, "available");
      expect(adminView.map((x) => x.id)).toContain(assignment.id);
      await claimAssignment(admin.id, assignment.id);
      const claimed = await prisma.refereeAssignment.findUniqueOrThrow({ where: { id: assignment.id } });
      expect(claimed.status).toBe(RefereeAssignmentStatus.ASSIGNED);
      expect(claimed.refereeProfileId).toBe(setUp.body.profile.id);
    } finally {
      // Return PlayStake's money so the shared revenue account nets to zero.
      await withTransaction((tx) => voidNoShowMatch(tx, betId));
    }
    expect((await escrowOf(betId)).toString()).toBe("0");
  });
});

// ---------------------------------------------------------------------------
// Worker failure alert
// ---------------------------------------------------------------------------

describe("Weekly draw worker failure alert", () => {
  it("emails every admin after the last attempt fails, at most once an hour", async () => {
    const { onWeeklyDrawJobFailed } = await import("../../src/workers/weekly-draw.worker.js");
    const admin = await makeUser({ role: "ADMIN", kick: false });
    const now = new Date("2031-03-02T20:05:00Z");
    const key = `draw-failed-2031-03-02T20-${admin.id}`;
    const err = new Error("connection reset");

    // An earlier attempt is retried, so nobody is emailed yet.
    expect(await onWeeklyDrawJobFailed({ id: "1", attemptsMade: 1, opts: { attempts: 3 } }, err, now)).toBe(false);
    expect(await prisma.emailOutbox.count({ where: { dedupeKey: key } })).toBe(0);

    expect(await onWeeklyDrawJobFailed({ id: "1", attemptsMade: 3, opts: { attempts: 3 } }, err, now)).toBe(true);
    const email = await prisma.emailOutbox.findUniqueOrThrow({ where: { dedupeKey: key } });
    expect(email).toMatchObject({ template: "admin.alert", toEmail: admin.email });
    expect((email.payload as { detail: string }).detail).toContain("connection reset");

    // The next scan fails a minute later: still one email this hour.
    const later = new Date(now.getTime() + 60_000);
    await onWeeklyDrawJobFailed({ id: "2", attemptsMade: 3, opts: { attempts: 3 } }, err, later);
    expect(await prisma.emailOutbox.count({ where: { dedupeKey: key } })).toBe(1);
  });
});
