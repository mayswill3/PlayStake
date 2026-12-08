import { z } from 'zod';
import { withRoleGuard } from '@/lib/middleware/auth';
import { getBetaFunnel, getReadyForFirstMatch } from '@/lib/beta/funnel';
import { countBetaAccessCandidates } from '@/lib/beta/list';
import { BETA_BIO_LINKS } from '@/lib/beta/links';
import { UserRole } from '../../../../../generated/prisma/client';

const PERIOD_DAYS = { '7d': 7, '30d': 30 } as const;
const querySchema = z.object({ period: z.enum(['7d', '30d', 'all']).default('all') });

/**
 * GET /api/admin/funnel?period=7d|30d|all — the beta funnel by source, the
 * players ready for a first match, and how many on the list haven't been
 * sent an account link yet.
 */
export const GET = withRoleGuard([UserRole.ADMIN], async (request) => {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return Response.json({ error: 'Invalid period' }, { status: 400 });
  }
  const { period } = parsed.data;
  const since = period === 'all' ? null : new Date(Date.now() - PERIOD_DAYS[period] * 24 * 60 * 60 * 1000);

  const [funnel, ready, accessCandidates] = await Promise.all([
    getBetaFunnel(since),
    getReadyForFirstMatch(),
    countBetaAccessCandidates(),
  ]);

  return Response.json({
    period,
    funnel,
    readyForFirstMatch: ready,
    accessCandidates,
    bioLinks: BETA_BIO_LINKS,
  });
});
