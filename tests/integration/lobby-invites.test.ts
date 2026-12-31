// =============================================================================
// Integration Tests: Challenge inbox (GET /api/lobby/invites) + Accept handoff
// =============================================================================
// Proves the notification surface: a challenge-created INVITED entry surfaces to
// the challenged Player B via the scoped read, and Accept goes through the
// existing POST /api/lobby/respond (the sole escrow handoff — this feature adds
// no money-path code). Committed writes + explicit teardown, same as the
// challenge suite.
// =============================================================================

import { MATCH_RULES_VERSION } from "../../src/lib/rules.js";
import { describe, it, expect, afterEach, afterAll, beforeAll } from "vitest";
import * as crypto from "crypto";
import { Decimal } from "@prisma/client/runtime/client";
import {
  getTestPrisma,
  disconnectTestPrisma,
  createTestSession,
  callApi,
  purgeComplianceRecords,
  withLedgerMutationsAllowed,
  approveTestIdentity,
} from "./helpers.js";
import {
  createChallenge,
  runLobbyExpiryScan,
} from "../../src/lib/lobby/service.js";
import {
  LedgerAccountType,
  LobbyStatus,
  StreamChallengeStatus,
} from "../../generated/prisma/client.js";
import { dollarsToCents } from "../../src/lib/utils/money.js";

const prisma = getTestPrisma();
const DECLARED_SLUG = "ea-sports-fc-27";
let gameId: string;
const createdUserIds: string[] = [];

beforeAll(async () => {
  const devUser = await prisma.user.upsert({
    where: { email: "invites-test-dev@playstake-test.com" },
    update: {},
    create: {
      email: "invites-test-dev@playstake-test.com",
      role: "DEVELOPER",
      displayName: "Invites Test Dev",
      emailVerified: true,
    },
  });
  const profile = await prisma.developerProfile.upsert({
    where: { userId: devUser.id },
    update: {},
    create: {
      userId: devUser.id,
      companyName: "Invites Test Studio",
      contactEmail: "invites-test-dev@playstake-test.com",
      isApproved: true,
    },
  });
  const game = await prisma.game.upsert({
    where: { slug: DECLARED_SLUG },
    update: {},
    create: {
      developerProfileId: profile.id,
      name: "EA SPORTS FC 27",
      slug: DECLARED_SLUG,
      isActive: true,
      platformFeePercent: 0,
    },
  });
  gameId = game.id;
});

afterEach(async () => {
  if (createdUserIds.length === 0) return;
  const bets = await prisma.bet.findMany({
    where: {
      OR: [{ playerAId: { in: createdUserIds } }, { playerBId: { in: createdUserIds } }],
    },
    select: { id: true },
  });
  const betIds = bets.map((b) => b.id);
  await withLedgerMutationsAllowed(prisma, () =>
    prisma.ledgerEntry.deleteMany({
      where: {
        OR: [
          { ledgerAccount: { userId: { in: createdUserIds } } },
          { ledgerAccount: { betId: { in: betIds } } },
        ],
      },
    }),
  );
  await prisma.transaction.deleteMany({ where: { betId: { in: betIds } } });
  await prisma.ledgerAccount.deleteMany({
    where: { OR: [{ userId: { in: createdUserIds } }, { betId: { in: betIds } }] },
  });
  await prisma.lobbyEntry.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.kickAccount.deleteMany({ where: { userId: { in: createdUserIds } } });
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
  await prisma.bet.deleteMany({ where: { id: { in: betIds } } });
  await purgeComplianceRecords(prisma, createdUserIds);
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  createdUserIds.length = 0;
});

afterAll(async () => {
  await disconnectTestPrisma();
});

async function makeUser(displayName: string): Promise<{ id: string }> {
  const uid = crypto.randomUUID().substring(0, 8);
  const user = await prisma.user.create({
    data: {
      email: `invites-${uid}@playstake-test.com`,
      displayName,
      role: "PLAYER",
      emailVerified: true,
      // Age and identity verified: the gate for any stake.
      kycStatus: "VERIFIED",
      // Has accepted the current Match Rules, as every stream player must.
      matchRulesVersion: MATCH_RULES_VERSION,
    },
  });
  createdUserIds.push(user.id);
  await approveTestIdentity(prisma, user.id);
  return { id: user.id };
}

