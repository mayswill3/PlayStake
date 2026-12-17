import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth/helpers";
import { validateSession } from "@/lib/auth/session";
import { AuthenticationError, NotFoundError, errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { drawMatchStartSchema } from "@/lib/validation/schemas";
import { requestDrawMatchStart } from "@/lib/draws/play";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/draws/matches/:id/start — ask your opponent to start now.
 * Both players must be live on Kick with the match's game.
 *
 * Body: { acceptMatchRules?: boolean }
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const token = getSessionToken(request);
    if (!token) throw new AuthenticationError();
    const session = await validateSession(token);
    if (!session) throw new AuthenticationError("Invalid or expired session");
    const { id } = await context.params;
    if (!UUID.test(id)) throw new NotFoundError("Draw match not found");

    const body = validateBody(drawMatchStartSchema, await request.json().catch(() => ({})));
    const match = await requestDrawMatchStart({
      userId: session.userId,
      drawMatchId: id,
      acceptMatchRules: body.acceptMatchRules === true,
    });
    return NextResponse.json({
      status: match.status,
      startRequestExpiresAt: match.startRequestExpiresAt?.toISOString() ?? null,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
