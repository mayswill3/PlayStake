import { describe, expect, it } from "vitest";
import { betaSignupSchema } from "../../../src/lib/validation/schemas.js";

const validSignup = {
  name: "Test Player",
  email: "Player@Example.com ",
  game: "Tekken 8",
  playerType: "Player",
  consent: true,
};

describe("betaSignupSchema", () => {
  it("accepts a valid signup and normalises the email address", () => {
    const result = betaSignupSchema.parse(validSignup);

    expect(result.email).toBe("player@example.com");
  });

  it.each([
    "EA SPORTS FC 27",
    "Tekken 8",
    "Other",
  ])("accepts the popular game option %s", (game) => {
    expect(betaSignupSchema.safeParse({ ...validSignup, game }).success).toBe(true);
  });

  it("requires explicit consent", () => {
    const result = betaSignupSchema.safeParse({
      ...validSignup,
      consent: false,
    });

    expect(result.success).toBe(false);
  });

  it("rejects values outside the available form choices", () => {
    const result = betaSignupSchema.safeParse({
      ...validSignup,
      game: "Unknown game",
      playerType: "Unknown type",
    });

    expect(result.success).toBe(false);
  });

  it("keeps tidy utm values from the link, lower-cased", () => {
    const result = betaSignupSchema.parse({
      ...validSignup,
      utmSource: " Instagram ",
      utmMedium: "social",
      utmCampaign: "bio_nov-26",
    });

    expect(result).toMatchObject({ utmSource: "instagram", utmMedium: "social", utmCampaign: "bio_nov-26" });
  });

  it("drops unexpected utm values but still accepts the sign-up", () => {
    const result = betaSignupSchema.safeParse({
      ...validSignup,
      utmSource: "<b>x</b>",
      utmMedium: "a".repeat(51),
      utmCampaign: 42,
    });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ utmSource: undefined, utmMedium: undefined, utmCampaign: undefined });
  });
});
