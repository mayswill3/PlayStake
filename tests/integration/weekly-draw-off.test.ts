// =============================================================================
// Integration Tests: the weekly draw while it's switched off
// =============================================================================
// Uses the real switch (src/lib/draws/enabled.ts), which ships as false.
// =============================================================================

import { afterAll, describe, expect, it } from "vitest";
import { callApi, createTestSession, createTestUser, disconnectTestPrisma, getTestPrisma } from "./helpers.js";
import type { TxClient } from "../../src/lib/db/client.js";
import { runDueDraws } from "../../src/lib/draws/service.js";

const prisma = getTestPrisma();
const userIds: string[] = [];
const MATCH_ID = "00000000-0000-4000-8000-000000000000";

async function signedIn(role: "PLAYER" | "ADMIN") {
  const user = await createTestUser(prisma as unknown as TxClient, { role });
  userIds.push(user.id);
  return (await createTestSession(prisma as unknown as TxClient, user.id)).sessionToken;
}

afterAll(async () => {
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await disconnectTestPrisma();
});

describe("Weekly draw switched off", () => {
  it("refuses every player and admin action, and creates nothing", async () => {
    const before = await prisma.weeklyDraw.count();
    const player = await signedIn("PLAYER");
    const admin = await signedIn("ADMIN");
    const calls: Array<["GET" | "POST", string, string, Record<string, unknown> | undefined]> = [
      ["GET", "/api/draws/current", player, undefined],
      ["POST", "/api/draws/current/enter", player, { gameChoice: "EITHER" }],
      ["POST", `/api/draws/matches/${MATCH_ID}/start`, player, {}],
      ["POST", `/api/draws/matches/${MATCH_ID}/respond`, player, { response: "ACCEPT" }],
      ["GET", "/api/admin/draws", admin, undefined],
      ["POST", `/api/admin/draws/${MATCH_ID}/run`, admin, { confirm: "RUN" }],
      ["POST", "/api/admin/draws/matches", admin, {
        playerAId: userIds[0], playerBId: userIds[1], gameType: "ea-sports-fc-27", prizePence: 5000, gamesPerMatch: 3,
      }],
    ];
    for (const [method, path, sessionToken, body] of calls) {
      const res = await callApi(method, path, { sessionToken, body });
      expect(res.status, path).toBe(404);
      expect(res.body.code, path).toBe("WEEKLY_DRAW_OFF");
    }
    expect(await prisma.weeklyDraw.count()).toBe(before);
  });

  it("the worker creates and runs no draws", async () => {
    const before = await prisma.weeklyDraw.count();
    const result = await runDueDraws(new Date("2032-01-04T20:30:00Z"));
    expect(result.runs).toEqual([]);
    expect(await prisma.weeklyDraw.count()).toBe(before);
  });
});
