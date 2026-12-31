// ---------------------------------------------------------------------------
// In-memory sliding window rate limiter
// ---------------------------------------------------------------------------
//
// Tracks request timestamps per key in memory. Suitable for single-process
// deployments. Swap the store implementation to Redis for multi-server setups.
// ---------------------------------------------------------------------------

/**
 * Rate limit configuration.
 */
export interface RateLimitOptions {
  /** Time window in milliseconds. */
  windowMs: number;
  /** Maximum number of requests allowed within the window. */
  maxRequests: number;
  /** Function to derive the rate limit key from a request. */
  keyFn: (req: Request) => string;
}

interface WindowRecord {
  timestamps: number[];
}

/**
 * Create a rate limiter middleware for Next.js App Router routes.
 *
 * Returns a function that takes a Request and returns either null
 * (request allowed) or a Response (rate limit exceeded, HTTP 429).
 *
 * Usage:
 * ```ts
 * const limiter = rateLimit({
 *   windowMs: 15 * 60 * 1000,
 *   maxRequests: 100,
 *   keyFn: (req) => getClientIp(req) ?? "unknown",
 * });
 *
 * export async function POST(req: Request) {
 *   const limited = limiter(req);
 *   if (limited) return limited;
 *   // proceed...
 * }
 * ```
 */
export function rateLimit(
  options: RateLimitOptions
): (req: Request) => Response | null {
  const store = new Map<string, WindowRecord>();

  // Periodic cleanup to prevent unbounded memory growth
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of store.entries()) {
      record.timestamps = record.timestamps.filter(
        (ts) => now - ts < options.windowMs
      );
      if (record.timestamps.length === 0) {
        store.delete(key);
      }
    }
    if (store.size === 0) {
      // No entries, but keep interval alive
    }
  }, Math.min(options.windowMs, 60_000));

  // Allow process to exit despite the interval
  if (typeof cleanupInterval === "object" && "unref" in cleanupInterval) {
    cleanupInterval.unref();
  }

  return (req: Request): Response | null => {
    const key = options.keyFn(req);
    const now = Date.now();

    let record = store.get(key);
    if (!record) {
      record = { timestamps: [] };
      store.set(key, record);
    }

    // Prune timestamps outside the window
    record.timestamps = record.timestamps.filter(
      (ts) => now - ts < options.windowMs
    );

    if (record.timestamps.length >= options.maxRequests) {
      // Find when the oldest relevant request will expire
      const oldestInWindow = record.timestamps[0];
      const retryAfterMs = options.windowMs - (now - oldestInWindow);
      const retryAfterSec = Math.ceil(retryAfterMs / 1000);

      return Response.json(
        {
          error: "Too many requests",
          code: "RATE_LIMITED",
          retryAfter: retryAfterSec,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSec),
          },
        }
      );
    }

    // Record this request
    record.timestamps.push(now);
    return null;
  };
}

// ---------------------------------------------------------------------------
// Helper to extract client IP from request
// ---------------------------------------------------------------------------

/**
 * Extract the client IP address from a request.
 *
 * Checks common forwarding headers, then falls back to "unknown".
 * In production behind a reverse proxy, X-Forwarded-For should be set.
 */
export function getClientIp(req: Request): string {
  // X-Forwarded-For can contain multiple IPs: client, proxy1, proxy2
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const firstIp = forwarded.split(",")[0].trim();
    if (firstIp) return firstIp;
  }

  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();

  return "unknown";
}

// ---------------------------------------------------------------------------
// Pre-configured rate limiters
// ---------------------------------------------------------------------------

/**
 * Login rate limiter: 10 requests per 15 minutes per IP.
 */
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `login:${getClientIp(req)}`,
});

/** Password recovery: five requests per hour per source IP. */
export const passwordRecoveryRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  keyFn: (req) => `password-recovery:${getClientIp(req)}`,
});

/** Verification email resend: five requests per hour per source IP. */
export const verificationEmailRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  keyFn: (req) => `verification-email:${getClientIp(req)}`,
});

/**
 * API rate limiter: 1000 requests per minute per API key.
 *
 * Falls back to IP-based limiting if no Authorization header is present.
 */
export const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  maxRequests: 1000,
  keyFn: (req) => {
    const authHeader = req.headers.get("authorization");
    if (authHeader) {
      return `api:${authHeader}`;
    }
    return `api:${getClientIp(req)}`;
  },
});

/** Account registration: 10 per hour per IP. */
export const registerRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `register:${getClientIp(req)}`,
});

/** Two-factor setup and confirmation: 10 per 15 minutes per IP. */
export const twoFactorRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `two-factor:${getClientIp(req)}`,
});

/** Withdrawal requests: 5 per hour per IP. */
export const withdrawRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  keyFn: (req) => `withdraw:${getClientIp(req)}`,
});

/** Filing bet disputes: 10 per hour per IP. */
export const disputeRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `dispute:${getClientIp(req)}`,
});

/** Complaint form: 5 submissions per hour per IP. */
export const complaintRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  keyFn: (req) => `complaint:${getClientIp(req)}`,
});

/** Resending the beta confirmation: 5 per hour per IP (and 3 a day per address in the route). */
export const betaResendRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  keyFn: (req) => `beta-resend:${getClientIp(req)}`,
});

/** Public beta form: 10 submissions per hour per IP. */
export const betaSignupRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `beta-signup:${getClientIp(req)}`,
});

/**
 * Deposit rate limiter: 5 requests per hour per user IP.
 */
export const depositRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  keyFn: (req) => `deposit:${getClientIp(req)}`,
});

/**
 * Challenge rate limiter: 10 challenges per minute per viewer IP. Keeps a
 * viewer from spamming a streamer with wager invites.
 */
export const challengeRateLimit = rateLimit({
  windowMs: 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `challenge:${getClientIp(req)}`,
});

/** Protect state-changing referee endpoints from retries and scripted spam. */
export const refereeActionRateLimit = rateLimit({
  windowMs: 60 * 1000,
  maxRequests: 30,
  keyFn: (req) => `referee-action:${getClientIp(req)}`,
});

/**
 * Identity verification uploads: five per hour per IP. Document review is
 * manual, so a flood of packets costs reviewer time rather than compute.
 */
export const kycSubmissionRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 5,
  keyFn: (req) => `kyc-submission:${getClientIp(req)}`,
});

/**
 * Match chat: 20 messages per minute per IP. Backs up the per-user cooldown in
 * the chat service, which catches a single account hopping IPs.
 */
export const chatMessageRateLimit = rateLimit({
  windowMs: 60 * 1000,
  maxRequests: 20,
  keyFn: (req) => `chat-message:${getClientIp(req)}`,
});

/** Profile photo uploads: ten per hour per IP. Each one is decoded and re-encoded. */
export const avatarUploadRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `avatar-upload:${getClientIp(req)}`,
});

/**
 * Player search: 60 lookups a minute per IP. Enough for search-as-you-type,
 * low enough that the player list can't be scraped.
 */
export const userSearchRateLimit = rateLimit({
  windowMs: 60 * 1000,
  maxRequests: 60,
  keyFn: (req) => `user-search:${getClientIp(req)}`,
});

/**
 * Tournament sign-ups: 80 per 10 minutes per IP. High on purpose, because
 * everyone signing up at the venue shares its Wi-Fi address.
 */
export const tournamentSignupRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  maxRequests: 80,
  keyFn: (req) => `tournament-signup:${getClientIp(req)}`,
});
