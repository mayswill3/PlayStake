// =============================================================================
// PlayStake — Weekly Draw Worker
// =============================================================================
// Every minute: makes sure this week's and next week's draws exist, runs any
// draw whose entries have closed (Sunday 20:00 London time by default), and
// brings draw matches up to date with their bets and deadlines. Running a
// draw twice is harmless: see src/lib/draws/service.ts.
// =============================================================================

import { Worker, type Job } from "bullmq";
import { getRedisConnection } from "../lib/jobs/queue";
import { QUEUE_NAMES, type WeeklyDrawPayload } from "../lib/jobs/types";
import { runDueDraws } from "../lib/draws/service";
import { reportJobFailure } from "../lib/observability/job-failure";

function log(level: string, msg: string, data?: Record<string, unknown>): void {
  console.log(JSON.stringify({ level, msg, worker: "weekly-draw", ...data }));
}

async function processWeeklyDraw(job: Job<WeeklyDrawPayload>): Promise<void> {
  const result = await runDueDraws();
  for (const run of result.runs) {
    log(run.outcome === "deferred" ? "warn" : "info", "draw_run", { jobId: job.id, ...run });
  }
  if (result.matchesUpdated > 0) {
    log("info", "draw_matches_updated", { jobId: job.id, count: result.matchesUpdated });
  }
}

export function createWeeklyDrawWorker(): Worker<WeeklyDrawPayload> {
  const worker = new Worker<WeeklyDrawPayload>(QUEUE_NAMES.WEEKLY_DRAW, processWeeklyDraw, {
    connection: getRedisConnection() as unknown as import("bullmq").ConnectionOptions,
    // One at a time: the draw run is idempotent anyway, but there's no gain
    // in two scans racing for the same lock.
    concurrency: 1,
  });

  worker.on("failed", (job, err) => {
    reportJobFailure("weekly-draw", job, err);
    log("error", "weekly_draw_job_failed", { jobId: job?.id, error: err.message });
  });
  worker.on("error", (err) => {
    log("error", "weekly_draw_worker_error", { error: err.message });
  });

  log("info", "weekly_draw_worker_started");
  return worker;
}
