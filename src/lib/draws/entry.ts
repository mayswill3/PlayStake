// =============================================================================
// PlayStake — Entering the weekly draw
// =============================================================================
// Entry is free. It never requires a stake, a deposit or a purchase.
//
// enterDraw checks the things every entry needs (the draw is open, one entry
// per person per week, the person is eligible), then runs ENTRY_STEPS in
// order. Today there is one step, confirmEntry, which records the entry.
// Later stages slot in before it without touching the checks or the callers:
//
//   1. (FUTURE) skillTest  — a short test. It would set `qualified` and
//                            `skillScore` on the entry from a pass mark; the
//                            draw only ever pairs qualified entries.
//   2. (FUTURE) payment    — only for a separate paid route (entryType PAID).
//                            The free route must stay available alongside it,
//                            and the database refuses PAID entries until a
//                            migration deliberately allows them.
//   3. confirmEntry        — records the entry.
// =============================================================================

import {
  DrawEntryType,
  type DrawEntry,
  type DrawGameChoice,
  type WeeklyDraw,
} from "../../../generated/prisma/client";
import { prisma, withTransaction } from "@/lib/db/client";
import { AppError, ConflictError } from "@/lib/errors";
import { emailDrawEntered } from "@/lib/email/events";
import { assertDrawEligible } from "./eligibility";
import { assertWeeklyDrawEnabled } from "./guard";
import { getCurrentDraw, isDrawOpenForEntries } from "./service";

export class DrawClosedError extends AppError {
  constructor() {
    super("Entries for this week's draw have closed. The next draw opens on Monday.", 409, "DRAW_CLOSED");
    this.name = "DrawClosedError";
  }
}

export class AlreadyEnteredError extends AppError {
  constructor() {
    super("You've already entered this week's draw. It's one entry per person per week.", 409, "ALREADY_ENTERED");
    this.name = "AlreadyEnteredError";
  }
}

export interface EntryContext {
  userId: string;
  draw: WeeklyDraw;
  gameChoice: DrawGameChoice;
  now: Date;
  /** Set by confirmEntry. */
  entry?: DrawEntry;
}

export interface EntryStep {
  /** Stable id, e.g. for showing progress in the UI. */
  id: string;
  /** Throws an AppError to refuse the entry. */
  run(context: EntryContext): Promise<void>;
}

/** Records the entry. Must stay the last step. */
const confirmEntry: EntryStep = {
  id: "confirm-entry",
  async run(context) {
    context.entry = await withTransaction(async (tx) => {
      // Share-lock the draw so the draw run (which takes it FOR UPDATE) can't
      // start between this check and the insert.
      await tx.$queryRaw`
        SELECT id FROM weekly_draws WHERE id = ${context.draw.id}::uuid FOR SHARE
      `;
      const locked = await tx.weeklyDraw.findUnique({
        where: { id: context.draw.id },
        select: { status: true, weekStart: true, closesAt: true },
      });
      if (!locked || !isDrawOpenForEntries(locked, context.now)) {
        throw new DrawClosedError();
      }
      try {
        return await tx.drawEntry.create({
          data: {
            drawId: context.draw.id,
            userId: context.userId,
            entryType: DrawEntryType.FREE,
            gameChoice: context.gameChoice,
          },
        });
      } catch (error) {
        // The (draw, user) unique index is the real guard against a second entry.
        if ((error as { code?: string }).code === "P2002") throw new AlreadyEnteredError();
        throw error;
      }
    });
  },
};

export const ENTRY_STEPS: readonly EntryStep[] = [
  // FUTURE: skillTest goes here.
  // FUTURE: payment goes here, for a paid route only.
  confirmEntry,
];

export interface EnterDrawInput {
  userId: string;
  gameChoice: DrawGameChoice;
  now?: Date;
}

export async function enterDraw(input: EnterDrawInput): Promise<DrawEntry> {
  assertWeeklyDrawEnabled();
  const now = input.now ?? new Date();
  const draw = await getCurrentDraw(now);

  if (!isDrawOpenForEntries(draw, now)) throw new DrawClosedError();

  const existing = await prisma.drawEntry.findUnique({
    where: { drawId_userId: { drawId: draw.id, userId: input.userId } },
    select: { id: true },
  });
  if (existing) throw new AlreadyEnteredError();

  await assertDrawEligible(input.userId, now);

  const context: EntryContext = { userId: input.userId, draw, gameChoice: input.gameChoice, now };
  for (const step of ENTRY_STEPS) {
    await step.run(context);
  }
  if (!context.entry) {
    throw new ConflictError("The entry wasn't recorded. Please try again.");
  }

  await emailDrawEntered(context.entry.id);
  return context.entry;
}
