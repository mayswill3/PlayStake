// =============================================================================
// PlayStake — Venue tournaments
// =============================================================================
// Sign-ups, the draw and results for a venue's knockout night. Free to enter;
// no bets, stakes or ledger entries.
//
// Every change locks the tournament row first, so a sign-up can't slip in while
// the bracket is being drawn and two members of staff can't overwrite each
// other's results.
// =============================================================================

import { createHash, randomBytes } from "crypto";
import {
  TournamentStatus,
  type TournamentMatch,
  type User,
  type Venue,
  type VenueTournament,
} from "../../../generated/prisma/client";
import { prisma, withTransaction, type TxClient } from "@/lib/db/client";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { createDrawSeed } from "@/lib/draws/random";
import { formatLondonDateTime, londonParts, londonWallTimeToUtc } from "@/lib/draws/london-time";
import { queueEmail } from "@/lib/email/outbox";
import { buildBracket } from "./bracket";
import { MAX_PLAYERS, MIN_PLAYERS, nextPlace } from "./rounds";
import type { TournamentAction, TournamentDetails, TournamentSignup } from "./schemas";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Guests' names and email addresses are deleted this long after the event. */
export const CONTACT_RETENTION_DAYS = 30;

/** Two names that differ only in case would look the same on the bracket. */
const toNameKey = (name: string) => name.toLowerCase().slice(0, 20);
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function parseLondonDateTime(value: string): Date {
  const [year, month, day, hour, minute] = value.split(/[-T:]/).map(Number);
  const date = londonWallTimeToUtc(year, month, day, hour, minute);
  const back = londonParts(date);
  if (back.day !== day || back.month !== month) throw new ValidationError("Choose a real date");
  return date;
}

async function lockTournament(tx: TxClient, where: { id: string } | { venueId: string; slug: string }) {
  const found =
    "id" in where
      ? await tx.venueTournament.findUnique({ where })
      : await tx.venueTournament.findUnique({ where: { venueId_slug: where } });
  if (!found) throw new NotFoundError("Tournament not found");
  await tx.$queryRaw`SELECT id FROM venue_tournaments WHERE id = ${found.id}::uuid FOR UPDATE`;
  return tx.venueTournament.findUniqueOrThrow({ where: { id: found.id } });
}

function assertStatus(tournament: VenueTournament, status: TournamentStatus, message: string) {
  if (tournament.status !== status) throw new ConflictError(message);
}

// ---------------------------------------------------------------------------
// Creating
// ---------------------------------------------------------------------------

export async function createTournament(venue: Venue, details: TournamentDetails): Promise<VenueTournament> {
  const startsAt = parseLondonDateTime(details.startsAt);
  if (startsAt.getTime() < Date.now() - DAY_MS) throw new ValidationError("Choose a date that hasn't passed");
  const words = details.title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
  // A short random ending keeps the address unique and never equal to "manage".
  const slug = `${words || "tournament"}-${randomBytes(2).toString("hex")}`;
  return prisma.venueTournament.create({
    data: {
      venueId: venue.id,
      slug,
      title: details.title,
      game: details.game,
      prize: details.prize ?? null,
      details: details.details ?? null,
      startsAt,
      maxPlayers: details.maxPlayers,
    },
  });
}

// ---------------------------------------------------------------------------
// Signing up and leaving
// ---------------------------------------------------------------------------

async function addPlayer(
  tx: TxClient,
  tournament: VenueTournament,
  data: { playerName: string; fullName?: string; email?: string; userId?: string; leaveToken?: string; checkedInAt?: Date },
) {
  const playerName = data.playerName.replace(/\s+/g, " ");
  const nameKey = toNameKey(playerName);
  const players = await tx.tournamentPlayer.findMany({
    where: { tournamentId: tournament.id },
    select: { nameKey: true, email: true, userId: true },
  });
  if ((data.email && players.some((p) => p.email === data.email)) || (data.userId && players.some((p) => p.userId === data.userId))) {
    throw new ConflictError("You're already signed up for this tournament");
  }
  if (players.length >= tournament.maxPlayers) throw new ConflictError("This tournament is full");
  if (players.some((p) => p.nameKey === nameKey)) {
    throw new ConflictError("Someone's already using that player name. Try another");
  }
  return tx.tournamentPlayer.create({ data: { ...data, playerName, nameKey, tournamentId: tournament.id } });
}