async function fundUser(userId: string, dollars: number): Promise<void> {
  await prisma.ledgerAccount.create({
    data: {
      userId,
      accountType: LedgerAccountType.PLAYER_BALANCE,
      balance: new Decimal(dollars),
      currency: "GBP",
    },
  });
}

async function balanceCents(userId: string): Promise<number> {
  const account = await prisma.ledgerAccount.findUnique({
    where: { userId_accountType: { userId, accountType: LedgerAccountType.PLAYER_BALANCE } },
    select: { balance: true },
  });
  return account ? dollarsToCents(account.balance) : 0;
}

async function makeLiveStreamer(slug: string): Promise<{ id: string }> {
  const streamer = await makeUser("Streamer");
  await prisma.kickAccount.create({
    data: {
      userId: streamer.id,
      kickUserId: `kick-${crypto.randomUUID()}`,
      channelSlug: slug,
      displayName: "Streamer",
      accessTokenEnc: "enc",
      refreshTokenEnc: "enc",
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
      scope: "user:read",
      isLive: true,
      declaredGameId: gameId,
    },
  });
  return { id: streamer.id };
}

/** A challenger live on Kick with the same game: every match is refereed. */
async function makeLiveViewer(displayName: string): Promise<{ id: string }> {
  const viewer = await makeUser(displayName);
  const uid = crypto.randomUUID();
  await prisma.kickAccount.create({
    data: {
      userId: viewer.id,
      kickUserId: `kick-${uid}`,
      channelSlug: `viewer-${uid.slice(0, 8)}`,
      displayName,
      accessTokenEnc: "enc",
      refreshTokenEnc: "enc",
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
      scope: "user:read",
      isLive: true,
      declaredGameId: gameId,
    },
  });
  return viewer;
}

async function sessionFor(userId: string): Promise<string> {
  const { sessionToken } = await createTestSession(prisma as never, userId);
  return sessionToken;
}

