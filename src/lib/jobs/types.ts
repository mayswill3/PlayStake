// =============================================================================
// PlayStake — Job Payload Type Definitions
// =============================================================================
// Each background job queue has a typed payload. The "scan" jobs are triggered
// by repeatable schedules and carry no per-item data; workers query the DB
// for actionable items when they receive a scan job.
// =============================================================================

/**
 * Settlement scan: the worker queries the DB for settleable bets.
 * No per-item payload is needed — the scan picks up all qualifying rows.
 */
export interface SettlementScanPayload {
  triggeredAt: string; // ISO timestamp
}

/**
 * Consent-expiry scan.
 */
export interface ConsentExpiryScanPayload {
  triggeredAt: string;
}

/**
 * Bet-expiry scan (OPEN bets past their expiresAt).
 */
export interface BetExpiryScanPayload {
  triggeredAt: string;
}

/**
 * Email delivery scan: picks up due rows from the email outbox.
 */
export interface EmailDeliveryScanPayload {
  triggeredAt: string;
}

/**
 * Webhook delivery scan: picks up PENDING / RETRYING deliveries.
 */
export interface WebhookDeliveryScanPayload {
  triggeredAt: string;
}

/**
 * Anomaly detection scan: per-developer pattern analysis.
 */
export interface AnomalyDetectionScanPayload {
  triggeredAt: string;
}

/**
 * Unverified result escalation scan.
 */
export interface UnverifiedResultScanPayload {
  triggeredAt: string;
}

/**
 * Dispute escalation scan.
 */
export interface DisputeEscalationScanPayload {
  triggeredAt: string;
}

/**
 * Ledger audit (daily).
 */
export interface LedgerAuditPayload {
  triggeredAt: string;
}

/**
 * Lobby expiry scan: expires stale WAITING entries and times out INVITED entries.
 */
export interface LobbyExpiryScanPayload {
  triggeredAt: string;
}

/**
 * Folds matured deposit-limit increases into the active limit. Purely
 * cosmetic: the gate resolves a matured increase on read regardless, so a
 * stalled worker can never leave a limit looser than the user intended.
 */
export interface DepositLimitActivationPayload {
  triggeredAt: string;
}

/**
 * Kick live sync: polls linked Kick channels and announces live-state flips,
 * so pages update even when Kick's webhook is late or can't reach the app.
 */
export interface KickLiveSyncPayload {
  triggeredAt: string;
}

/** Deletes expired and idle-timed-out login sessions. */
export interface RecordingRetentionPayload {
  triggeredAt?: string;
  /** Set on "seal-voice" jobs: the voice recording to fingerprint and seal. */
  recordingId?: string;
}

export interface VoiceRoomsPayload {
  triggeredAt?: string;
}

export interface SessionCleanupPayload {
  triggeredAt: string;
}

/** Reminds players who registered but haven't connected Kick (daily). */
export interface OnboardingRemindersPayload {
  triggeredAt: string;
}

/** Creates weekly draws, runs any that have closed, updates draw matches. */
export interface WeeklyDrawPayload {
  triggeredAt: string;
}

// ---------------------------------------------------------------------------
// Queue name constants
// ---------------------------------------------------------------------------

export const QUEUE_NAMES = {
  SETTLEMENT: "settlement",
  BET_EXPIRY: "bet-expiry",
  CONSENT_EXPIRY: "consent-expiry",
  WEBHOOK_DELIVERY: "webhook-delivery",
  ANOMALY_DETECTION: "anomaly-detection",
  UNVERIFIED_RESULT: "unverified-result",
  DISPUTE_ESCALATION: "dispute-escalation",
  LEDGER_AUDIT: "ledger-audit",
  LOBBY_EXPIRY: "lobby-expiry",
  DEPOSIT_LIMIT_ACTIVATION: "deposit-limit-activation",
  EMAIL_DELIVERY: "email-delivery",
  KICK_LIVE_SYNC: "kick-live-sync",
  SESSION_CLEANUP: "session-cleanup",
  /** Consumed by the separate recorder service, not the main worker. */
  MATCH_RECORDING: "match-recording",
  RECORDING_RETENTION: "recording-retention",
  VOICE_ROOMS: "voice-rooms",
  ONBOARDING_REMINDERS: "onboarding-reminders",
  WEEKLY_DRAW: "weekly-draw",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
