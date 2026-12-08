// =============================================================================
// PlayStake — Finish-setup reminders
// =============================================================================
// Every match is played live on Kick, so a player who registers but never
// connects Kick can't play at all. This is where the social plan expects most
// people to drop, so we remind them, at most twice:
//
//   1st — once the account is a day old
//   2nd — three days after the first, if Kick still isn't connected
//
// Only accounts under two weeks old are considered, so switching this on
// never emails people who signed up long ago. The email is optional: it
// respects the user's email preference, and queueEmail never sends it to
// anyone self-excluded, on a break, on GAMSTOP, restricted, or recently
// showing signs of harm.
// =============================================================================

import { AccountStatus, KycStatus, UserRole } from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { queueEmail } from "@/lib/email/outbox";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** First reminder once the account is this old. */
export const FIRST_REMINDER_AFTER_MS = DAY_MS;
/** Second reminder this long after the first. */
export const SECOND_REMINDER_GAP_MS = 3 * DAY_MS;
/** Accounts older than this are left alone. */
export const REMINDER_WINDOW_MS = 14 * DAY_MS;

/** Most accounts looked at per run; the rest are picked up next run. */
const BATCH = 500;

const reminderKey = (reminder: 1 | 2, userId: string) => `onboarding-kick-${reminder}-${userId}`;

export interface ReminderRunResult {
  first: number;
  second: number;
}

export async function sendFinishSetupReminders(now: Date = new Date()): Promise<ReminderRunResult> {
  const result: ReminderRunResult = { first: 0, second: 0 };

  const users = await prisma.user.findMany({
    where: {
      role: UserRole.PLAYER,
      // Don't write to an address nobody has confirmed.
      emailVerified: true,
      deletedAt: null,
      accountStatus: AccountStatus.ACTIVE,
      // A rejected ID check means they can't play (e.g. under 21 or outside
      // Great Britain), so a nudge to set up would be wrong.
      kycStatus: { not: KycStatus.REJECTED },
      kickAccount: { is: null },
      createdAt: {
        gte: new Date(now.getTime() - REMINDER_WINDOW_MS),
        lte: new Date(now.getTime() - FIRST_REMINDER_AFTER_MS),
      },
    },
    select: { id: true, displayName: true, kycStatus: true },
    orderBy: { createdAt: "asc" },
    take: BATCH,
  });
  if (users.length === 0) return result;

  const sent = await prisma.emailOutbox.findMany({
    where: { dedupeKey: { in: users.flatMap((user) => [reminderKey(1, user.id), reminderKey(2, user.id)]) } },
    select: { dedupeKey: true, createdAt: true },
  });
  const sentAt = new Map(sent.map((row) => [row.dedupeKey, row.createdAt]));

  for (const user of users) {
    const firstSentAt = sentAt.get(reminderKey(1, user.id));
    let reminder: 1 | 2 | null = null;
    if (!firstSentAt) reminder = 1;
    else if (
      !sentAt.has(reminderKey(2, user.id)) &&
      now.getTime() - firstSentAt.getTime() >= SECOND_REMINDER_GAP_MS
    ) {
      reminder = 2;
    }
    if (!reminder) continue;

    const queued = await queueEmail({
      template: "onboarding.finish-setup",
      dedupeKey: reminderKey(reminder, user.id),
      userId: user.id,
      payload: {
        name: user.displayName,
        needsId: user.kycStatus === KycStatus.NOT_STARTED,
        reminder,
      },
    });
    if (queued) {
      if (reminder === 1) result.first += 1;
      else result.second += 1;
    }
  }

  return result;
}