describe("Challenge inbox", () => {
  it("surfaces an incoming challenge to the challenged Player B via GET /api/lobby/invites", async () => {
    const slug = `inbox-${crypto.randomUUID().substring(0, 8)}`;
    const streamer = await makeLiveStreamer(slug);
    const viewer = await makeLiveViewer("Viewer");
    await fundUser(viewer.id, 50);

    const challenge = await createChallenge({
      challengerUserId: viewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });

    const streamerToken = await sessionFor(streamer.id);
    const res = await callApi("GET", "/api/lobby/invites", { sessionToken: streamerToken });

    expect(res.status).toBe(200);
    expect(typeof res.body.sseEnabled).toBe("boolean");
    expect(res.body.invites).toHaveLength(1);
    const invite = res.body.invites[0];
    expect(invite.lobbyEntryId).toBe(challenge.streamerLobbyEntryId);
    expect(invite.gameType).toBe("ea-sports-fc-27");
    expect(invite.gameName).toBe("EA SPORTS FC 27");
    expect(invite.stakeAmount).toBe(500);
    expect(invite.from.userId).toBe(viewer.id);
    expect(invite.from.displayName).toBe("Viewer");

    // The challenger does NOT see it as an incoming invite (they're Player A).
    const viewerToken = await sessionFor(viewer.id);
    const viewerRes = await callApi("GET", "/api/lobby/invites", { sessionToken: viewerToken });
    expect(viewerRes.body.invites).toHaveLength(0);
    expect(viewerRes.body.outgoing).toHaveLength(1);
    expect(viewerRes.body.outgoing[0]).toMatchObject({
      challengeId: challenge.challengeId,
      status: "PENDING",
      stakeAmount: 500,
      gameType: "ea-sports-fc-27",
    });
  });

  it("Accept routes through POST /api/lobby/respond and escrows both players", async () => {
    const STAKE = 500;
    const slug = `accept-${crypto.randomUUID().substring(0, 8)}`;
    const streamer = await makeLiveStreamer(slug);
    const viewer = await makeLiveViewer("Viewer");
    await fundUser(viewer.id, 50);
    await fundUser(streamer.id, 50);

    const challenge = await createChallenge({
      challengerUserId: viewer.id,
      streamerChannelSlug: slug,
      stakeAmount: STAKE,
    });

    const streamerToken = await sessionFor(streamer.id);
    const res = await callApi("POST", "/api/lobby/respond", {
      sessionToken: streamerToken,
      body: { lobbyEntryId: challenge.streamerLobbyEntryId, response: "ACCEPT" },
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("MATCHED");

    // Escrow handoff really ran (via the existing route): both balances dropped.
    expect(await balanceCents(viewer.id)).toBe(5000 - STAKE);
    expect(await balanceCents(streamer.id)).toBe(5000 - STAKE);

    // Invite is consumed — inbox is now empty for the streamer.
    const inbox = await callApi("GET", "/api/lobby/invites", { sessionToken: streamerToken });
    expect(inbox.body.invites).toHaveLength(0);
  });

  it("won't lock the challenger's stake if they have self-excluded since challenging", async () => {
    const slug = `excluded-${crypto.randomUUID().substring(0, 8)}`;
    const streamer = await makeLiveStreamer(slug);
    const viewer = await makeLiveViewer("Viewer");
    await fundUser(viewer.id, 50);
    await fundUser(streamer.id, 50);

    const challenge = await createChallenge({
      challengerUserId: viewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });
    // Recorded directly so the challenge survives: starting a break through
    // the service would also withdraw it.
    await prisma.playBreak.create({
      data: {
        userId: viewer.id,
        type: "SELF_EXCLUSION",
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 182 * 24 * 60 * 60 * 1000),
      },
    });

    const res = await callApi("POST", "/api/lobby/respond", {
      sessionToken: await sessionFor(streamer.id),
      body: { lobbyEntryId: challenge.streamerLobbyEntryId, response: "ACCEPT" },
    });

    expect(res.status).toBe(409);
    // The reason is the challenger's business, not the streamer's.
    expect(res.body.error).toMatch(/isn't available/);
    expect(res.body.error).not.toMatch(/exclu/i);
    expect(await balanceCents(viewer.id)).toBe(5000);
    expect(await balanceCents(streamer.id)).toBe(5000);
  });

  it("caps how often the same two players can play each other in an hour", async () => {
    const slug = `pair-${crypto.randomUUID().substring(0, 8)}`;
    const streamer = await makeLiveStreamer(slug);
    const viewer = await makeLiveViewer("Viewer");
    await fundUser(viewer.id, 50);
    await fundUser(streamer.id, 50);
    for (let i = 0; i < 5; i++) {
      await prisma.bet.create({
        data: {
          gameId,
          playerAId: viewer.id,
          playerBId: streamer.id,
          amount: new Decimal("1.00"),
          status: "SETTLED",
          platformFeePercent: 0,
          expiresAt: new Date(),
        },
      });
    }

    const challenge = await createChallenge({
      challengerUserId: viewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });
    const res = await callApi("POST", "/api/lobby/respond", {
      sessionToken: await sessionFor(streamer.id),
      body: { lobbyEntryId: challenge.streamerLobbyEntryId, response: "ACCEPT" },
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/5 times in the last hour/);
    expect(await balanceCents(viewer.id)).toBe(5000);
  });

  it("a declined challenge no longer surfaces in the inbox", async () => {
    const slug = `decline-${crypto.randomUUID().substring(0, 8)}`;
    const streamer = await makeLiveStreamer(slug);
    const viewer = await makeLiveViewer("Viewer");
    await fundUser(viewer.id, 50);

    const challenge = await createChallenge({
      challengerUserId: viewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });

    const streamerToken = await sessionFor(streamer.id);
    const declined = await callApi("POST", "/api/lobby/respond", {
      sessionToken: streamerToken,
      body: { lobbyEntryId: challenge.streamerLobbyEntryId, response: "DECLINE" },
    });
    expect(declined.status).toBe(200);

    const inbox = await callApi("GET", "/api/lobby/invites", { sessionToken: streamerToken });
    expect(inbox.body.invites).toHaveLength(0);

    const persisted = await prisma.streamChallenge.findUniqueOrThrow({
      where: { id: challenge.challengeId },
    });
    expect(persisted.status).toBe(StreamChallengeStatus.DECLINED);
    const entries = await prisma.lobbyEntry.findMany({
      where: {
        id: {
          in: [challenge.challengerLobbyEntryId, challenge.streamerLobbyEntryId],
        },
      },
      select: { status: true },
    });
    expect(entries.map((entry) => entry.status)).toEqual([
      LobbyStatus.CANCELLED,
      LobbyStatus.CANCELLED,
    ]);
  });

  it("lets the challenger cancel a pending outgoing challenge", async () => {
    const slug = `cancel-${crypto.randomUUID().substring(0, 8)}`;
    const streamer = await makeLiveStreamer(slug);
    const viewer = await makeLiveViewer("Viewer");
    await fundUser(viewer.id, 50);

    const challenge = await createChallenge({
      challengerUserId: viewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });
    const viewerToken = await sessionFor(viewer.id);
    const cancelled = await callApi(
      "DELETE",
      `/api/lobby/challenges/${challenge.challengeId}`,
      { sessionToken: viewerToken },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("CANCELLED");

    const persisted = await prisma.streamChallenge.findUniqueOrThrow({
      where: { id: challenge.challengeId },
    });
    expect(persisted.status).toBe(StreamChallengeStatus.CANCELLED);

    const streamerToken = await sessionFor(streamer.id);
    const inbox = await callApi("GET", "/api/lobby/invites", {
      sessionToken: streamerToken,
    });
    expect(inbox.body.invites).toHaveLength(0);
  });

  it("accepting one challenge cancels the streamer's other pending invitations", async () => {
    const slug = `single-accept-${crypto.randomUUID().substring(0, 8)}`;
    const streamer = await makeLiveStreamer(slug);
    const firstViewer = await makeLiveViewer("First viewer");
    const secondViewer = await makeLiveViewer("Second viewer");
    await fundUser(streamer.id, 50);
    await fundUser(firstViewer.id, 50);
    await fundUser(secondViewer.id, 50);

    const first = await createChallenge({
      challengerUserId: firstViewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });
    const second = await createChallenge({
      challengerUserId: secondViewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });

    const streamerToken = await sessionFor(streamer.id);
    const accepted = await callApi("POST", "/api/lobby/respond", {
      sessionToken: streamerToken,
      body: {
        lobbyEntryId: first.streamerLobbyEntryId,
        response: "ACCEPT",
      },
    });
    expect(accepted.status).toBe(200);

    const persisted = await prisma.streamChallenge.findMany({
      where: { id: { in: [first.challengeId, second.challengeId] } },
      select: { id: true, status: true },
    });
    const statuses = new Map(persisted.map((item) => [item.id, item.status]));
    expect(statuses.get(first.challengeId)).toBe(StreamChallengeStatus.ACCEPTED);
    expect(statuses.get(second.challengeId)).toBe(StreamChallengeStatus.CANCELLED);

    const secondEntries = await prisma.lobbyEntry.findMany({
      where: {
        id: {
          in: [second.challengerLobbyEntryId, second.streamerLobbyEntryId],
        },
      },
      select: { status: true },
    });
    expect(secondEntries.every((entry) => entry.status === LobbyStatus.CANCELLED)).toBe(true);
  });

  it("expires a targeted challenge and both of its lobby entries as one unit", async () => {
    const slug = `expire-${crypto.randomUUID().substring(0, 8)}`;
    await makeLiveStreamer(slug);
    const viewer = await makeLiveViewer("Viewer");
    await fundUser(viewer.id, 50);

    const challenge = await createChallenge({
      challengerUserId: viewer.id,
      streamerChannelSlug: slug,
      stakeAmount: 500,
    });
    const past = new Date(Date.now() - 1_000);
    await prisma.streamChallenge.update({
      where: { id: challenge.challengeId },
      data: { expiresAt: past },
    });

    const result = await runLobbyExpiryScan();
    expect(result.streamChallengesExpired).toBeGreaterThanOrEqual(1);

    const persisted = await prisma.streamChallenge.findUniqueOrThrow({
      where: { id: challenge.challengeId },
    });
    expect(persisted.status).toBe(StreamChallengeStatus.EXPIRED);
    const entries = await prisma.lobbyEntry.findMany({
      where: {
        id: {
          in: [challenge.challengerLobbyEntryId, challenge.streamerLobbyEntryId],
        },
      },
      select: { status: true },
    });
    expect(entries.every((entry) => entry.status === LobbyStatus.EXPIRED)).toBe(true);
  });
});
