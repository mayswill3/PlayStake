// =============================================================================
// Integration Tests: Venue tournaments
// =============================================================================

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { callApi, createTestSession, createTestUser, disconnectTestPrisma, getTestPrisma, purgeComplianceRecords } from "./helpers.js";
import type { TxClient } from "../../src/lib/db/client.js";
import { purgeTournamentContacts } from "../../src/lib/tournaments/service.js";
import type { TournamentSnapshot } from "../../src/lib/tournaments/views.js";

const prisma = getTestPrisma();
const tx = prisma as unknown as TxClient;
const uid = crypto.randomUUID().slice(0, 8);
const VENUE = `test-bar-${uid}`;
const BASE = `/api/venues/${VENUE}`;
const userIds: string[] = [];
let venueId: string;
let staff: string;
let outsider: string;
let admin: string;
let outsiderEmail: string;

async function person(role: "PLAYER" | "ADMIN") {
  const user = await createTestUser(tx, { role });
  userIds.push(user.id);
  return { ...user, token: (await createTestSession(tx, user.id)).sessionToken };
}

const details = {
  title: "FC 27 Friday", game: "EA SPORTS FC 27", prize: "£50 bar tab", details: "", startsAt: "2031-07-04T19:30", maxPlayers: 16,
};

async function create(overrides = {}) {
  const res = await callApi("POST", `${BASE}/manage`, { sessionToken: staff, body: { ...details, ...overrides } });
  expect(res.status).toBe(201);
  return res.body.slug as string;
}
const guest = (n: number | string, extra = {}) => ({
  playerName: `Player ${n}`, fullName: "Sam Test", email: `guest-${uid}-${n}@playstake-test.com`, confirmAdult: true, ...extra,
});
const signUp = (slug: string, body: Record<string, unknown>, sessionToken?: string) =>
  callApi("POST", `${BASE}/tournaments/${slug}`, { body, sessionToken });
const act = (slug: string, body: Record<string, unknown>, sessionToken = staff) =>
  callApi("POST", `${BASE}/manage/${slug}`, { body, sessionToken });
const snapshot = async (slug: string) => (await callApi("GET", `${BASE}/tournaments/${slug}`)).body as TournamentSnapshot;

async function started(players: number) {
  const slug = await create();
  for (let i = 0; i < players; i += 1) expect((await act(slug, { action: "add-player", playerName: `Player ${i}` })).status).toBe(200);
  expect((await act(slug, { action: "start", who: "everyone" })).status).toBe(200);
  return slug;
}

beforeAll(async () => {
  venueId = (await prisma.venue.create({ data: { slug: VENUE, name: "Test Bar", published: true } })).id;
  const s = await person("PLAYER");
  staff = s.token;
  await prisma.venueStaff.create({ data: { venueId, userId: s.id } });
  const o = await person("PLAYER");
  outsider = o.token;
  outsiderEmail = o.email;
  admin = (await person("ADMIN")).token;
});

afterAll(async () => {
  await prisma.tournamentMatch.deleteMany({ where: { tournament: { venueId } } });
  await prisma.venueTournament.deleteMany({ where: { venueId } });
  await prisma.venue.delete({ where: { id: venueId } });
  await prisma.emailOutbox.deleteMany({ where: { toEmail: { contains: `guest-${uid}` } } });
  await prisma.emailOutbox.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await purgeComplianceRecords(prisma, userIds);
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await disconnectTestPrisma();
});

