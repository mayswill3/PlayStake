import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth/helpers";
import { validateSession } from "@/lib/auth/session";
import { AuthenticationError, errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { drawEntrySchema } from "@/lib/validation/schemas";
import { enterDraw } from "@/lib/draws/entry";

/**
 * POST /api/draws/current/enter — free entry to this week's draw.
 *
 * Body: { gameChoice: "EA_SPORTS_FC_27" | "TEKKEN_8" | "EITHER" }
 * Refused after entries close, for a second entry this week, and for anyone
 * the eligibility check or the Kick requirement refuses.
 */
export async function POST(request: NextRequest) {
  try {
    const token = getSessionToken(request);
    if (!token) throw new AuthenticationError();
    const session = await validateSession(token);
    if (!session) throw new AuthenticationError("Invalid or expired session");

    const body = validateBody(drawEntrySchema, await request.json().catch(() => ({})));
    const entry = await enterDraw({ userId: session.userId, gameChoice: body.gameChoice });
    return NextResponse.json(
      { entry: { id: entry.id, gameChoice: entry.gameChoice, createdAt: entry.createdAt.toISOString() } },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
