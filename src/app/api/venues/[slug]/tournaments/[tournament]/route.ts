import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth/helpers";
import { errorResponse } from "@/lib/errors";
import { tournamentSignupRateLimit } from "@/lib/middleware/rate-limit";
import { validateBody } from "@/lib/middleware/validate";
import { getVisibleVenue } from "@/lib/tournaments/access";
import { tournamentLeaveSchema, tournamentSignupSchema } from "@/lib/tournaments/schemas";
import { leave, signUp } from "@/lib/tournaments/service";
import { getSnapshot } from "@/lib/tournaments/views";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ slug: string; tournament: string }> };

/** GET: the public bracket, polled by phones and the big screen. */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { slug, tournament } = await params;
    const { venue } = await getVisibleVenue(slug, getSessionToken(request));
    return NextResponse.json(await getSnapshot(venue, tournament), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST: sign up, as a guest or with the signed-in PlayStake account. */
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const limited = tournamentSignupRateLimit(request);
    if (limited) return limited;
    const { slug, tournament } = await params;
    const { venue, user } = await getVisibleVenue(slug, getSessionToken(request));
    const body = validateBody(tournamentSignupSchema, await request.json().catch(() => ({})));
    return NextResponse.json(await signUp(venue, tournament, body, user), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE: give up a place, with the token from signing up. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const limited = tournamentSignupRateLimit(request);
    if (limited) return limited;
    const { slug, tournament } = await params;
    const { venue } = await getVisibleVenue(slug, getSessionToken(request));
    const { token } = validateBody(tournamentLeaveSchema, await request.json().catch(() => ({})));
    await leave(venue, tournament, token);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
