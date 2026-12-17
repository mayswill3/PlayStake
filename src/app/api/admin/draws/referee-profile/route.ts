import { UserRole } from "../../../../../../generated/prisma/client";
import { withRoleGuard } from "@/lib/middleware/auth";
import { errorResponse } from "@/lib/errors";
import { setUpStaffRefereeProfile } from "@/lib/draws/admin";

/**
 * POST /api/admin/draws/referee-profile — give this admin an approved staff
 * referee profile, so they can claim prize matches in the Referee Hub.
 */
export const POST = withRoleGuard([UserRole.ADMIN], async (req, _context, auth) => {
  try {
    const profile = await setUpStaffRefereeProfile({ actorId: auth.userId, request: req });
    return Response.json({ profile: { id: profile.id, status: profile.status } });
  } catch (error) {
    return errorResponse(error);
  }
});
