import { UserRole } from '../../../../../../generated/prisma/client';
import { withRoleGuard } from '@/lib/middleware/auth';
import { validateBody } from '@/lib/middleware/validate';
import { errorResponse } from '@/lib/errors';
import { esportsEventInputSchema } from '@/lib/validation/schemas';
import { adminEventJson, createEsportsEvent, listEsportsForAdmin } from '@/lib/esports/admin';

/** GET /api/admin/esports/events — every event (published or not) and the games. */
export const GET = withRoleGuard([UserRole.ADMIN], async () => {
  try {
    return Response.json(await listEsportsForAdmin());
  } catch (error) {
    return errorResponse(error);
  }
});

/** POST /api/admin/esports/events — create an event. Audit-logged. */
export const POST = withRoleGuard([UserRole.ADMIN], async (request, _context, auth) => {
  try {
    const input = validateBody(esportsEventInputSchema, await request.json().catch(() => ({})));
    const event = await createEsportsEvent(input, { actorId: auth.userId, request });
    return Response.json({ event: adminEventJson(event) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
});
