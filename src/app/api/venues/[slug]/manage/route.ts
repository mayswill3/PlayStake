import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { requireVenueStaff } from "@/lib/tournaments/access";
import { tournamentDetailsSchema } from "@/lib/tournaments/schemas";
import { createTournament } from "@/lib/tournaments/service";

/** POST: create a tournament. Venue staff only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { venue } = await requireVenueStaff(request, (await params).slug);
    const details = validateBody(tournamentDetailsSchema, await request.json().catch(() => ({})));
    const tournament = await createTournament(venue, details);
    return NextResponse.json({ slug: tournament.slug }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