describe("Signing up", () => {
  it("takes a guest, emails them, and keeps their details off the public bracket", async () => {
    const slug = await create();
    const res = await signUp(slug, guest(1));
    expect(res.status).toBe(201);
    const publicView = JSON.stringify(await snapshot(slug));
    expect(publicView).toContain("Player 1");
    expect(publicView).not.toMatch(/Sam Test|@playstake-test/);
    const email = await prisma.emailOutbox.findFirst({ where: { template: "venue.signed-up", toEmail: guest(1).email } });
    expect(JSON.stringify(email?.payload)).toContain("19:30");

    const desk = await callApi("GET", `${BASE}/manage/${slug}`, { sessionToken: staff });
    expect(desk.body.staffPlayers[0]).toMatchObject({ fullName: "Sam Test", email: guest(1).email, checkedIn: false });

    expect((await signUp(slug, guest(1, { playerName: "Other" }))).status).toBe(409);
    expect((await signUp(slug, guest(2, { playerName: "PLAYER 1" }))).status).toBe(409);
    expect((await signUp(slug, guest(3, { confirmAdult: false }))).status).toBe(422);

    const bad = await callApi("DELETE", `${BASE}/tournaments/${slug}`, { body: { token: "0".repeat(48) } });
    expect(bad.status).toBe(404);
    expect((await callApi("DELETE", `${BASE}/tournaments/${slug}`, { body: { token: res.body.token } })).status).toBe(200);
    expect((await snapshot(slug)).players).toHaveLength(0);
  });

  it("lets a signed-in player join with their account, once", async () => {
    const slug = await create();
    const body = { useAccount: true, playerName: "Regular", confirmAdult: true };
    expect((await signUp(slug, body)).status).toBe(422);
    expect((await signUp(slug, body, outsider)).status).toBe(201);
    expect((await signUp(slug, { ...body, playerName: "Again" }, outsider)).status).toBe(409);
  });

  it("never goes over the limit, even when people sign up at the same moment", async () => {
    const slug = await create({ maxPlayers: 3 });
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => signUp(slug, guest(`race${n}`))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
  });
});

describe("Access", () => {
  it("keeps the control desk to the venue's staff", async () => {
    const slug = await create();
    expect((await callApi("GET", `${BASE}/manage/${slug}`)).status).toBe(401);
    expect((await callApi("GET", `${BASE}/manage/${slug}`, { sessionToken: outsider })).status).toBe(403);
    expect((await act(slug, { action: "cancel" }, outsider)).status).toBe(403);
    expect((await callApi("POST", `${BASE}/manage`, { sessionToken: outsider, body: details })).status).toBe(403);
    expect((await callApi("GET", "/api/admin/venues", { sessionToken: staff })).status).toBe(403);
  });

  it("doesn't let staff of one venue touch another's tournament", async () => {
    const slug = await create();
    const other = await prisma.venue.create({ data: { slug: `${VENUE}-2`, name: "Other", published: true } });
    try {
      expect((await callApi("POST", `/api/venues/${other.slug}/manage/${slug}`, { sessionToken: admin, body: { action: "cancel" } })).status).toBe(404);
      expect((await callApi("POST", `/api/venues/${other.slug}/manage/${slug}`, { sessionToken: staff, body: { action: "cancel" } })).status).toBe(403);
    } finally {
      await prisma.venue.delete({ where: { id: other.id } });
    }
  });

  it("lets an admin add and remove staff, and hide the venue", async () => {
    const slug = await create();
    const url = `/api/admin/venues/${venueId}`;
    expect((await callApi("POST", url, { sessionToken: admin, body: { email: outsiderEmail } })).status).toBe(200);
    expect((await callApi("GET", `${BASE}/manage/${slug}`, { sessionToken: outsider })).status).toBe(200);
    expect((await callApi("DELETE", url, { sessionToken: admin, body: { email: outsiderEmail } })).status).toBe(200);
    expect((await callApi("GET", `${BASE}/manage/${slug}`, { sessionToken: outsider })).status).toBe(403);

    await callApi("PATCH", url, { sessionToken: admin, body: { published: false } });
    expect((await callApi("GET", `${BASE}/tournaments/${slug}`)).status).toBe(404);
    expect((await signUp(slug, guest("hidden"))).status).toBe(404);
    expect((await callApi("GET", `${BASE}/tournaments/${slug}`, { sessionToken: staff })).status).toBe(200);
    await callApi("PATCH", url, { sessionToken: admin, body: { published: true } });
  });
});

