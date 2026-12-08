import { z } from 'zod';
import { withRoleGuard } from '@/lib/middleware/auth';
import { BETA_ACCESS_BATCH_MAX, sendBetaAccessEmails } from '@/lib/beta/list';
import { UserRole } from '../../../../../../generated/prisma/client';

const bodySchema = z.object({
  limit: z.number().int().min(1).max(BETA_ACCESS_BATCH_MAX),
});

/**
 * POST /api/admin/funnel/beta-access { limit } — email the next `limit`
 * people on the beta list (oldest first) that the beta is open, with a link
 * to create an account. Each person gets it once; the batch is audit-logged.
 */
export const POST = withRoleGuard([UserRole.ADMIN], async (request, _context, auth) => {
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json(
      { error: `Choose how many to email, from 1 to ${BETA_ACCESS_BATCH_MAX}.` },
      { status: 400 },
    );
  }

  const result = await sendBetaAccessEmails({
    limit: parsed.data.limit,
    actorId: auth.userId,
    request,
  });
  return Response.json(result);
});
