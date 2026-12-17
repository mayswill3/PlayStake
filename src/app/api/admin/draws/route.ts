import { UserRole } from "../../../../../generated/prisma/client";
import { withRoleGuard } from "@/lib/middleware/auth";
import { errorResponse } from "@/lib/errors";
import { getDrawAdminDashboard } from "@/lib/draws/admin";

export const dynamic = "force-dynamic";

/** GET /api/admin/draws — current draw, entrants, cost, active matches, history. */
export const GET = withRoleGuard([UserRole.ADMIN], async (_req, _context, auth) => {
  try {
    return Response.json(await getDrawAdminDashboard(auth.userId));
  } catch (error) {
    return errorResponse(error);
  }
});
