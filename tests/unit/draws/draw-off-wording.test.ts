import { describe, expect, it } from "vitest";
import * as copy from "../../../src/lib/beta-copy";
import { WEEKLY_DRAW_ENABLED } from "../../../src/lib/draws/enabled";
import { FAQ_CATEGORIES } from "../../../src/lib/faq";

// If the draw is switched on deliberately, delete this file with that change.
describe("While the weekly draw is switched off", () => {
  it("is off by default", () => {
    expect(WEEKLY_DRAW_ENABLED).toBe(false);
  });

  it("no public wording mentions the draw or real prizes", () => {
    const wording = JSON.stringify([copy, FAQ_CATEGORIES]);
    expect(wording).not.toMatch(/weekly (prize )?draw|prizes are real/i);
    expect(copy.BETA_NOTICE).toBe("PlayStake is in a test beta. No real-money wagering takes place yet.");
  });
});
