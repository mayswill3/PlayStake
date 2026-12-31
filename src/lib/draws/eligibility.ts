// =============================================================================
// PlayStake — Who may enter or play in the weekly draw
// =============================================================================
// The site's own gate, assertEligibleToGamble, decides: active account,
// verified ID showing 21+ and a Great Britain address, not on GAMSTOP, no
// cool-off or self-exclusion. On top of that every draw match is played live
// on Kick, so a connected channel is required (DRAW_CONFIG.entryRequirements).
//
// Checked when someone enters, again for every entrant when the draw runs,
// and again for both players when a drawn match starts.
// =============================================================================

import { prisma } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { assertEligibleToGamble } from "@/lib/compliance/eligibility";
import { DRAW_CONFIG } from "./config";

export class KickRequiredError extends AppError {
  constructor() {
    super(
      "Connect your Kick channel in Settings first: every draw match is played live on Kick.",
      403,
      "KICK_REQUIRED",
    );
    this.name = "KickRequiredError";
  }
}

/** Throw unless this person may enter the draw or play a draw match now. */
export async function assertDrawEligible(userId: string, now: Date = new Date()): Promise<void> {
  await assertEligibleToGamble(userId, now);
  if (DRAW_CONFIG.entryRequirements.kickConnected) {
    const kick = await prisma.kickAccount.findUnique({
      where: { userId },
      select: { channelSlug: true },
    });
    if (!kick?.channelSlug) throw new KickRequiredError();
  }
}

export type DrawEligibility =
  | { eligible: true }
  /** A firm no, with the reason to record against the entry. */
  | { eligible: false; reason: string }
  /** We couldn't tell (a check service was down). Try the whole run later. */
  | { eligible: "unknown"; reason: string };

/** The same check as a value, for the draw run. */
export async function checkDrawEligibility(
  userId: string,
  now: Date = new Date(),
): Promise<DrawEligibility> {
  try {
    await assertDrawEligible(userId, now);
    return { eligible: true };
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) {
      return { eligible: false, reason: `${error.code}: ${error.message}`.slice(0, 300) };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { eligible: "unknown", reason: message.slice(0, 300) };
  }
}
