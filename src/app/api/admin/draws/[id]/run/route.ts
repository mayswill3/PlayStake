import { UserRole } from "../../../../../../../generated/prisma/client";
import { withRoleGuard } from "@/lib/middleware/auth";
import { NotFoundError, errorResponse } from "@/lib/errors";
import { validateBody } from "@/lib/middleware/validate";
import { adminRunDrawSchema } from "@/lib/validation/schemas";
import { runDrawAsAdmin } from "@/lib/draws/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/admin/draws/:id/run — run a draw now (early, or as a backup to
 * the schedule). Body: { confirm: "RUN" }. Safe to repeat: a draw that has
 * run returns 409 and creates nothing.
 */
export const POST = withRoleGuard([UserRole.ADMIN], async (req, context, auth) => {
  try {
    const id = context?.params?.id;
    if (typeof id !== "string" || !UUID.test(id)) throw new NotFoundError("Draw not found");
    validateBody(adminRunDrawSchema, await req.json().catch(() => ({})));
    const result = await runDrawAsAdmin(id, { actorId: auth.userId, request: req });
    return Response.json({ result });
  } catch (error) {
    return errorResponse(error);
  }
});
