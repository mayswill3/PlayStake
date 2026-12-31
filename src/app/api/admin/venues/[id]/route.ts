import { UserRole } from "../../../../../../generated/prisma/client";
import { recordAdminAction } from "@/lib/admin/audit";
import { withTransaction } from "@/lib/db/client";
import { NotFoundError, errorResponse } from "@/lib/errors";
import { withRoleGuard } from "@/lib/middleware/auth";
import { validateBody } from "@/lib/middleware/validate";
import { venueStaffSchema, venueUpdateSchema } from "@/lib/tournaments/schemas";

/** PATCH: show or hide the venue's pages. Body: { published } */
export const PATCH = withRoleGuard([UserRole.ADMIN], async (req, { params }, auth) => {
  try {
    const id = params!.id;
    const { published } = validateBody(venueUpdateSchema, await req.json().catch(() => ({})));
    await withTransaction(async (tx) => {
      const { count } = await tx.venue.updateMany({ where: { id }, data: { published } });
      if (!count) throw new NotFoundError("Venue not found");
      await recordAdminAction(
        { actorId: auth.userId, action: "venue.visibility", targetType: "venue", targetId: id, details: { published }, request: req },
        tx,
      );
    });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
});

/** POST adds and DELETE removes a member of the venue's staff. Body: { email } */
function changeStaff(adding: boolean) {
  return withRoleGuard([UserRole.ADMIN], async (req, { params }, auth) => {
    try {
      const venueId = params!.id;
      const { email } = validateBody(venueStaffSchema, await req.json().catch(() => ({})));
      await withTransaction(async (tx) => {
        const venue = await tx.venue.findUnique({ where: { id: venueId } });
        if (!venue) throw new NotFoundError("Venue not found");
        const user = await tx.user.findUnique({ where: { email }, select: { id: true, emailVerified: true } });
        // An unverified address might not belong to whoever registered it.
        if (!user || (adding && !user.emailVerified)) {
          throw new NotFoundError("No PlayStake account with that verified email address. Ask them to register first");
        }
        const key = { venueId, userId: user.id };
        if (adding) await tx.venueStaff.upsert({ where: { venueId_userId: key }, create: key, update: {} });
        else await tx.venueStaff.deleteMany({ where: key });
        await recordAdminAction(
          {
            actorId: auth.userId,
            action: adding ? "venue.staff_added" : "venue.staff_removed",
            targetType: "venue",
            targetId: venueId,
            details: { userId: user.id },
            request: req,
          },
          tx,
        );
      });
      return Response.json({ ok: true });
    } catch (error) {
      return errorResponse(error);
    }
  });
}

export const POST = changeStaff(true);
export const DELETE = changeStaff(false);
