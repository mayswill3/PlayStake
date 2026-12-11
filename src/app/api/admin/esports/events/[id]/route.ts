import { UserRole } from '../../../../../../../generated/prisma/client';
import { withRoleGuard } from '@/lib/middleware/auth';
import { validateBody } from '@/lib/middleware/validate';
import { errorResponse, NotFoundError } from '@/lib/errors';
import { esportsEventInputSchema } from '@/lib/validation/schemas';
import { adminEventJson, getEsportsEventForAdmin, updateEsportsEvent } from '@/lib/esports/admin';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function eventId(params: Record<string, string> | undefined): string {
  const id = params?.id;
  if (!id || !UUID.test(id)) throw new NotFoundError('Esports event not found');
  return id;
}

/** GET /api/admin/esports/events/:id */
export const GET = withRoleGuard([UserRole.ADMIN], async (_request, context) => {
  try {
    return Response.json({ event: await getEsportsEventForAdmin(eventId(context.params)) });
  } catch (error) {
    return errorResponse(error);
  }
});

/** PATCH /api/admin/esports/events/:id — replace the event's details. Audit-logged. */
export const PATCH = withRoleGuard([UserRole.ADMIN], async (request, context, auth) => {
  try {
    const id = eventId(context.params);
    const input = validateBody(esportsEventInputSchema, await request.json().catch(() => ({})));
    const event = await updateEsportsEvent(id, input, { actorId: auth.userId, request });
    return Response.json({ event: adminEventJson(event) });
  } catch (error) {
    return errorResponse(error);
  }
});