export async function signUp(venue: Venue, slug: string, input: TournamentSignup, user: User | null) {
  if (input.useAccount && !user) throw new ValidationError("Log in to PlayStake to join with your account");
  const token = randomBytes(24).toString("hex");
  const contact = input.useAccount
    ? { userId: user!.id, email: user!.email, fullName: undefined }
    : { email: input.email, fullName: input.fullName };

  const player = await withTransaction(async (tx) => {
    const tournament = await lockTournament(tx, { venueId: venue.id, slug });
    assertStatus(tournament, TournamentStatus.OPEN, "Sign-ups are closed for this tournament");
    const created = await addPlayer(tx, tournament, {
      ...contact,
      playerName: input.playerName,
      leaveToken: hashToken(token),
    });
    await queueEmail(
      {
        template: "venue.signed-up",
        dedupeKey: `venue-signed-up-${created.id}`,
        toEmail: contact.email,
        userId: input.useAccount ? user!.id : undefined,
        payload: {
          name: input.useAccount ? user!.displayName : input.fullName,
          playerName: created.playerName,
          tournament: tournament.title,
          venue: venue.name,
          address: venue.address ?? "",
          startsAt: formatLondonDateTime(tournament.startsAt),
          // The token stays after the # so it never reaches server logs.
          path: `/venues/${venue.slug}/${tournament.slug}#me=${created.id}.${token}`,
        },
      },
      tx,
    );
    return created;
  });
  return { playerId: player.id, playerName: player.playerName, token };
}

export async function leave(venue: Venue, slug: string, token: string): Promise<void> {
  await withTransaction(async (tx) => {
    const tournament = await lockTournament(tx, { venueId: venue.id, slug });
    const player = await tx.tournamentPlayer.findFirst({
      where: { tournamentId: tournament.id, leaveToken: hashToken(token) },
    });
    if (!player) throw new NotFoundError("You're not on the list for this tournament");
    assertStatus(tournament, TournamentStatus.OPEN, "The bracket's been drawn. Speak to the bar team if you can't play");
    await tx.tournamentPlayer.delete({ where: { id: player.id } });
  });
}

// ---------------------------------------------------------------------------
// Running the night
// ---------------------------------------------------------------------------

