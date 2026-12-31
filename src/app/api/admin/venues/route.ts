import { UserRole } from "../../../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { errorResponse } from "@/lib/errors";
import { withRoleGuard } from "@/lib/middleware/auth";

/** GET /api/admin/venues: every venue and who can run its tournaments. */
export const GET = withRoleGuard([UserRole.ADMIN], async () => {
  try {
    const venues = await prisma.venue.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        slug: true,
        name: true,
        address: true,
        published: true,
        staff: { orderBy: { createdAt: "asc" }, select: { user: { select: { id: true, displayName: true, email: true } } } },
        _count: { select: { tournaments: true } },
      },
    });
    return Response.json({ venues });
  } catch (error) {
    return errorResponse(error);
  }
});
