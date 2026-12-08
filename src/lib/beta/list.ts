// =============================================================================
// PlayStake — The beta list
// =============================================================================
// People join the list from the public site (playstake.org/#join). The beta
// is open, so the funnel from here is: confirmation email with a link to
// create an account → register → verify ID → connect Kick → first match.
//
// People who joined before registration opened were told "we will email you
// when your access is ready". sendBetaAccessEmails does that, a batch at a
// time, from the admin funnel page.
//
// Nobody with a PlayStake account is ever sent list email: they're past this
// stage, and account holders are where self-exclusion and GAMSTOP data live,
// so skipping them is also what keeps excluded people off the list.
// =============================================================================

import type { Prisma } from "../../../generated/prisma/client";
import { prisma, withTransaction } from "@/lib/db/client";
import { queueEmail } from "@/lib/email/outbox";
import type { EmailPayload } from "@/lib/email/templates";
import { recordAdminAction } from "@/lib/admin/audit";

/** Applicant types who'll play, so are pointed at registration. */
const PLAYING_APPLICANT_TYPES = ["player", "streamer"];

export function isPlayingApplicant(playerType: string): boolean {
  return PLAYING_APPLICANT_TYPES.includes(playerType.toLowerCase());
}

interface SignupForEmail {
  id: string;
  email: string;
  name: string | null;
  playerType: string;
  unsubscribeToken: string;
}

async function hasAccount(email: string): Promise<boolean> {
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  });
  return user !== null;
}

/** What the sign-up confirmation should point to. */
export async function betaConfirmationPayload(
  signup: SignupForEmail,
): Promise<EmailPayload<"beta.signup-received">> {
  const base = { name: signup.name ?? "", unsubscribeToken: signup.unsubscribeToken };
  if (!isPlayingApplicant(signup.playerType)) return base;
  return { ...base, next: (await hasAccount(signup.email)) ? "open-app" : "register" };
}

/**
 * Queue the sign-up confirmation. When it carries the link to register, the
 * sign-up counts as invited, so the beta-access email never repeats it.
 * Never throws: the sign-up itself has already been saved.
 */
export async function queueBetaConfirmation(signup: SignupForEmail, dedupeKey: string): Promise<void> {
  try {
    const payload = await betaConfirmationPayload(signup);
    await queueEmail({ template: "beta.signup-received", dedupeKey, toEmail: signup.email, payload });
    if (payload.next === "register") {
      await prisma.betaSignup.updateMany({
        where: { id: signup.id, invitedAt: null },
        data: { invitedAt: new Date() },
      });
    }
  } catch (error) {
    console.error("[Beta] Could not queue the sign-up confirmation:", error);
  }
}

/** Opt out of beta email. True when this changed anything. */
export async function unsubscribeFromBeta(token: string): Promise<boolean> {
  const result = await prisma.betaSignup.updateMany({
    where: { unsubscribeToken: token, unsubscribedAt: null },
    data: { unsubscribedAt: new Date() },
  });
  return result.count > 0;
}

// ---------------------------------------------------------------------------
// The beta-access email, for people already on the list
// ---------------------------------------------------------------------------

/** Largest batch one click can send. */
export const BETA_ACCESS_BATCH_MAX = 200;

interface AccessCandidate {
  id: string;
  email: string;
  name: string | null;
  unsubscribeToken: string;
}

/**
 * Who may get the beta-access email: real (not demo) players and streamers,
 * still subscribed, never sent an account link, and with no account. Oldest
 * sign-ups first: they've waited longest.
 */
async function accessCandidates(limit: number): Promise<AccessCandidate[]> {
  return prisma.$queryRaw<AccessCandidate[]>`
    SELECT b.id, b.email, b.name, b.unsubscribe_token::text AS "unsubscribeToken"
    FROM beta_signups b
    WHERE b.is_demo = false
      AND b.unsubscribed_at IS NULL
      AND b.invited_at IS NULL
      AND lower(b.player_type) IN ('player', 'streamer')
      AND NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = lower(b.email))
    ORDER BY b.created_at ASC
    LIMIT ${limit}
  `;
}

export async function countBetaAccessCandidates(): Promise<number> {
  const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS count
    FROM beta_signups b
    WHERE b.is_demo = false
      AND b.unsubscribed_at IS NULL
      AND b.invited_at IS NULL
      AND lower(b.player_type) IN ('player', 'streamer')
      AND NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = lower(b.email))
  `;
  return count;
}

/**
 * Email the next `limit` people on the list that the beta is open, and mark
 * them invited. The emails, the marks and the audit record commit together.
 */
export async function sendBetaAccessEmails(input: {
  limit: number;
  actorId: string;
  request?: Request | null;
}): Promise<{ sent: number; remaining: number }> {
  const limit = Math.max(1, Math.min(BETA_ACCESS_BATCH_MAX, Math.floor(input.limit)));
  const candidates = await accessCandidates(limit);

  if (candidates.length > 0) {
    await withTransaction(async (tx) => {
      const now = new Date();
      // skipDuplicates (ON CONFLICT DO NOTHING) rather than queueEmail's
      // catch-the-violation: inside a transaction a unique violation would
      // abort the whole batch, e.g. on a double-click.
      await tx.emailOutbox.createMany({
        data: candidates.map((signup) => {
          const payload: EmailPayload<"beta.access-open"> = {
            name: signup.name ?? "",
            unsubscribeToken: signup.unsubscribeToken,
          };
          return {
            toEmail: signup.email,
            template: "beta.access-open",
            payload: payload as unknown as Prisma.InputJsonValue,
            dedupeKey: `beta-access-${signup.id}`,
          };
        }),
        skipDuplicates: true,
      });
      await tx.betaSignup.updateMany({
        where: { id: { in: candidates.map((signup) => signup.id) }, invitedAt: null },
        data: { invitedAt: now },
      });
      await recordAdminAction(
        {
          actorId: input.actorId,
          action: "beta.access_emails_sent",
          targetType: "beta_signup",
          details: { count: candidates.length, signupIds: candidates.map((signup) => signup.id) },
          request: input.request,
        },
        tx,
      );
    });
  }

  return { sent: candidates.length, remaining: await countBetaAccessCandidates() };
}
