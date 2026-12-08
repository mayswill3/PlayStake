import { NextRequest, NextResponse } from "next/server";
import { prisma, withTransaction } from "../../../../lib/db/client";
import { hashPassword, validatePasswordStrength } from "../../../../lib/auth/password";
import { getOrCreatePlayerAccount } from "../../../../lib/ledger/accounts";
import { registerSchema } from "../../../../lib/validation/schemas";
import { validateBody } from "../../../../lib/middleware/validate";
import { errorResponse, ValidationError, ConflictError } from "../../../../lib/errors/index";
import { AuthTokenType } from "../../../../../generated/prisma/client";
import { issueAuthToken } from "../../../../lib/auth/tokens";
import { sendVerificationEmail } from "../../../../lib/email/resend";
import { emailRegistrationAlert } from "../../../../lib/email/events";
import { MINIMUM_AGE_YEARS, ageInYears } from "../../../../lib/kyc/constants";
import { registerRateLimit } from "../../../../lib/middleware/rate-limit";
import { generateUsername } from "../../../../lib/users/username";

export async function POST(request: NextRequest) {
  try {
    const rateLimited = registerRateLimit(request);
    if (rateLimited) return rateLimited;

    const body = await request.json();
    const input = validateBody(registerSchema, body);

    // Validate password strength
    const strength = validatePasswordStrength(input.password);
    if (!strength.valid) {
      throw new ValidationError("Password too weak", strength.errors);
    }

    // PlayStake is 21+. Age is verified properly against an identity document
    // before any deposit or gambling; this stops anyone admittedly under 21
    // before an account exists at all.
    const dateOfBirth = new Date(`${input.dateOfBirth}T00:00:00Z`);
    if (ageInYears(dateOfBirth) < MINIMUM_AGE_YEARS) {
      throw new ValidationError(`You must be ${MINIMUM_AGE_YEARS} or over to use PlayStake`);
    }

    // Check email uniqueness
    const existing = await prisma.user.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new ConflictError("Email already registered");
    }

    // Hash password
    const passwordHash = await hashPassword(input.password);

    // Create user and player balance account in a transaction
    const user = await withTransaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          email: input.email,
          passwordHash,
          displayName: input.displayName,
          username: await generateUsername(tx, input.displayName),
          dateOfBirth,
          ageConfirmedAt: new Date(),
          marketingConsent: input.marketingConsent,
          marketingConsentAt: input.marketingConsent ? new Date() : null,
        },
      });

      // Create the PLAYER_BALANCE ledger account
      await getOrCreatePlayerAccount(tx, newUser.id);

      return newUser;
    });

    let verificationEmailSent = false;
    try {
      const token = await issueAuthToken(
        user.id,
        AuthTokenType.EMAIL_VERIFICATION,
      );
      await sendVerificationEmail({
        email: user.email,
        displayName: user.displayName,
        token: token.rawToken,
        tokenId: token.id,
      });
      verificationEmailSent = true;
    } catch (emailError) {
      console.error(
        `[Auth] Verification email could not be sent for user ${user.id}:`,
        emailError,
      );
    }

    await emailRegistrationAlert({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      method: "email",
    });

    return NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          role: user.role,
        },
        verificationEmailSent,
      },
      { status: 201 }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
