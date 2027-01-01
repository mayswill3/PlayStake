// =============================================================================
// PlayStake — Wait for the database to catch up with the code
// =============================================================================
// The web service applies migrations as it starts; the worker is a separate
// service that deploys at the same moment and usually boots first. Without this
// wait its jobs can run against tables that don't exist yet, failing and
// emailing admins about a problem that fixes itself seconds later.
// =============================================================================

import { existsSync, readdirSync } from "fs";
import * as path from "path";
import { prisma } from "./client";

export const MIGRATION_POLL_MS = 2_000;
/**
 * Then start regardless. A migration that fails must not also stop
 * settlement, expiry and refunds, which mostly don't need the new tables.
 */
export const MIGRATION_WAIT_LIMIT_MS = 5 * 60_000;

/** The migrations this build of the code ships with. */
export function shippedMigrations(dir = path.resolve(process.cwd(), "prisma/migrations")): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

async function appliedMigrations(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  return rows.map((row) => row.migration_name);
}

export interface MigrationWaitResult {
  ready: boolean;
  waitedMs: number;
  pending: string[];
  /** Set when the database couldn't be read on the last try. */
  error?: string;
}

/**
 * Resolves once every shipped migration has been applied, or with
 * `ready: false` at the limit. Never throws: an unreachable database counts as
 * not ready yet.
 */
export async function waitForMigrations(
  options: {
    shipped?: string[];
    readApplied?: () => Promise<string[]>;
    pollMs?: number;
    limitMs?: number;
    onWaiting?: (pending: string[], error?: string) => void;
  } = {},
): Promise<MigrationWaitResult> {
  const shipped = options.shipped ?? shippedMigrations();
  const readApplied = options.readApplied ?? appliedMigrations;
  const pollMs = options.pollMs ?? MIGRATION_POLL_MS;
  const limitMs = options.limitMs ?? MIGRATION_WAIT_LIMIT_MS;
  const started = Date.now();

  for (let attempt = 0; ; attempt += 1) {
    let pending = shipped;
    let error: string | undefined;
    try {
      const applied = new Set(await readApplied());
      pending = shipped.filter((name) => !applied.has(name));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const waitedMs = Date.now() - started;
    if (pending.length === 0) return { ready: true, waitedMs, pending };
    if (waitedMs >= limitMs) return { ready: false, waitedMs, pending, error };
    if (attempt === 0) options.onWaiting?.(pending, error);
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
