import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { queueBetaConfirmation } from '@/lib/beta/list';
import { emailBetaSignupAlert } from '@/lib/email/events';
import { errorResponse } from '@/lib/errors';
import { betaSignupRateLimit } from '@/lib/middleware/rate-limit';
import { validateBody } from '@/lib/middleware/validate';
import { betaSignupSchema } from '@/lib/validation/schemas';

export async function POST(request: NextRequest) {
  try {
    const rateLimited = betaSignupRateLimit(request);
    if (rateLimited) return rateLimited;

    const input = validateBody(betaSignupSchema, await request.json());
    const consentedAt = new Date();

    const signup = await prisma.betaSignup.upsert({
      where: { email: input.email },
      create: {
        name: input.name ?? null,
        email: input.email,
        game: input.game ?? null,
        playerType: input.playerType,
        consentedAt,
        source: input.utmSource ?? null,
        medium: input.utmMedium ?? null,
        campaign: input.utmCampaign ?? null,
      },
      // Don't wipe details given earlier when the short form is used later,
      // and keep the source they first came from. Signing up again is fresh
      // consent, so it undoes an earlier unsubscribe.
      update: {
        ...(input.name ? { name: input.name } : {}),
        ...(input.game ? { game: input.game } : {}),
        playerType: input.playerType,
        consentedAt,
        unsubscribedAt: null,
      },
    });

    await queueBetaConfirmation(signup, `beta-signup-${signup.id}`);
    await emailBetaSignupAlert(signup);

    return NextResponse.json(
      { message: 'Beta access request saved' },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
