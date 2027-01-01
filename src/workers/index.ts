// =============================================================================
// PlayStake — Worker Entry Point
// =============================================================================
// Initializes all background workers, registers repeatable job schedules,
// and handles graceful shutdown on SIGTERM / SIGINT.
//
// Run with: npx tsx src/workers/index.ts
// =============================================================================

import "dotenv/config";
import * as Sentry from "@sentry/node";
import type { Worker } from "bullmq";
import { sentryBaseOptions } from "../lib/observability/sentry-options";
import { waitForMigrations } from "../lib/db/wait-for-migrations";
import { registerSchedules } from "../lib/jobs/schedules";
import { closeAllQueues } from "../lib/jobs/queue";
import { startHeartbeat } from "../lib/jobs/heartbeat";
import { createSettlementWorker } from "./settlement.worker";
import { createConsentExpiryWorker } from "./consent-expiry.worker";
import { createBetExpiryWorker } from "./bet-expiry.worker";
import { createWebhookDeliveryWorker } from "./webhook-delivery.worker";
import { createEmailDeliveryWorker } from "./email-delivery.worker";
import { createUnverifiedResultWorker } from "./unverified-result.worker";
import { createAnomalyDetectionWorker } from "./anomaly-detection.worker";
import { createDisputeEscalationWorker } from "./dispute-escalation.worker";
import { createLedgerAuditWorker } from "./ledger-audit.worker";
import { createLobbyExpiryWorker } from "./lobby-expiry.worker";
import { createDepositLimitActivationWorker } from "./deposit-limit-activation.worker";
import { createKickLiveSyncWorker } from "./kick-live-sync.worker";
import { createSessionCleanupWorker } from "./session-cleanup.worker";
import { createRecordingRetentionWorker } from "./recording-retention.worker";
import { createVoiceRoomsWorker } from "./voice-rooms.worker";
import { createOnboardingRemindersWorker } from "./onboarding-reminders.worker";
import { createWeeklyDrawWorker } from "./weekly-draw.worker";

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------

function log(level: string, msg: string, data?: Record<string, unknown>): void {
  console.log(JSON.stringify({ level, msg, process: "workers", ...data }));
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

const workers: Worker[] = [];
let isShuttingDown = false;
let stopHeartbeat: (() => Promise<void>) | undefined;

async function start(): Promise<void> {
  // Next's instrumentation hook only covers the web process. This one moves
  // money on a timer with nobody watching, so it needs its own reporter.
  Sentry.init(sentryBaseOptions());

  log("info", "starting_workers");

  // 0. The web service applies migrations, and may still be doing so.
  const database = await waitForMigrations({
    onWaiting: (pending, error) => log("info", "waiting_for_migrations", { pending, error }),
  });
  if (isShuttingDown) return;
  if (database.ready) {
    log("info", "database_up_to_date", { waitedMs: database.waitedMs });
  } else {
    log("error", "starting_without_migrations", { ...database });
    Sentry.captureMessage(`Workers started with migrations missing: ${database.pending.join(", ")}`, "error");
  }

  // 1. Create all worker instances
  workers.push(createSettlementWorker());
  workers.push(createConsentExpiryWorker());
  workers.push(createBetExpiryWorker());
  workers.push(createWebhookDeliveryWorker());
  workers.push(createEmailDeliveryWorker());
  workers.push(createUnverifiedResultWorker());
  workers.push(createAnomalyDetectionWorker());
  workers.push(createDisputeEscalationWorker());
  workers.push(createLedgerAuditWorker());
  workers.push(createLobbyExpiryWorker());
  workers.push(createDepositLimitActivationWorker());
  workers.push(createKickLiveSyncWorker());
  workers.push(createSessionCleanupWorker());
  workers.push(createRecordingRetentionWorker());
  workers.push(createVoiceRoomsWorker());
  workers.push(createOnboardingRemindersWorker());
  workers.push(createWeeklyDrawWorker());

  log("info", "workers_created", { count: workers.length });

  // 2. Register repeatable job schedules
  await registerSchedules();

  // 3. Start beating, so /api/health can tell a live process from a dead one.
  stopHeartbeat = startHeartbeat(workers.length);

  log("info", "all_workers_running", {
    workerCount: workers.length,
    pid: process.pid,
  });
}

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  log("info", "shutdown_initiated", { signal });

  // Stop beating before anything else, so health reports down for the whole
  // restart rather than staying green until the TTL lapses. Must run before
  // the queue connections close, since clearing the key needs Redis.
  if (stopHeartbeat) {
    await stopHeartbeat().catch(() => undefined);
    stopHeartbeat = undefined;
  }

  // Close all workers (stop accepting new jobs, finish current ones)
  const closePromises = workers.map(async (worker) => {
    try {
      await worker.close();
    } catch (err) {
      log("error", "worker_close_error", {
        workerName: worker.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Give workers up to 30 seconds to finish current jobs
  const timeout = new Promise<void>((resolve) =>
    setTimeout(() => {
      log("warn", "shutdown_timeout_reached", { timeoutMs: 30_000 });
      resolve();
    }, 30_000)
  );

  await Promise.race([Promise.all(closePromises), timeout]);

  // Close all queue connections
  try {
    await closeAllQueues();
  } catch (err) {
    log("error", "queue_close_error", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  log("info", "shutdown_complete");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Handle uncaught exceptions
process.on("uncaughtException", (error) => {
  Sentry.captureException(error);
  log("error", "uncaught_exception", {
    error: error.message,
    stack: error.stack,
  });
  shutdown("uncaughtException").catch(() => process.exit(1));
});

process.on("unhandledRejection", (reason) => {
  Sentry.captureException(reason);
  log("error", "unhandled_rejection", {
    error: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  });
});

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

start().catch((error) => {
  log("error", "startup_failed", {
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  });
  process.exit(1);
});