async function startTournament(tx: TxClient, tournament: VenueTournament, who: "everyone" | "checked-in") {
  assertStatus(tournament, TournamentStatus.OPEN, "This tournament has already started");
  const players = await tx.tournamentPlayer.findMany({
    where: { tournamentId: tournament.id, ...(who === "checked-in" ? { checkedInAt: { not: null } } : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (players.length < MIN_PLAYERS) throw new ConflictError(`You need at least ${MIN_PLAYERS} players to start`);
  const seed = createDrawSeed();
  await tx.tournamentMatch.createMany({
    data: buildBracket(players.map((p) => p.id), seed).map((m) => ({ ...m, tournamentId: tournament.id })),
  });
  await tx.venueTournament.update({
    where: { id: tournament.id },
    data: { status: TournamentStatus.LIVE, drawSeed: seed, startedAt: new Date() },
  });
}

async function undoDraw(tx: TxClient, tournament: VenueTournament) {
  assertStatus(tournament, TournamentStatus.LIVE, "Only a tournament in progress can be redrawn");
  const played = await tx.tournamentMatch.count({
    where: { tournamentId: tournament.id, bye: false, winnerId: { not: null } },
  });
  if (played > 0) throw new ConflictError("Results are already in, so the draw can't be undone");
  await tx.tournamentMatch.deleteMany({ where: { tournamentId: tournament.id } });
  await tx.venueTournament.update({
    where: { id: tournament.id },
    data: { status: TournamentStatus.OPEN, drawSeed: null, startedAt: null },
  });
}

async function findMatch(tx: TxClient, tournament: VenueTournament, matchId: string) {
  const match = await tx.tournamentMatch.findFirst({ where: { id: matchId, tournamentId: tournament.id } });
  if (!match) throw new NotFoundError("Match not found");
  return match;
}

/** Put a winner (or nobody, when clearing) into the next round. */
async function advance(tx: TxClient, tournament: VenueTournament, match: TournamentMatch, winnerId: string | null) {
  const place = nextPlace(match.round, match.position);
  const next = await tx.tournamentMatch.findUnique({
    where: { tournamentId_round_position: { tournamentId: tournament.id, round: place.round, position: place.position } },
  });
  if (!next) {
    // That was the final.
    await tx.venueTournament.update({
      where: { id: tournament.id },
      data: winnerId
        ? { status: TournamentStatus.COMPLETED, completedAt: tournament.completedAt ?? new Date() }
        : { status: TournamentStatus.LIVE, completedAt: null },
    });
    return;
  }
  const slot = place.slot === "A" ? "playerAId" : "playerBId";
  if (next[slot] === winnerId) return;
  if (next.winnerId) {
    throw new ConflictError("The winner's next match has a result too. Clear that one first");
  }
  await tx.tournamentMatch.update({
    where: { id: next.id },
    data: { [slot]: winnerId, ...(next.calledAt ? { calledAt: null, station: null } : {}) },
  });
}

async function saveResult(
  tx: TxClient,
  tournament: VenueTournament,
  input: Extract<TournamentAction, { action: "result" | "walkover" }>,
) {
  const match = await findMatch(tx, tournament, input.matchId);
  if (tournament.status !== TournamentStatus.LIVE && tournament.status !== TournamentStatus.COMPLETED) {
    throw new ConflictError("This tournament isn't in progress");
  }
  if (match.bye || !match.playerAId || !match.playerBId) throw new ConflictError("This match doesn't have two players yet");
  if (match.winnerId && !input.correcting) {
    throw new ConflictError("Someone else has just entered this result");
  }

  let winnerId: string;
  let scores = { scoreA: null as number | null, scoreB: null as number | null, pensA: null as number | null, pensB: null as number | null };
  if (input.action === "walkover") {
    if (input.winnerId !== match.playerAId && input.winnerId !== match.playerBId) {
      throw new ValidationError("Choose one of the two players");
    }
    winnerId = input.winnerId;
  } else {
    const level = input.scoreA === input.scoreB;
    const pensA = level ? (input.pensA ?? null) : null;
    const pensB = level ? (input.pensB ?? null) : null;
    if (level && (pensA === null || pensB === null || pensA === pensB)) {
      throw new ValidationError("It's level, so enter the penalty shoot-out score");
    }
    const aWon = level ? pensA! > pensB! : input.scoreA > input.scoreB;
    winnerId = aWon ? match.playerAId : match.playerBId;
    scores = { scoreA: input.scoreA, scoreB: input.scoreB, pensA, pensB };
  }

  await advance(tx, tournament, match, winnerId);
  await tx.tournamentMatch.update({
    where: { id: match.id },
    data: { ...scores, winnerId, walkover: input.action === "walkover", completedAt: match.completedAt ?? new Date() },
  });
}

async function clearResult(tx: TxClient, tournament: VenueTournament, matchId: string) {
  const match = await findMatch(tx, tournament, matchId);
  if (match.bye || !match.winnerId) throw new ConflictError("There's no result to clear");
  await advance(tx, tournament, match, null);
  await tx.tournamentMatch.update({
    where: { id: match.id },
    data: { winnerId: null, scoreA: null, scoreB: null, pensA: null, pensB: null, walkover: false, completedAt: null },
  });
}

/** One change from the control desk. */
export async function runTournamentAction(venue: Venue, slug: string, input: TournamentAction): Promise<void> {
  await withTransaction(async (tx) => {
    const tournament = await lockTournament(tx, { venueId: venue.id, slug });
    if (tournament.status === TournamentStatus.CANCELLED) throw new ConflictError("This tournament was cancelled");
    const player = async (id: string) => {
      const found = await tx.tournamentPlayer.findFirst({ where: { id, tournamentId: tournament.id } });
      if (!found) throw new NotFoundError("Player not found");
      return found;
    };

    switch (input.action) {
      case "update": {
        assertStatus(tournament, TournamentStatus.OPEN, "Details can't change once the tournament has started");
        const signedUp = await tx.tournamentPlayer.count({ where: { tournamentId: tournament.id } });
        if (input.details.maxPlayers < signedUp) {
          throw new ValidationError(`${signedUp} players have signed up, so the limit can't be lower than that`);
        }
        await tx.venueTournament.update({
          where: { id: tournament.id },
          data: {
            title: input.details.title,
            game: input.details.game,
            prize: input.details.prize ?? null,
            details: input.details.details ?? null,
            maxPlayers: input.details.maxPlayers,
            startsAt: parseLondonDateTime(input.details.startsAt),
          },
        });
        return;
      }
      case "cancel":
        if (tournament.status === TournamentStatus.COMPLETED) throw new ConflictError("This tournament has finished");
        await tx.venueTournament.update({ where: { id: tournament.id }, data: { status: TournamentStatus.CANCELLED } });
        return;
      case "add-player":
        assertStatus(tournament, TournamentStatus.OPEN, "The bracket's been drawn, so nobody can be added");
        // Added at the bar, so they're here.
        await addPlayer(
          tx,
          { ...tournament, maxPlayers: MAX_PLAYERS },
          { playerName: input.playerName, checkedInAt: new Date() },
        );
        return;
      case "rename-player": {
        const target = await player(input.playerId);
        const playerName = input.playerName.replace(/\s+/g, " ");
        const nameKey = toNameKey(playerName);
        const clash = await tx.tournamentPlayer.count({
          where: { tournamentId: tournament.id, nameKey, id: { not: target.id } },
        });
        if (clash) throw new ConflictError("Someone's already using that player name");
        await tx.tournamentPlayer.update({ where: { id: target.id }, data: { playerName, nameKey } });
        return;
      }
      case "remove-player": {
        assertStatus(tournament, TournamentStatus.OPEN, "The bracket's been drawn. Give their opponent a walkover instead");
        await tx.tournamentPlayer.delete({ where: { id: (await player(input.playerId)).id } });
        return;
      }
      case "check-in":
        assertStatus(tournament, TournamentStatus.OPEN, "The bracket's already been drawn");
        await tx.tournamentPlayer.update({
          where: { id: (await player(input.playerId)).id },
          data: { checkedInAt: input.here ? new Date() : null },
        });
        return;
      case "start":
        return startTournament(tx, tournament, input.who);
      case "undo-draw":
        return undoDraw(tx, tournament);
      case "call": {
        const match = await findMatch(tx, tournament, input.matchId);
        if (match.winnerId || !match.playerAId || !match.playerBId) throw new ConflictError("This match can't be called now");
        await tx.tournamentMatch.update({
          where: { id: match.id },
          data: input.called
            ? { calledAt: match.calledAt ?? new Date(), station: input.station ?? null }
            : { calledAt: null, station: null },
        });
        return;
      }
      case "result":
      case "walkover":
        return saveResult(tx, tournament, input);
      case "clear-result":
        return clearResult(tx, tournament, input.matchId);
    }
  });
}

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

/**
 * Delete names and email addresses from events that finished, or were due,
 * more than CONTACT_RETENTION_DAYS ago. Player names stay on the bracket.
 */
export async function purgeTournamentContacts(now: Date = new Date()): Promise<number> {
  const before = new Date(now.getTime() - CONTACT_RETENTION_DAYS * DAY_MS);
  const due = await prisma.venueTournament.findMany({
    where: {
      contactsPurgedAt: null,
      startsAt: { lt: before },
      OR: [{ completedAt: null }, { completedAt: { lt: before } }],
    },
    select: { id: true },
  });
  for (const { id } of due) {
    await prisma.$transaction([
      prisma.tournamentPlayer.updateMany({ where: { tournamentId: id }, data: { fullName: null, email: null, leaveToken: null } }),
      prisma.venueTournament.update({ where: { id }, data: { contactsPurgedAt: now } }),
    ]);
  }
  return due.length;
}
