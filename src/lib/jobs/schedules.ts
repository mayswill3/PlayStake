// =============================================================================
// PlayStake — Repeatable Job Schedules
// =============================================================================
// Registers BullMQ repeatable jobs that fire "scan" payloads at fixed
// intervals. Each scan triggers the corresponding worker to query the DB
// for actionable items.
// =============================================================================

import { getQueue } from "./queue";
import { QUEUE_NAMES, type QueueName } from "./types";
import type {
} from "./types";

// ---------------------------------------------------------------------------
// Schedule definitions
// ---------------------------------------------------------------------------

interface ScheduleEntry {
  queueName: QueueName;
  jobName: string;
  pattern?: string;   // cron pattern (for daily jobs)
  every?: number;     // interval in milliseconds (for frequent jobs)
}

const SCHEDULES: ScheduleEntry[] = [
  {
    queueName: QUEUE_NAMES.SETTLEMENT,
    jobName: "settlement-scan",
    every: 30_000, // every 30 seconds
  },
  {
    queueName: QUEUE_NAMES.CONSENT_EXPIRY,
    jobName: "consent-expiry-scan",
    every: 15_000, // every 15 seconds
  },
  {
    queueName: QUEUE_NAMES.BET_EXPIRY,
    jobName: "bet-expiry-scan",
    every: 60_000, // every 60 seconds
  },
  {
    queueName: QUEUE_NAMES.UNVERIFIED_RESULT,
    jobName: "unverified-result-scan",
    every: 60_000, // every 60 seconds
  },
  {
    queueName: QUEUE_NAMES.WEBHOOK_DELIVERY,
    jobName: "webhook-delivery-scan",
    every: 10_000, // every 10 seconds (webhooks should be fast)
  },
  {
    queueName: QUEUE_NAMES.EMAIL_DELIVERY,
    jobName: "email-delivery-scan",
    every: 15_000, // every 15 seconds
  },
  {
    queueName: QUEUE_NAMES.ANOMALY_DETECTION,
    jobName: "anomaly-detection-scan",
    every: 15 * 60_000, // every 15 minutes
  },
  {
    queueName: QUEUE_NAMES.DISPUTE_ESCALATION,
    jobName: "dispute-escalation-scan",
    every: 5 * 60_000, // every 5 minutes
  },
  {
    queueName: QUEUE_NAMES.LEDGER_AUDIT,
    jobName: "ledger-audit",
    pattern: "0 3 * * *", // daily at 03:00 UTC
  },
  {
    queueName: QUEUE_NAMES.LOBBY_EXPIRY,
    jobName: "lobby-expiry-scan",
    every: 30_000, // every 30 seconds
  },
  {
    queueName: QUEUE_NAMES.DEPOSIT_LIMIT_ACTIVATION,
    jobName: "deposit-limit-activation-scan",
    every: 60_000, // every 60 seconds
  },
  {
    queueName: QUEUE_NAMES.KICK_LIVE_SYNC,
    jobName: "kick-live-sync",
    every: 15_000, // every 15 seconds (webhook backstop for live status)
  },
  {
    queueName: QUEUE_NAMES.SESSION_CLEANUP,
    jobName: "session-cleanup",
    every: 60 * 60_000, // hourly
  },
  {
    queueName: QUEUE_NAMES.RECORDING_RETENTION,
    jobName: "recording-retention",
    every: 60 * 60_000, // hourly
  },
  {
    queueName: QUEUE_NAMES.VOICE_ROOMS,
    jobName: "voice-room-sweep",
    every: 60_000, // close voice rooms of finished matches
  },
  {
    queueName: QUEUE_NAMES.ONBOARDING_REMINDERS,
    jobName: "onboarding-reminders",
    pattern: "0 10 * * *", // daily at 10:00 UTC, not overnight
  },
  {
    queueName: QUEUE_NAMES.WEEKLY_DRAW,
    jobName: "weekly-draw-scan",
    // Every minute rather than a cron at 20:00: closing times are stored as
    // exact instants (Europe/London, BST-aware), so the scan just runs any
    // draw whose time has come, and catches up after any downtime.
    every: 60_000,
  },
];

// ---------------------------------------------------------------------------
// Registration function
// ---------------------------------------------------------------------------

export async function registerSchedules(): Promise<void> {
  for (const schedule of SCHEDULES) {
    const queue = getQueue(schedule.queueName);

    const repeatOpts = schedule.pattern
      ? { pattern: schedule.pattern }
      : { every: schedule.every! };

    await queue.upsertJobScheduler(
      schedule.jobName,
      repeatOpts,
      {
        name: schedule.jobName,
        data: { triggeredAt: new Date().toISOString() },
      }
    );

    console.log(
      JSON.stringify({
        level: "info",
        msg: "registered_schedule",
        queue: schedule.queueName,
        job: schedule.jobName,
        ...(schedule.pattern
          ? { cron: schedule.pattern }
          : { everyMs: schedule.every }),
      })
    );
  }
}
