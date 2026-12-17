import { describe, it, expect } from "vitest";
import { safeReturnPath } from "../../../src/lib/utils/return-path";

describe("safeReturnPath", () => {
  it("follows a path on this site", () => {
    expect(safeReturnPath("/weekly-draw")).toBe("/weekly-draw");
    expect(safeReturnPath("/bets/123?tab=chat")).toBe("/bets/123?tab=chat");
  });

  it("falls back for anything that could leave the site", () => {
    for (const value of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "weekly-draw", ""]) {
      expect(safeReturnPath(value)).toBe("/dashboard");
    }
    expect(safeReturnPath(null, "/x")).toBe("/x");
  });
});
