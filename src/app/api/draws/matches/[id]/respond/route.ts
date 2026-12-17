import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth/helpers";
import { validateSession } from "@/lib/auth/session";
import { AuthenticationError, NotFoundError, errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { drawMatchRespondSchema } from "@/lib/validation/schemas";
import { respondToDrawMatchStart } from "@/lib/draws/play";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/draws/matches/:id/respond — accept or decline a start request.
 * Accepting creates the prize match (PlayStake funds it) and opens it for a
 * staff referee.
 *
 * Body: { response: "ACCEPT" | "DECLINE", acceptMatchRules?: boolean }
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const token = getSessionToken(request);
    if (!token) throw new AuthenticationError();
    const session = await validateSession(token);
    if (!session) throw new AuthenticationError("Invalid or expired session");
    const { id } = await context.params;
    if (!UUID.test(id)) throw new NotFoundError("Draw match not found");

    const body = validateBody(drawMatchRespondSchema, await request.json().catch(() => ({})));
    const result = await respondToDrawMatchStart({
      userId: session.userId,
      drawMatchId: id,
      response: body.response,
      acceptMatchRules: body.acceptMatchRules === true,
    });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
