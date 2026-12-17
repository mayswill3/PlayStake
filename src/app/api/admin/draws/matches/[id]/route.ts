import { UserRole } from "../../../../../../../generated/prisma/client";
import { withRoleGuard } from "@/lib/middleware/auth";
import { NotFoundError, errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { adminDrawMatchUpdateSchema } from "@/lib/validation/schemas";
import { cancelDrawMatch, extendDrawMatch } from "@/lib/draws/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PATCH /api/admin/draws/matches/:id
 * Body: { action: "extend", days } | { action: "cancel" }
 * Only for matches that haven't started; a lapsed match can be extended.
 */
export const PATCH = withRoleGuard([UserRole.ADMIN], async (req, context, auth) => {
  try {
    const id = context?.params?.id;
    if (typeof id !== "string" || !UUID.test(id)) throw new NotFoundError("Draw match not found");
    const body = validateBody(adminDrawMatchUpdateSchema, await req.json().catch(() => ({})));
    const actor = { actorId: auth.userId, request: req };
    const match =
      body.action === "extend" ? await extendDrawMatch(id, body.days, actor) : await cancelDrawMatch(id, actor);
    return Response.json({ match: { id: match.id, status: match.status, playBy: match.playBy.toISOString() } });
  } catch (error) {
    return errorResponse(error);
  }
});
