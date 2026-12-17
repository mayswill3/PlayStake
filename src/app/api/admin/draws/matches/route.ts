import { UserRole } from "../../../../../../generated/prisma/client";
import { withRoleGuard } from "@/lib/middleware/auth";
import { errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { adminPrizeMatchSchema } from "@/lib/validation/schemas";
import { createAdminPrizeMatch } from "@/lib/draws/admin";

/**
 * POST /api/admin/draws/matches — two players an admin picked play for a
 * prize PlayStake funds. Neither stakes anything.
 *
 * Body: { playerAId, playerBId, gameType, prizePence, gamesPerMatch }
 */
export const POST = withRoleGuard([UserRole.ADMIN], async (req, _context, auth) => {
  try {
    const body = validateBody(adminPrizeMatchSchema, await req.json().catch(() => ({})));
    const match = await createAdminPrizeMatch(body, { actorId: auth.userId, request: req });
    return Response.json({ match: { id: match.id, playBy: match.playBy.toISOString() } }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
});
