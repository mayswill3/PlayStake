// =============================================================================
// Integration Tests: the beta sign-up funnel
// =============================================================================
// Source tracking on the beta form, the confirmation's link to register,
// unsubscribing, the beta-access email to people already on the list, and
// the admin funnel numbers.
// =============================================================================

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { randomUUID } from "crypto";
import { Decimal } from "@prisma/client/runtime/client";
import {
  callApi,
  createTestSession,
  createTestUser,
  disconnectTestPrisma,
  getTestPrisma,
  purgeComplianceRecords,
} from "./helpers.js";
import type { TxClient } from "../../src/lib/db/client.js";
import { countBetaAccessCandidates } from "../../src/lib/beta/list.js";

const prisma = getTestPrisma();
const tx = prisma as unknown as TxClient;
const run = randomUUID().slice(0, 8);
const emails: string[] = [];
const userIds: string[] = [];
const betIds: string[] = [];
let gameId: string;
let adminToken: string;
let playerToken: string;

const email = (label: string) => {
  const address = `beta-funnel-${label}-${run}@playstake-test.com`;
  emails.push(address);
  return address;
};

let ip = 0;
const signUp = (body: Record<string, unknown>) =>
  callApi("POST", "/api/beta-signup", {
    body: { consent: true, ...body },
    headers: { "x-forwarded-for": `10.77.${++ip % 250}.${Math.floor(ip / 250) + 1}` },
  });

const confirmations = (address: string) =>
  prisma.emailOutbox.findMany({ where: { toEmail: address, template: "beta.signup-received" } });

async function makeUser(label: string, data: Record<string, unknown> = {}) {
  const user = await createTestUser(tx, { email: email(label) });
  userIds.push(user.id);
  if (Object.keys(data).length) await prisma.user.update({ where: { id: user.id }, data });
  return user;
}

async function connectKick(userId: string, channel: string) {
  await prisma.kickAccount.create({
    data: {
      userId,
      kickUserId: `kick-${channel}`,
      channelSlug: channel,
      accessTokenEnc: "x",
      refreshTokenEnc: "x",
      tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      scope: "user:read",
    },
  });
}

beforeAll(async () => {
  const admin = await createTestUser(tx, { role: "ADMIN" });
  const player = await createTestUser(tx);
  userIds.push(admin.id, player.id);
  adminToken = (await createTestSession(tx, admin.id)).sessionToken;
  playerToken = (await createTestSession(tx, player.id)).sessionToken;

  const dev = await prisma.user.upsert({
    where: { email: "beta-funnel-dev@playstake-test.com" },
    update: {},
    create: { email: "beta-funnel-dev@playstake-test.com", role: "DEVELOPER", displayName: "Funnel Dev", emailVerified: true },
  });
  const profile = await prisma.developerProfile.upsert({
    where: { userId: dev.id },
    update: {},
    create: { userId: dev.id, companyName: "Funnel Co", contactEmail: "beta-funnel-dev@playstake-test.com" },
  });
  gameId = (
    await prisma.game.upsert({
      where: { slug: "beta-funnel-game" },
      update: {},
      create: { developerProfileId: profile.id, name: "Funnel Game", slug: "beta-funnel-game", platformFeePercent: new Decimal("0.05") },
    })
  ).id;
});

afterAll(async () => {
  await prisma.bet.deleteMany({ where: { id: { in: betIds } } });
  await prisma.kickAccount.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.emailOutbox.deleteMany({ where: { OR: [{ toEmail: { in: emails } }, { userId: { in: userIds } }] } });
  await prisma.betaSignup.deleteMany({ where: { OR: [{ email: { in: emails } }, { source: { startsWith: `t${run}` } }] } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await purgeComplianceRecords(prisma, userIds);
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await disconnectTestPrisma();
});

describe("Beta form: where sign-ups came from", () => {
  it("records the utm values from the link, and keeps the first source on a later sign-up", async () => {
    const address = email("utm");
    const res = await signUp({ email: address, utmSource: "Instagram", utmMedium: "social", utmCampaign: "bio" });
    expect(res.status).toBe(201);

    let row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row).toMatchObject({ source: "instagram", medium: "social", campaign: "bio" });

    await signUp({ email: address, utmSource: "tiktok" });
    row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row.source).toBe("instagram");
  });

  it("drops a mangled utm value instead of refusing the sign-up", async () => {
    const address = email("bad-utm");
    const res = await signUp({ email: address, utmSource: "<script>alert(1)</script>", utmMedium: "x".repeat(80) });
    expect(res.status).toBe(201);
    const row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row.source).toBeNull();
    expect(row.medium).toBeNull();
  });
});

