// Europe/London calendar helpers for the weekly draw, across both clock changes.
// 2026: clocks go forward Sun 29 March 01:00 GMT, back Sun 25 October 02:00 BST.

import { describe, it, expect } from "vitest";
import {
  addLondonDays,
  drawClosesAtFor,
  drawWeekStartFor,
  londonParts,
  londonWallTimeToUtc,
  nextDrawWeekStart,
} from "../../../src/lib/draws/london-time";

const iso = (d: Date) => d.toISOString();

describe("londonWallTimeToUtc", () => {
  it("is UTC in winter and an hour behind in summer", () => {
    expect(iso(londonWallTimeToUtc(2026, 1, 12, 20, 0))).toBe("2026-01-12T20:00:00.000Z");
    expect(iso(londonWallTimeToUtc(2026, 7, 12, 20, 0))).toBe("2026-07-12T19:00:00.000Z");
  });

  it("moves a time in the skipped spring hour an hour later", () => {
    // 01:30 on 29 March doesn't exist in London; it reads as 02:30 BST.
    const utc = londonWallTimeToUtc(2026, 3, 29, 1, 30);
    expect(iso(utc)).toBe("2026-03-29T01:30:00.000Z");
    expect(londonParts(utc)).toMatchObject({ hour: 2, minute: 30 });
  });

  it("picks one answer for the repeated autumn hour", () => {
    const utc = londonWallTimeToUtc(2026, 10, 25, 1, 30);
    expect(iso(utc)).toBe("2026-10-25T01:30:00.000Z");
    expect(londonParts(utc)).toMatchObject({ hour: 1, minute: 30 });
  });
});

describe("londonParts", () => {
  it("reports the London weekday, Monday = 1 and Sunday = 7", () => {
    expect(londonParts(new Date("2026-12-14T12:00:00Z")).isoWeekday).toBe(1);
    expect(londonParts(new Date("2026-12-20T12:00:00Z")).isoWeekday).toBe(7);
    // 23:30 UTC on a summer Sunday is already Monday in London.
    expect(londonParts(new Date("2026-07-12T23:30:00Z"))).toMatchObject({ isoWeekday: 1, day: 13, hour: 0 });
  });
});

describe("draw week boundaries", () => {
  it("starts Monday 00:00 and closes Sunday 20:00 London time in winter", () => {
    const start = drawWeekStartFor(new Date("2026-12-17T10:00:00Z"));
    expect(iso(start)).toBe("2026-12-14T00:00:00.000Z");
    expect(iso(drawClosesAtFor(start))).toBe("2026-12-20T20:00:00.000Z");
    expect(iso(nextDrawWeekStart(start))).toBe("2026-12-21T00:00:00.000Z");
  });

  it("closes at 20:00 BST in the week the clocks go forward", () => {
    const start = drawWeekStartFor(new Date("2026-03-25T12:00:00Z"));
    expect(iso(start)).toBe("2026-03-23T00:00:00.000Z"); // still GMT
    expect(iso(drawClosesAtFor(start))).toBe("2026-03-29T19:00:00.000Z"); // 20:00 BST
    expect(iso(nextDrawWeekStart(start))).toBe("2026-03-29T23:00:00.000Z"); // Monday 00:00 BST
  });

  it("closes at 20:00 GMT in the week the clocks go back", () => {
    const start = drawWeekStartFor(new Date("2026-10-21T12:00:00Z"));
    expect(iso(start)).toBe("2026-10-18T23:00:00.000Z"); // Monday 00:00 BST
    expect(iso(drawClosesAtFor(start))).toBe("2026-10-25T20:00:00.000Z"); // 20:00 GMT
    expect(iso(nextDrawWeekStart(start))).toBe("2026-10-26T00:00:00.000Z");
  });

  it("puts Sunday evening after the close in the same week, and Monday 00:00 in the next", () => {
    expect(iso(drawWeekStartFor(new Date("2026-12-20T23:59:00Z")))).toBe("2026-12-14T00:00:00.000Z");
    expect(iso(drawWeekStartFor(new Date("2026-12-21T00:00:00Z")))).toBe("2026-12-21T00:00:00.000Z");
    // In summer Monday 00:00 London is 23:00 UTC on the Sunday.
    expect(iso(drawWeekStartFor(new Date("2026-07-12T23:00:00Z")))).toBe("2026-07-12T23:00:00.000Z");
    // One minute earlier is Sunday 23:59 BST: the week that began Monday 6 July.
    expect(iso(drawWeekStartFor(new Date("2026-07-12T22:59:00Z")))).toBe("2026-07-05T23:00:00.000Z");
  });
});

describe("addLondonDays", () => {
  it("keeps the London wall-clock time across a clock change", () => {
    // Saturday 21:00 GMT + 7 days = the next Saturday 21:00 BST.
    const playBy = addLondonDays(new Date("2026-03-28T21:00:00Z"), 7);
    expect(iso(playBy)).toBe("2026-04-04T20:00:00.000Z");
    const back = addLondonDays(new Date("2026-10-21T19:00:00Z"), 7); // 20:00 BST
    expect(iso(back)).toBe("2026-10-28T20:00:00.000Z"); // 20:00 GMT
  });
});
