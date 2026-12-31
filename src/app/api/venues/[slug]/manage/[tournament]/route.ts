import { NextRequest, NextResponse } from "next/server";
import type { Venue } from "../../../../../../../generated/prisma/client";
import { errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { requireVenueStaff } from "@/lib/tournaments/access";
import { tournamentActionSchema } from "@/lib/tournaments/schemas";
import { runTournamentAction } from "@/lib/tournaments/service";
import { getSnapshot, getStaffPlayers } from "@/lib/tournaments/views";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ slug: string; tournament: string }> };

async function deskData(venue: Venue, tournament: string) {
  const [snapshot, staffPlayers] = await Promise.all([getSnapshot(venue, tournament), getStaffPlayers(venue, tournament)]);
  return NextResponse.json({ snapshot, staffPlayers }, { headers: { "Cache-Control": "no-store" } });
}

/** GET: the bracket plus players' contact details. Venue staff only. */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { slug, tournament } = await params;
    const { venue } = await requireVenueStaff(request, slug);
    return await deskData(venue, tournament);
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST: one control-desk action (see tournamentActionSchema), returning the new state. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const { slug, tournament } = await params;
    const { venue } = await requireVenueStaff(request, slug);
    const action = validateBody(tournamentActionSchema, await request.json().catch(() => ({})));
    await runTournamentAction(venue, tournament, action);
    return await deskData(venue, tournament);
  } catch (error) {
    return errorResponse(error);
  }
}