describe("Beta confirmation email", () => {
  it("points a player without an account to registration, and counts them as invited", async () => {
    const address = email("player");
    await signUp({ email: address });
    const [mail] = await confirmations(address);
    expect(mail.payload).toMatchObject({ next: "register" });
    expect((mail.payload as { unsubscribeToken?: string }).unsubscribeToken).toMatch(/^[0-9a-f-]{36}$/);
    const row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row.invitedAt).not.toBeNull();
  });

  it("sends someone who already has an account to the app instead", async () => {
    const user = await makeUser("has-account");
    await signUp({ email: user.email });
    const [mail] = await confirmations(user.email);
    expect(mail.payload).toMatchObject({ next: "open-app" });
  });

  it("gives investors the plain confirmation, with no account link", async () => {
    const address = email("investor");
    await signUp({ email: address, name: "Ivy Investor", playerType: "Investor" });
    const [mail] = await confirmations(address);
    expect((mail.payload as { next?: string }).next).toBeUndefined();
    const row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row.invitedAt).toBeNull();
  });
});

describe("Unsubscribing from beta email", () => {
  it("unsubscribes with the token from the email, and resend then sends nothing", async () => {
    const address = email("unsub");
    await signUp({ email: address });
    const { unsubscribeToken } = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });

    const res = await callApi("POST", "/api/beta-signup/unsubscribe", { body: { token: unsubscribeToken } });
    expect(res.status).toBe(200);
    const row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row.unsubscribedAt).not.toBeNull();

    const before = (await confirmations(address)).length;
    await callApi("POST", "/api/beta-signup/resend", { body: { email: address }, headers: { "x-forwarded-for": "10.78.0.1" } });
    expect((await confirmations(address)).length).toBe(before);
  });

  it("accepts a mail provider's one-click POST with the token in the URL", async () => {
    const address = email("one-click");
    await signUp({ email: address });
    const { unsubscribeToken } = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });

    const res = await callApi("POST", `/api/beta-signup/unsubscribe?token=${unsubscribeToken}`, {
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(res.status).toBe(200);
    const row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row.unsubscribedAt).not.toBeNull();
  });

  it("refuses a malformed token", async () => {
    const res = await callApi("POST", "/api/beta-signup/unsubscribe", { body: { token: "not-a-token" } });
    expect(res.status).toBe(400);
  });

  it("re-subscribes someone who signs up again", async () => {
    const address = email("resub");
    await signUp({ email: address });
    await prisma.betaSignup.update({ where: { email: address }, data: { unsubscribedAt: new Date() } });
    await signUp({ email: address });
    const row = await prisma.betaSignup.findUniqueOrThrow({ where: { email: address } });
    expect(row.unsubscribedAt).toBeNull();
  });

  it("puts a one-click List-Unsubscribe header on beta emails", async () => {
    const { renderEmail } = await import("../../src/lib/email/templates.js");
    const token = randomUUID();
    const rendered = renderEmail("beta.access-open", { name: "", unsubscribeToken: token });
    expect(rendered.headers?.["List-Unsubscribe"]).toContain(`/api/beta-signup/unsubscribe?token=${token}`);
    expect(rendered.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(rendered.html).toContain(`/beta/unsubscribe?token=${token}`);
    expect(rendered.text).toContain("Create your account");
  });
});

