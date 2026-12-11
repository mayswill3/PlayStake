// =============================================================================
// Integration Tests: esports events, entered by admins and read by the public pages
// =============================================================================

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "crypto";
import type { TxClient } from "../../src/lib/db/client.js";
import {
  callApi,
  createTestSession,
  createTestUser,
  disconnectTestPrisma,
  getTestPrisma,
  purgeComplianceRecords,
} from "./helpers.js";
import { seedEsportsGames } from "../../prisma/esports-games.js";
import {
  getPublishedEvent,
  listCompletedEvents,
  listSitemapEvents,
  listUpcomingEvents,
} from "../../src/lib/esports/queries.js";

const prisma = getTestPrisma();
const tag = randomUUID().slice(0, 8);
const userIds: string[] = [];
let adminSession = "";
let playerSession = "";

const draft = (overrides: Record<string, unknown> = {}) => ({
  gameSlug: "tekken-8",
  name: `Test Open ${tag}`,
  slug: "",
  startDate: "2026-03-08",
  endDate: "2026-03-10",
  online: false,
  location: "Example Arena, London",
  organiser: "",
  prizePool: "",
  status: "UPCOMING",
  standings: [],
  recap: "",
  sources: [{ label: "Official announcement", url: "https://example.com/open" }],
  published: false,
  ...overrides,
});

beforeAll(async () => {
  await seedEsportsGames(prisma as never);
  const tx = prisma as unknown as TxClient;
  const admin = await createTestUser(tx, { role: "ADMIN" });
  const player = await createTestUser(tx);
  userIds.push(admin.id, player.id);
  adminSession = (await createTestSession(tx, admin.id)).sessionToken;
  playerSession = (await createTestSession(tx, player.id)).sessionToken;
});

afterAll(async () => {
  await prisma.esportsEvent.deleteMany({ where: { name: { contains: tag } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await purgeComplianceRecords(prisma, userIds);
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await disconnectTestPrisma();
});

describe("Esports admin", () => {
  it("refuses anyone who isn't an admin", async () => {
    expect((await callApi("GET", "/api/admin/esports/events")).status).toBe(401);
    const res = await callApi("POST", "/api/admin/esports/events", { sessionToken: playerSession, body: draft() });
    expect(res.status).toBe(403);
  });

  it("creates a draft with a slug from the name, logs it, and keeps it off the public pages", async () => {
    const res = await callApi("POST", "/api/admin/esports/events", { sessionToken: adminSession, body: draft() });
    expect(res.status).toBe(201);
    expect(res.body.event).toMatchObject({
      slug: `test-open-${tag}`,
      gameSlug: "tekken-8",
      startDate: "2026-03-08",
      endDate: "2026-03-10",
      published: false,
    });

    const audit = await prisma.adminAuditLog.findFirst({
      where: { action: "esports.event_created", targetId: res.body.event.id },
    });
    expect(audit?.actorId).toBe(userIds[0]);
    expect(await getPublishedEvent("tekken-8", `test-open-${tag}`)).toBeNull();
    expect((await listSitemapEvents()).some((event) => event.slug === `test-open-${tag}`)).toBe(false);
  });

  it("numbers a second event with the same name instead of clashing", async () => {
    const res = await callApi("POST", "/api/admin/esports/events", { sessionToken: adminSession, body: draft() });
    expect(res.status).toBe(201);
    expect(res.body.event.slug).toBe(`test-open-${tag}-2`);
  });

  it("refuses a slug another event of the same game already uses", async () => {
    const res = await callApi("POST", "/api/admin/esports/events", {
      sessionToken: adminSession,
      body: draft({ name: `Other ${tag}`, slug: `test-open-${tag}` }),
    });
    expect(res.status).toBe(409);
  });

  it("explains what's wrong with an invalid event", async () => {
    const res = await callApi("POST", "/api/admin/esports/events", {
      sessionToken: adminSession,
      body: draft({ published: true, sources: [], online: false, location: "" }),
    });
    expect(res.status).toBe(422);
    const fields = res.body.details.map((issue: { path: string[] }) => issue.path[0]);
    expect(fields).toEqual(expect.arrayContaining(["sources", "location"]));
  });

  it("publishes a completed event with standings, which then shows publicly and in the sitemap", async () => {
    const created = await callApi("POST", "/api/admin/esports/events", {
      sessionToken: adminSession,
      body: draft({ name: `Finals ${tag}` }),
    });
    const id = created.body.event.id;

    const res = await callApi("PATCH", `/api/admin/esports/events/${id}`, {
      sessionToken: adminSession,
      body: draft({
        name: `Finals ${tag}`,
        slug: `final-results-${tag}`,
        status: "COMPLETED",
        published: true,
        prizePool: "US$10,000",
        standings: [
          { placing: "1", name: "Player A", team: "", country: "United Kingdom" },
          { placing: "2", name: "Player B" },
        ],
        recap: "Player A won the final.\n\nPlayer B finished second.",
      }),
    });
    expect(res.status).toBe(200);

    const event = await getPublishedEvent("tekken-8", `final-results-${tag}`);
    expect(event).toMatchObject({
      status: "COMPLETED",
      prizePool: "US$10,000",
      standings: [
        { placing: "1", name: "Player A", country: "United Kingdom" },
        { placing: "2", name: "Player B" },
      ],
    });
    // Empty optional row fields aren't stored.
    expect(event?.standings[0]).not.toHaveProperty("team");
    expect((await listCompletedEvents({ gameSlug: "tekken-8" })).some((e) => e.id === id)).toBe(true);
    expect((await listUpcomingEvents({ gameSlug: "tekken-8" })).some((e) => e.id === id)).toBe(false);
    expect((await listCompletedEvents({ gameSlug: "eafc" })).some((e) => e.id === id)).toBe(false);
    expect(
      (await listSitemapEvents()).some((e) => e.slug === `final-results-${tag}` && e.gameSlug === "tekken-8"),
    ).toBe(true);

    const audit = await prisma.adminAuditLog.findFirst({
      where: { action: "esports.event_updated", targetId: id },
    });
    expect(created.body.event.slug).toBe(`finals-${tag}`);
    expect(audit?.details).toMatchObject({ published: true, previousSlug: `finals-${tag}` });
    expect((audit?.details as { changed: string[] }).changed).toEqual(
      expect.arrayContaining(["status", "published", "standings", "slug"]),
    );
  });

  it("keeps the existing slug when an edit leaves it empty", async () => {
    const created = await callApi("POST", "/api/admin/esports/events", {
      sessionToken: adminSession,
      body: draft({ name: `Keep ${tag}` }),
    });
    const res = await callApi("PATCH", `/api/admin/esports/events/${created.body.event.id}`, {
      sessionToken: adminSession,
      body: draft({ name: `Keep renamed ${tag}`, slug: "" }),
    });
    expect(res.status).toBe(200);
    expect(res.body.event.slug).toBe(created.body.event.slug);
    expect(res.body.event.name).toBe(`Keep renamed ${tag}`);
  });

  it("answers 404 for an event that doesn't exist", async () => {
    const res = await callApi("GET", `/api/admin/esports/events/${randomUUID()}`, { sessionToken: adminSession });
    expect(res.status).toBe(404);
  });
});
