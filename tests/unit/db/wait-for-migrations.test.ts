import { describe, expect, it, vi } from "vitest";
import { shippedMigrations, waitForMigrations } from "../../../src/lib/db/wait-for-migrations";

const shipped = ["1_init", "2_draws"];

describe("waitForMigrations", () => {
  it("carries straight on when the database is up to date", async () => {
    const onWaiting = vi.fn();
    const result = await waitForMigrations({ shipped, readApplied: async () => shipped, onWaiting });
    expect(result).toMatchObject({ ready: true, pending: [] });
    expect(onWaiting).not.toHaveBeenCalled();
  });

  it("isn't held up by migrations the database has and this build doesn't", async () => {
    const result = await waitForMigrations({ shipped, readApplied: async () => [...shipped, "3_newer"] });
    expect(result.ready).toBe(true);
  });

  it("waits until the missing migration lands, mentioning it once", async () => {
    const onWaiting = vi.fn();
    const readApplied = vi.fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["1_init"])
      .mockResolvedValueOnce(["1_init"])
      .mockResolvedValue(shipped);
    const result = await waitForMigrations({ shipped, readApplied, pollMs: 1, onWaiting });
    expect(result.ready).toBe(true);
    expect(readApplied).toHaveBeenCalledTimes(3);
    expect(onWaiting).toHaveBeenCalledExactlyOnceWith(["2_draws"], undefined);
  });

  it("keeps trying while the database can't be reached", async () => {
    const readApplied = vi.fn<() => Promise<string[]>>().mockRejectedValueOnce(new Error("refused")).mockResolvedValue(shipped);
    expect((await waitForMigrations({ shipped, readApplied, pollMs: 1 })).ready).toBe(true);
  });

  it("gives up at the limit and says what's missing", async () => {
    const result = await waitForMigrations({ shipped, readApplied: async () => ["1_init"], pollMs: 1, limitMs: 10 });
    expect(result).toMatchObject({ ready: false, pending: ["2_draws"] });
  });

  it("finds this repository's migrations, and none in a missing folder", () => {
    expect(shippedMigrations()).toContain("20261217210747_weekly_prize_draw");
    expect(shippedMigrations()).not.toContain("migration_lock.toml");
    expect(shippedMigrations("/nowhere")).toEqual([]);
  });
});