describe("Beta-access email to people already on the list", () => {
  const sendAccess = (limit: number, token = adminToken) =>
    callApi("POST", "/api/admin/funnel/beta-access", { sessionToken: token, body: { limit } });

  it("is admin-only", async () => {
    expect((await sendAccess(1, playerToken)).status).toBe(403);
  });

  it("emails only players and streamers who were never sent a link, have no account and are subscribed", async () => {
    // Other rows may already be waiting on the list (seed data). This test's
    // rows are dated 1990 so they're the oldest, which makes them the next
    // batches; other rows are left untouched and only counted.
    const baseline = await countBetaAccessCandidates();
    const at = (daysAgo: number) => new Date(Date.UTC(1990, 0, 31 - daysAgo));
    const oldest = email("access-oldest");
    const newer = email("access-newer");
    const streamer = email("access-streamer");
    const investor = email("access-investor");
    const unsubscribed = email("access-unsub");
    const demo = email("access-demo");
    const withAccount = await makeUser("access-account");
    const base = { consentedAt: new Date(), invitedAt: null };
    await prisma.betaSignup.createMany({
      data: [
        { ...base, email: oldest, playerType: "Player", createdAt: at(30) },
        { ...base, email: streamer, playerType: "STREAMER", createdAt: at(20) },
        { ...base, email: newer, playerType: "Player", createdAt: at(10) },
        { ...base, email: investor, playerType: "Investor", createdAt: at(40) },
        { ...base, email: unsubscribed, playerType: "Player", createdAt: at(40), unsubscribedAt: new Date() },
        { ...base, email: demo, playerType: "Player", createdAt: at(40), isDemo: true },
        { ...base, email: withAccount.email.toUpperCase(), playerType: "Player", createdAt: at(40) },
      ],
    });
    emails.push(withAccount.email.toUpperCase());

    const first = await sendAccess(2);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ sent: 2, remaining: baseline + 1 });

    const sentTo = async () =>
      (await prisma.emailOutbox.findMany({ where: { template: "beta.access-open", toEmail: { in: emails } } })).map((row) => row.toEmail).sort();
    expect(await sentTo()).toEqual([oldest, streamer].sort());

    const second = await sendAccess(1);
    expect(second.body).toEqual({ sent: 1, remaining: baseline });
    expect(await sentTo()).toEqual([newer, oldest, streamer].sort());

    // Everyone sent is marked, so nobody here is picked again.
    const signups = await prisma.betaSignup.findMany({ where: { email: { in: [oldest, newer, streamer] } } });
    expect(signups.every((row) => row.invitedAt !== null)).toBe(true);

    const audit = await prisma.adminAuditLog.findFirst({ where: { action: "beta.access_emails_sent", actorId: userIds[0] } });
    expect(audit).not.toBeNull();
  });

  it("refuses a batch outside 1–200", async () => {
    expect((await sendAccess(0)).status).toBe(400);
    expect((await sendAccess(500)).status).toBe(400);
  });
});

describe("Admin funnel numbers", () => {
  it("counts each stage by source, and lists who is ready for a first match", async () => {
    const source = `t${run}`;
    const signups = ["a", "b", "c", "d"].map((label) => email(`stage-${label}`));
    await prisma.betaSignup.createMany({
      data: signups.map((address) => ({ email: address, playerType: "Player", consentedAt: new Date(), source })),
    });

    // b registered; c registered + ID verified + Kick; d all that and played.
    await makeUser("stage-b-user", {}).then((user) => prisma.user.update({ where: { id: user.id }, data: { email: signups[1] } }));
    const ready = await makeUser("stage-c-user", { kycStatus: "VERIFIED" });
    await prisma.user.update({ where: { id: ready.id }, data: { email: signups[2] } });
    await connectKick(ready.id, `ready-${run}`);
    // Longest waiting is shown first; date it early so it's in the first 100.
    await prisma.kickAccount.update({ where: { userId: ready.id }, data: { createdAt: new Date(Date.UTC(1990, 0, 1)) } });
    const played = await makeUser("stage-d-user", { kycStatus: "VERIFIED" });
    await prisma.user.update({ where: { id: played.id }, data: { email: signups[3] } });
    await connectKick(played.id, `played-${run}`);
    const bet = await prisma.bet.create({
      data: {
        gameId,
        playerAId: played.id,
        amount: new Decimal("5"),
        platformFeePercent: new Decimal("0.05"),
        status: "SETTLED",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    betIds.push(bet.id);

    const res = await callApi("GET", "/api/admin/funnel?period=7d", { sessionToken: adminToken });
    expect(res.status).toBe(200);
    const row = res.body.funnel.bySource.find((entry: { source: string }) => entry.source === source);
    expect(row).toMatchObject({ signups: 4, registered: 3, idVerified: 2, kickConnected: 2, played: 1 });

    const readyIds = res.body.readyForFirstMatch.players.map((player: { id: string }) => player.id);
    expect(res.body.readyForFirstMatch.total).toBeGreaterThanOrEqual(readyIds.length);
    expect(readyIds).toContain(ready.id);
    expect(readyIds).not.toContain(played.id);
    expect(res.body.bioLinks[0].url).toContain("utm_source=instagram");
  });

  it("leaves GAMSTOP-registered players off the ready list", async () => {
    const excluded = await makeUser("gamstop", { kycStatus: "VERIFIED", gamstopStatus: "EXCLUDED" });
    await connectKick(excluded.id, `gamstop-${run}`);
    await prisma.kickAccount.update({ where: { userId: excluded.id }, data: { createdAt: new Date(Date.UTC(1990, 0, 1)) } });
    const res = await callApi("GET", "/api/admin/funnel", { sessionToken: adminToken });
    expect(res.body.readyForFirstMatch.players.map((player: { id: string }) => player.id)).not.toContain(excluded.id);
  });

  it("is admin-only", async () => {
    expect((await callApi("GET", "/api/admin/funnel", { sessionToken: playerToken })).status).toBe(403);
  });
});
