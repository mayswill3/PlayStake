// =============================================================================
// PlayStake — Onboarding Reminders Worker
// =============================================================================
// Daily: reminds players who registered but haven't connected Kick, at most
// twice each. See src/lib/onboarding/nudges.ts for who gets what, and when.
// =============================================================================

import { Worker, type Job } from "bullmq";
import { getRedisConnection } from "../lib/jobs/queue";
import { QUEUE_NAMES, type OnboardingRemindersPayload } from "../lib/jobs/types";
import { sendFinishSetupReminders } from "../lib/onboarding/nudges";
import { reportJobFailure } from "../lib/observability/job-failure";

function log(level: string, msg: string, data?: Record<string, unknown>): void {
  console.log(JSON.stringify({ level, msg, worker: "onboarding-reminders", ...data }));
}

async function processOnboardingReminders(job: Job<OnboardingRemindersPayload>): Promise<void> {
  const result = await sendFinishSetupReminders();
  if (result.first > 0 || result.second > 0) {
    log("info", "reminders_queued", { jobId: job.id, first: result.first, second: result.second });
  }
}

export function createOnboardingRemindersWorker(): Worker<OnboardingRemindersPayload> {
  const worker = new Worker<OnboardingRemindersPayload>(
    QUEUE_NAMES.ONBOARDING_REMINDERS,
    processOnboardingReminders,
    {
      connection: getRedisConnection() as unknown as import("bullmq").ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on("failed", (job, err) => {
    reportJobFailure("onboarding-reminders", job, err);
    log("error", "onboarding_reminders_job_failed", { jobId: job?.id, error: err.message });
  });
  worker.on("error", (err) => {
    log("error", "onboarding_reminders_worker_error", { error: err.message });
  });

  log("info", "onboarding_reminders_worker_started");
  return worker;
}
