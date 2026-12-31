// =============================================================================
// PlayStake — What each audience sees of a tournament
// =============================================================================
// getSnapshot is public: player names only. Real names, email addresses and
// check-in come from getStaffPlayers, for the venue's staff.
// =============================================================================

import { TournamentStatus, type Venue } from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { NotFoundError } from "@/lib/errors";

export interface MatchView {
  id: string;
  round: number;
  position: number;
  a: string | null;
  b: string | null;
  scoreA: number | null;
  scoreB: number | null;
  pensA: number | null;
  pensB: number | null;
  winner: string | null;
  bye: boolean;
  walkover: boolean;
  station: string | null;
  calledAt: string | null;
  completedAt: string | null;
}

export interface TournamentSnapshot {
  venue: { slug: string; name: string; address: string | null };
  tournament: {
    slug: string;
    title: string;
    game: string;
    prize: string | null;
    details: string | null;
    startsAt: string;
    maxPlayers: number;
    status: TournamentStatus;
  };
  players: { id: string; name: string }[];
  matches: MatchView[];
  /** Changes whenever the draw does, so screens know to replay the reveal. */
  startedAt: string | null;
}

export async function getSnapshot(venue: Venue, slug: string): Promise<TournamentSnapshot> {
  const t = await prisma.venueTournament.findUnique({
    where: { venueId_slug: { venueId: venue.id, slug } },
    include: {
      players: { select: { id: true, playerName: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      matches: { orderBy: [{ round: "asc" }, { position: "asc" }] },
    },
  });
  if (!t) throw new NotFoundError("Tournament not found");
  return {
    venue: { slug: venue.slug, name: venue.name, address: venue.address },
    tournament: {
      slug: t.slug,
      title: t.title,
      game: t.game,
      prize: t.prize,
      details: t.details,
      startsAt: t.startsAt.toISOString(),
      maxPlayers: t.maxPlayers,
      status: t.status,
    },
    players: t.players.map((p) => ({ id: p.id, name: p.playerName })),
    matches: t.matches.map((m) => ({
      id: m.id,
      round: m.round,
      position: m.position,
      a: m.playerAId,
      b: m.playerBId,
      scoreA: m.scoreA,
      scoreB: m.scoreB,
      pensA: m.pensA,
      pensB: m.pensB,
      winner: m.winnerId,
      bye: m.bye,
      walkover: m.walkover,
      station: m.station,
      calledAt: m.calledAt?.toISOString() ?? null,
      completedAt: m.completedAt?.toISOString() ?? null,
    })),
    startedAt: t.startedAt?.toISOString() ?? null,
  };
}

export interface StaffPlayer {
  id: string;
  fullName: string | null;
  email: string | null;
  hasAccount: boolean;
  checkedIn: boolean;
}

export async function getStaffPlayers(venue: Venue, slug: string): Promise<StaffPlayer[]> {
  const players = await prisma.tournamentPlayer.findMany({
    where: { tournament: { venueId: venue.id, slug } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return players.map((p) => ({
    id: p.id,
    fullName: p.fullName,
    email: p.email,
    hasAccount: p.userId !== null,
    checkedIn: p.checkedInAt !== null,
  }));
}

export async function listTournaments(venueId: string) {
  const rows = await prisma.venueTournament.findMany({
    where: { venueId },
    orderBy: { startsAt: "desc" },
    take: 60,
    include: {
      _count: { select: { players: true } },
      matches: { where: { winnerId: { not: null } }, orderBy: { round: "desc" }, take: 1, select: { winner: { select: { playerName: true } } } },
    },
  });
  return rows.map((t) => ({
    slug: t.slug,
    title: t.title,
    game: t.game,
    prize: t.prize,
    startsAt: t.startsAt.toISOString(),
    maxPlayers: t.maxPlayers,
    status: t.status,
    players: t._count.players,
    champion: t.status === TournamentStatus.COMPLETED ? (t.matches[0]?.winner?.playerName ?? null) : null,
  }));
}

export type TournamentListItem = Awaited<ReturnType<typeof listTournaments>>[number];
