import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PAYOUTS_ENABLED,
  prizeArrivalSentence,
  prizeTermsClause,
  prizeWithdrawalNote,
} from "../../../src/lib/payouts";
import { renderEmail } from "../../../src/lib/email/templates";

const NOT_YET = /withdrawals open once payments are approved/i;
const WITHDRAWABLE = /withdraw/i;

const drawnPayload = {
  name: "Sam",
  opponent: "Alex",
  game: "EA SPORTS FC 27",
  prize: "£50.00",
  games: 3,
  playBy: "Sunday 4 January, 20:00",
  picked: false,
};

const resultPayload = {
  name: "Sam",
  opponent: "Alex",
  game: "EA SPORTS FC 27",
  outcome: "won" as const,
  prize: "£50.00",
  received: "£50.00",
  balance: "£50.00",
  betId: "00000000-0000-0000-0000-000000000000",
};

function text(rendered: { html: string; text: string }): string {
  return rendered.text;
}

describe("prize payout wording", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("../../../src/lib/payouts");
    vi.doUnmock("../../../src/lib/draws/enabled");
    vi.resetModules();
  });

  it("defaults to payouts off until the payment provider approves PlayStake", () => {
    expect(PAYOUTS_ENABLED).toBe(false);
  });

  it("never promises a withdrawal while payouts are off", () => {
    for (const line of [prizeArrivalSentence(false), prizeTermsClause(false), prizeWithdrawalNote(false)]) {
      expect(line).toMatch(NOT_YET);
      expect(line).not.toMatch(/you can withdraw|withdrawable/i);
    }
    // The defaults follow the flag.
    expect(prizeArrivalSentence()).toBe(prizeArrivalSentence(false));
    expect(prizeTermsClause()).toBe(prizeTermsClause(false));
    expect(prizeWithdrawalNote()).toBe(prizeWithdrawalNote(false));
  });

  it("says the prize is withdrawable once payouts are on", () => {
    for (const line of [prizeArrivalSentence(true), prizeTermsClause(true), prizeWithdrawalNote(true)]) {
      expect(line).toMatch(WITHDRAWABLE);
      expect(line).not.toMatch(NOT_YET);
    }
  });

  it("switches the drawn email between the two wordings", () => {
    expect(text(renderEmail("draw.match-drawn", drawnPayload))).toMatch(NOT_YET);
    expect(text(renderEmail("draw.match-drawn", { ...drawnPayload, payoutsEnabled: false }))).toMatch(NOT_YET);
    const on = text(renderEmail("draw.match-drawn", { ...drawnPayload, payoutsEnabled: true }));
    expect(on).toMatch(/real money you can withdraw/i);
    expect(on).not.toMatch(NOT_YET);
  });

  it("switches the result email between the two wordings, and says nothing about withdrawing to a loser", () => {
    expect(text(renderEmail("draw.match-result", resultPayload))).toMatch(NOT_YET);
    const on = text(renderEmail("draw.match-result", { ...resultPayload, payoutsEnabled: true }));
    expect(on).toMatch(/you can withdraw it/i);
    expect(on).not.toMatch(NOT_YET);

    const lost = text(renderEmail("draw.match-result", { ...resultPayload, outcome: "lost", received: "£0.00" }));
    expect(lost).not.toMatch(WITHDRAWABLE);
  });

  it("the beta notice follows the flag", async () => {
    vi.resetModules();
    vi.doMock("../../../src/lib/draws/enabled", () => ({ WEEKLY_DRAW_ENABLED: true }));
    const off = await import("../../../src/lib/beta-copy");
    expect(off.BETA_MONEY_SENTENCE).toMatch(NOT_YET);

    vi.resetModules();
    vi.doMock("../../../src/lib/payouts", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../../../src/lib/payouts")>()),
      PAYOUTS_ENABLED: true,
    }));
    const on = await import("../../../src/lib/beta-copy");
    expect(on.BETA_MONEY_SENTENCE).not.toMatch(NOT_YET);
    expect(on.BETA_MONEY_SENTENCE).toMatch(/prizes are real money, paid by PlayStake\.$/);
  });
});