describe("Running the night", () => {
  it("draws, plays through to a champion and closes sign-ups", async () => {
    const slug = await started(5);
    let s = await snapshot(slug);
    expect(s.tournament.status).toBe("LIVE");
    expect(s.matches).toHaveLength(7);
    expect(s.matches.filter((m) => m.bye)).toHaveLength(3);
    expect((await signUp(slug, guest("late"))).status).toBe(409);

    for (let i = 0; i < 4; i += 1) {
      const next = s.matches.find((m) => m.a && m.b && !m.winner)!;
      expect((await act(slug, { action: "call", matchId: next.id, called: true, station: "Booth 2" })).status).toBe(200);
      const res = await act(slug, { action: "result", matchId: next.id, scoreA: 3, scoreB: 1 });
      expect(res.status).toBe(200);
      s = res.body.snapshot;
      expect(s.matches.find((m) => m.id === next.id)?.winner).toBe(next.a);
    }
    expect(s.tournament.status).toBe("COMPLETED");
    expect(s.matches[6].winner).toBeTruthy();
  });

  it("needs penalties when it's level, and handles walkovers", async () => {
    const slug = await started(4);
    const [one, two] = (await snapshot(slug)).matches;
    const level = { action: "result", matchId: one.id, scoreA: 2, scoreB: 2 };
    expect((await act(slug, level)).status).toBe(422);
    expect((await act(slug, { ...level, pensA: 4, pensB: 4 })).status).toBe(422);
    const res = await act(slug, { ...level, pensA: 3, pensB: 4 });
    expect(res.body.snapshot.matches[0].winner).toBe(one.b);
    const wo = await act(slug, { action: "walkover", matchId: two.id, winnerId: two.a });
    expect(wo.body.snapshot.matches[2]).toMatchObject({ a: one.b, b: two.a });
    expect((await act(slug, { action: "walkover", matchId: two.id, winnerId: one.a, correcting: true })).status).toBe(422);
  });

  it("corrects a result, but not underneath a later one", async () => {
    const slug = await started(4);
    const [one, two, final] = (await snapshot(slug)).matches;
    const win = (matchId: string, extra = {}) => act(slug, { action: "result", matchId, scoreA: 1, scoreB: 0, ...extra });
    await win(one.id);
    // A second member of staff entering the same match doesn't overwrite it.
    expect((await act(slug, { action: "result", matchId: one.id, scoreA: 0, scoreB: 1 })).status).toBe(409);
    const fixed = await act(slug, { action: "result", matchId: one.id, scoreA: 0, scoreB: 1, correcting: true });
    expect(fixed.body.snapshot.matches[2].a).toBe(one.b);

    await win(two.id);
    await win(final.id);
    expect((await snapshot(slug)).tournament.status).toBe("COMPLETED");
    expect((await win(one.id, { correcting: true })).status).toBe(409);
    // Same winner, different score: nothing downstream changes, so it's fine.
    expect((await act(slug, { action: "result", matchId: one.id, scoreA: 0, scoreB: 5, correcting: true })).status).toBe(200);
    expect((await act(slug, { action: "clear-result", matchId: final.id })).body.snapshot.tournament.status).toBe("LIVE");
    expect((await act(slug, { action: "clear-result", matchId: one.id })).body.snapshot.matches[2].a).toBeNull();
  });

  it("can draw only people who've checked in, and redraw until a result is in", async () => {
    const slug = await create();
    for (const n of [1, 2, 3]) await signUp(slug, guest(`in${n}`));
    expect((await act(slug, { action: "start", who: "checked-in" })).status).toBe(409);
    const { players } = await snapshot(slug);
    for (const p of players.slice(0, 2)) await act(slug, { action: "check-in", playerId: p.id, here: true });
    const res = await act(slug, { action: "start", who: "checked-in" });
    expect(res.body.snapshot.matches).toHaveLength(1);
    expect((await act(slug, { action: "remove-player", playerId: players[0].id })).status).toBe(409);
    expect((await act(slug, { action: "undo-draw" })).body.snapshot).toMatchObject({ matches: [], tournament: { status: "OPEN" } });
    await act(slug, { action: "start", who: "everyone" });
    const match = (await snapshot(slug)).matches.find((m) => m.a && m.b)!;
    await act(slug, { action: "result", matchId: match.id, scoreA: 1, scoreB: 0 });
    expect((await act(slug, { action: "undo-draw" })).status).toBe(409);
  });

  it("only one of two people pressing Start draws the bracket", async () => {
    const slug = await create();
    for (const n of [1, 2, 3, 4]) await act(slug, { action: "add-player", playerName: `P${n}` });
    const results = await Promise.all([act(slug, { action: "start", who: "everyone" }), act(slug, { action: "start", who: "everyone" })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await snapshot(slug)).matches).toHaveLength(3);
  });
});

it("deletes guests' contact details 30 days after the event, and keeps the bracket", async () => {
  const slug = await create();
  await signUp(slug, guest("purge"));
  await prisma.venueTournament.update({ where: { venueId_slug: { venueId, slug } }, data: { startsAt: new Date(Date.now() - 31 * 86_400_000) } });
  expect(await purgeTournamentContacts()).toBeGreaterThanOrEqual(1);
  const player = await prisma.tournamentPlayer.findFirstOrThrow({ where: { tournament: { slug, venueId } } });
  expect(player).toMatchObject({ playerName: "Player purge", fullName: null, email: null, leaveToken: null });
});
