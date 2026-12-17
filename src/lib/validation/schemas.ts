import { z } from "zod";
import {
  BETA_APPLICANT_TYPES,
  BETA_FAVOURITE_GAMES,
  STREAM_GAME_TYPES,
} from "@/lib/games/catalogue";
import { ESPORTS_GAME_SLUGS } from "@/lib/esports/games";
import { MAX_SLUG_LENGTH, isValidSlug } from "@/lib/esports/slug";

// ---------------------------------------------------------------------------
// Public early-access signup
// ---------------------------------------------------------------------------

/**
 * A utm_* value from the link a visitor arrived by. Anything unexpected is
 * dropped rather than rejected: a mangled tracking link must never stop
 * someone joining the list.
 */
const utmValue = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{1,50}$/)
  .optional()
  .catch(undefined);

export const betaSignupSchema = z.object({
  // Name and game are optional: the homepage form asks only for an email,
  // an optional game and consent.
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name must be at most 100 characters")
    .optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address")
    .max(255, "Email must be at most 255 characters"),
  game: z.enum(BETA_FAVOURITE_GAMES).optional(),
  playerType: z.enum(BETA_APPLICANT_TYPES).default("Player"),
  consent: z
    .boolean()
    .refine((value) => value, "Consent is required to join the beta list"),
  utmSource: utmValue,
  utmMedium: utmValue,
  utmCampaign: utmValue,
});

// ---------------------------------------------------------------------------
// Auth schemas (A1)
// ---------------------------------------------------------------------------

export const registerSchema = z.object({
  email: z
    .string()
    .email("Invalid email address")
    .max(255, "Email must be at most 255 characters")
    .transform((v) => v.toLowerCase().trim()),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
  displayName: z
    .string()
    .min(2, "Display name must be at least 2 characters")
    .max(100, "Display name must be at most 100 characters")
    .trim(),
  /** YYYY-MM-DD. Checked for 21+ here and against the ID document at KYC. */
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter your date of birth")
    .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()), "Enter a valid date"),
  /** The customer must actively confirm they are 21 or over and live in Great Britain. */
  confirmAge: z.literal(true, { message: "You must confirm you are 21 or over and live in England, Scotland or Wales" }),
  /** Promotional email is opt-in: never pre-ticked, never required. */
  marketingConsent: z.boolean().optional().default(false),
});

export const loginSchema = z.object({
  email: z
    .string()
    .email("Invalid email address")
    .transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1, "Password is required"),
  twoFactorCode: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine(
      (value) =>
        /^\d{6}$/.test(value) ||
        /^[A-F0-9]{4}(?:-[A-F0-9]{4}){3}$/.test(value),
      "Enter a 6-digit code or a valid backup code",
    )
    .optional(),
});

export const verifyEmailSchema = z.object({
  token: z.string().min(1, "Token is required").max(500),
});

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .email("Invalid email address")
    .transform((v) => v.toLowerCase().trim()),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required").max(500),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});

export const enable2FASchema = z.object({});

export const confirm2FASchema = z.object({
  code: z
    .string()
    .length(6, "2FA code must be 6 digits")
    .regex(/^\d{6}$/, "2FA code must be 6 digits"),
});

// ---------------------------------------------------------------------------
// User Profile schemas (A2)
// ---------------------------------------------------------------------------

export const updateProfileSchema = z.object({
  /** Optional emails (match results, referee alerts). Essential mail always sends. */
  emailNotifications: z.boolean().optional(),
  /** Promotional email. Opt-in only; never sent while excluded. */
  marketingConsent: z.boolean().optional(),
  /** Email when a followed streamer goes live (also needs marketingConsent). */
  followLiveEmails: z.boolean().optional(),
  /** Checked and normalised by changeUsername. */
  username: z.string().max(30).optional(),
  /** Let other players find and follow this account. */
  discoverable: z.boolean().optional(),
  displayName: z
    .string()
    .min(2, "Display name must be at least 2 characters")
    .max(100, "Display name must be at most 100 characters")
    .trim()
    .optional(),
  avatarUrl: z
    .string()
    .url("Invalid URL")
    .max(500, "Avatar URL must be at most 500 characters")
    .optional()
    .nullable(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});

// ---------------------------------------------------------------------------
// Wallet schemas (A3)
// ---------------------------------------------------------------------------

export const depositSchema = z.object({
  amount: z
    .number()
    .int("Amount must be an integer (cents)")
    .min(500, "Minimum deposit is £5.00 (500 pence)")
    .max(100_000, "Maximum deposit is £1,000.00 (100000 pence)"),
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

export const withdrawSchema = z.object({
  amount: z
    .number()
    .int("Amount must be an integer (cents)")
    .min(1000, "Minimum withdrawal is £10.00 (1000 pence)"),
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

export const transactionListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z
    .enum([
      "DEPOSIT",
      "WITHDRAWAL",
      "BET_ESCROW",
      "BET_ESCROW_RELEASE",
      "BET_ESCROW_REFUND",
      "PLATFORM_FEE",
      "DEVELOPER_SHARE",
      "ADJUSTMENT",
    ])
    .optional(),
  status: z
    .enum(["PENDING", "COMPLETED", "FAILED", "REVERSED"])
    .optional(),
});

export const betListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum([
      "PENDING_CONSENT",
      "OPEN",
      "MATCHED",
      "RESULT_REPORTED",
      "SETTLED",
      "CANCELLED",
      "DISPUTED",
      "VOIDED",
    ])
    .optional(),
  gameId: z.string().uuid("Invalid game ID").optional(),
});

// ---------------------------------------------------------------------------
// Streamer schemas — declared game + viewer challenge
// ---------------------------------------------------------------------------

/**
 * Set (or clear) the streamer's currently-declared game. `gameType` is one of
 * the supported streaming games; `null` clears the declaration. The API speaks
 * gameType; the route resolves it to a real Game row (FK) server-side.
 */
export const setDeclaredGameSchema = z.object({
  gameType: z.enum(STREAM_GAME_TYPES).nullable(),
});

/**
 * A viewer's challenge payload carries ONLY the stake amount (integer cents).
 * The game is taken from the streamer's declared game server-side — never trust
 * a game sent by the client.
 */
export const challengeSchema = z.object({
  amount: z
    .number()
    .int("Amount must be an integer (cents)")
    .min(100, "Minimum stake is £1.00 (100 pence)")
    .max(50_000, "Maximum stake is £500.00 (50000 pence)"),
  /** Set when the player ticks "I accept the Match Rules" with this challenge. */
  acceptMatchRules: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Dispute schema (A4)
// ---------------------------------------------------------------------------

export const disputeSchema = z.object({
  reason: z
    .string()
    .min(10, "Reason must be at least 10 characters")
    .max(2000, "Reason must be at most 2000 characters")
    .trim(),
  /** Moments for the reviewer to look at: a time ("14:32", "62nd minute") and what happened. */
  moments: z
    .array(
      z.object({
        at: z.string().trim().min(1, "Say when it happened").max(20),
        note: z.string().trim().min(3, "Say what happened").max(300),
      }),
    )
    .max(5, "Add at most 5 moments")
    .optional(),
});

// ---------------------------------------------------------------------------
// Referee schemas
// ---------------------------------------------------------------------------

export const refereeApplySchema = z.object({
  bio: z.string().max(500, "Bio must be 500 characters or fewer").optional(),
  gameIds: z
    .array(z.string().uuid("Invalid game ID"))
    .min(1, "Select at least one game you can referee"),
  acceptCode: z.literal(true, "You must accept the Referee Code of Conduct"),
});

export const refereeAvailabilitySchema = z.object({
  isAvailable: z.boolean("isAvailable must be a boolean"),
  /** Set when the referee ticks the Code of Conduct box at the same time. */
  acceptCode: z.boolean().optional(),
});

export const refereeActionSchema = z.object({
  action: z.enum(["READY", "START"], "action must be READY or START"),
});

export const refereeDecisionSchema = z.object({
  decision: z.enum(
    ["PLAYER_A_WIN", "PLAYER_B_WIN", "DRAW"],
    "Decision must select player A, player B, or draw",
  ),
  notes: z
    .string()
    .trim()
    .min(10, "Decision notes must be at least 10 characters")
    .max(2000, "Decision notes must be at most 2000 characters"),
});

// ---------------------------------------------------------------------------
// Developer schemas (A6)
// ---------------------------------------------------------------------------

export const developerRegisterSchema = z.object({
  companyName: z
    .string()
    .min(2, "Company name must be at least 2 characters")
    .max(255, "Company name must be at most 255 characters")
    .trim(),
  websiteUrl: z
    .string()
    .url("Invalid URL")
    .max(500, "Website URL must be at most 500 characters")
    .optional()
    .nullable(),
  contactEmail: z
    .string()
    .email("Invalid email address")
    .max(255, "Contact email must be at most 255 characters")
    .transform((v) => v.toLowerCase().trim()),
});

export const createGameSchema = z.object({
  name: z
    .string()
    .min(2, "Game name must be at least 2 characters")
    .max(255, "Game name must be at most 255 characters")
    .trim(),
  slug: z
    .string()
    .min(2, "Slug must be at least 2 characters")
    .max(255, "Slug must be at most 255 characters")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must be lowercase alphanumeric with hyphens"
    ),
  description: z
    .string()
    .max(5000, "Description must be at most 5000 characters")
    .optional()
    .nullable(),
  logoUrl: z
    .string()
    .url("Invalid URL")
    .max(500, "Logo URL must be at most 500 characters")
    .optional()
    .nullable(),
  webhookUrl: z
    .string()
    .url("Invalid URL")
    .max(500, "Webhook URL must be at most 500 characters")
    .optional()
    .nullable(),
  minBetAmount: z
    .number()
    .int("Min bet amount must be an integer (cents)")
    .min(100, "Minimum bet amount is £1.00 (100 pence)")
    .optional(),
  maxBetAmount: z
    .number()
    .int("Max bet amount must be an integer (cents)")
    .max(10_000_000, "Maximum bet amount is £100,000.00")
    .optional(),
});

export const updateGameSchema = z.object({
  name: z
    .string()
    .min(2)
    .max(255)
    .trim()
    .optional(),
  description: z.string().max(5000).optional().nullable(),
  logoUrl: z.string().url().max(500).optional().nullable(),
  webhookUrl: z.string().url().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
  minBetAmount: z.number().int().min(100).optional(),
  maxBetAmount: z.number().int().max(10_000_000).optional(),
});

export const createApiKeySchema = z.object({
  label: z
    .string()
    .min(1, "Label is required")
    .max(100, "Label must be at most 100 characters")
    .trim(),
  permissions: z
    .array(z.string().max(50))
    .min(1, "At least one permission is required")
    .default(["bet:create", "bet:read", "result:report"]),
});

// ---------------------------------------------------------------------------
// Developer API schemas (B1 - Widget Auth)
// ---------------------------------------------------------------------------

export const widgetAuthSchema = z.object({
  gameId: z.string().uuid("Invalid game ID"),
  playerId: z.string().uuid("Invalid player ID"),
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

// ---------------------------------------------------------------------------
// Developer API schemas (B2 - Bet Lifecycle)
// ---------------------------------------------------------------------------

export const createBetSchema = z.object({
  gameId: z.string().uuid("Invalid game ID").optional(),
  playerAId: z.string().uuid("Invalid player A ID").optional(),
  amount: z
    .number()
    .int("Amount must be an integer (cents)")
    .positive("Amount must be positive"),
  currency: z.string().length(3, "Currency must be a 3-letter code").default("GBP"),
  externalId: z
    .string()
    .max(255, "External ID must be at most 255 characters")
    .optional(),
  gameMetadata: z.record(z.string(), z.unknown()).optional(),
  expiresInSeconds: z
    .number()
    .int()
    .min(1, "Expires must be at least 1 second")
    .max(86400, "Expires must be at most 86400 seconds")
    .default(1800),
  consentTimeoutSeconds: z
    .number()
    .int()
    .min(1, "Consent timeout must be at least 1 second")
    .max(1800, "Consent timeout must be at most 1800 seconds")
    .default(600),
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

export const consentBetSchema = z.object({
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

export const acceptBetSchema = z.object({
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

export const reportResultSchema = z.object({
  outcome: z.enum(["PLAYER_A_WIN", "PLAYER_B_WIN", "DRAW"]),
  resultPayload: z.record(z.string(), z.unknown()).optional(),
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

export const widgetResultSchema = z.object({
  outcome: z.enum(["PLAYER_A_WIN", "PLAYER_B_WIN", "DRAW"]),
});

export const cancelBetSchema = z.object({
  reason: z
    .string()
    .max(500, "Reason must be at most 500 characters")
    .optional(),
  idempotencyKey: z
    .string()
    .min(1, "Idempotency key is required")
    .max(255, "Idempotency key must be at most 255 characters"),
});

// ---------------------------------------------------------------------------
// Developer API schemas (B2 - Bet List for V1 API)
// ---------------------------------------------------------------------------

export const betListV1QuerySchema = z.object({
  gameId: z.string().uuid("gameId is required"),
  status: z
    .enum([
      "PENDING_CONSENT",
      "OPEN",
      "MATCHED",
      "RESULT_REPORTED",
      "SETTLED",
      "CANCELLED",
      "DISPUTED",
      "VOIDED",
    ])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// ---------------------------------------------------------------------------
// Developer API schemas (B3 - Webhook Management)
// ---------------------------------------------------------------------------

export const createWebhookSchema = z.object({
  gameId: z.string().uuid("Invalid game ID"),
  url: z
    .string()
    .url("Invalid webhook URL")
    .max(500, "URL must be at most 500 characters"),
  events: z
    .array(
      z.enum([
        "BET_CREATED",
        "BET_MATCHED",
        "BET_RESULT_REPORTED",
        "BET_SETTLED",
        "BET_CANCELLED",
        "BET_DISPUTED",
      ])
    )
    .min(1, "At least one event type is required"),
});

export const updateWebhookSchema = z.object({
  url: z
    .string()
    .url("Invalid webhook URL")
    .max(500, "URL must be at most 500 characters")
    .optional(),
  events: z
    .array(
      z.enum([
        "BET_CREATED",
        "BET_MATCHED",
        "BET_RESULT_REPORTED",
        "BET_SETTLED",
        "BET_CANCELLED",
        "BET_DISPUTED",
      ])
    )
    .min(1, "At least one event type is required")
    .optional(),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Admin schemas (A7)
// ---------------------------------------------------------------------------

export const adminUserListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: z.enum(["PLAYER", "DEVELOPER", "ADMIN"]).optional(),
  search: z.string().max(255).optional(),
});

export const adminBetaSignupListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  playerType: z.enum(BETA_APPLICANT_TYPES).optional(),
  game: z.enum(BETA_FAVOURITE_GAMES).optional(),
  search: z.string().trim().max(255).optional(),
});

export const adminUpdateUserSchema = z.object({
  role: z.enum(["PLAYER", "DEVELOPER", "ADMIN"]).optional(),
  kycStatus: z
    .enum(["NOT_STARTED", "PENDING", "VERIFIED", "REJECTED"])
    .optional(),
  /** Recorded in the admin audit log. */
  reason: z.string().trim().min(10, "Give a reason of at least 10 characters").max(500),
});

export const adminAccountStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "CLOSED", "CLOSED_UNDERAGE"]),
  reason: z.string().trim().min(10, "Give a reason of at least 10 characters").max(500),
});

export const adminDisputeListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum([
      "OPEN",
      "UNDER_REVIEW",
      "RESOLVED_PLAYER_A",
      "RESOLVED_PLAYER_B",
      "RESOLVED_DRAW",
      "RESOLVED_VOID",
    ])
    .optional(),
});

export const adminResolveDisputeSchema = z.object({
  status: z.enum([
    "RESOLVED_PLAYER_A",
    "RESOLVED_PLAYER_B",
    "RESOLVED_DRAW",
    "RESOLVED_VOID",
  ]),
  resolution: z
    .string()
    .min(5, "Resolution must be at least 5 characters")
    .max(2000, "Resolution must be at most 2000 characters")
    .trim(),
});

export const adminAnomalyListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum([
      "DETECTED",
      "INVESTIGATING",
      "CONFIRMED_FRAUD",
      "FALSE_POSITIVE",
      "RESOLVED",
    ])
    .optional(),
});

// ---------------------------------------------------------------------------
// Type exports
// ---------------------------------------------------------------------------

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type Confirm2FAInput = z.infer<typeof confirm2FASchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type DepositInput = z.infer<typeof depositSchema>;
export type WithdrawInput = z.infer<typeof withdrawSchema>;
export type TransactionListQuery = z.infer<typeof transactionListQuerySchema>;
export type BetListQuery = z.infer<typeof betListQuerySchema>;
export type DisputeInput = z.infer<typeof disputeSchema>;
export type RefereeApplyInput = z.infer<typeof refereeApplySchema>;
export type RefereeAvailabilityInput = z.infer<typeof refereeAvailabilitySchema>;
export type RefereeActionInput = z.infer<typeof refereeActionSchema>;
export type RefereeDecisionInput = z.infer<typeof refereeDecisionSchema>;
export type SetDeclaredGameInput = z.infer<typeof setDeclaredGameSchema>;
export type ChallengeInput = z.infer<typeof challengeSchema>;
export type DeveloperRegisterInput = z.infer<typeof developerRegisterSchema>;
export type CreateGameInput = z.infer<typeof createGameSchema>;
export type UpdateGameInput = z.infer<typeof updateGameSchema>;
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;
export type WidgetAuthInput = z.infer<typeof widgetAuthSchema>;
export type CreateBetInput = z.infer<typeof createBetSchema>;
export type ConsentBetInput = z.infer<typeof consentBetSchema>;
export type AcceptBetInput = z.infer<typeof acceptBetSchema>;
export type ReportResultInput = z.infer<typeof reportResultSchema>;
export type WidgetResultInput = z.infer<typeof widgetResultSchema>;
export type CancelBetInput = z.infer<typeof cancelBetSchema>;
export type BetListV1Query = z.infer<typeof betListV1QuerySchema>;
export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;
export type UpdateWebhookInput = z.infer<typeof updateWebhookSchema>;
export type AdminUserListQuery = z.infer<typeof adminUserListQuerySchema>;
export type AdminBetaSignupListQuery = z.infer<
  typeof adminBetaSignupListQuerySchema
>;
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;
export type AdminDisputeListQuery = z.infer<typeof adminDisputeListQuerySchema>;
export type AdminResolveDisputeInput = z.infer<typeof adminResolveDisputeSchema>;
export type AdminAnomalyListQuery = z.infer<typeof adminAnomalyListQuerySchema>;

// ---------------------------------------------------------------------------
// KYC / identity verification
// ---------------------------------------------------------------------------

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** Text fields of a verification packet. Files are validated separately. */
export const kycSubmissionSchema = z.object({
  legalFirstName: z
    .string()
    .trim()
    .min(1, "Legal first name is required")
    .max(100, "Legal first name must be at most 100 characters"),
  legalLastName: z
    .string()
    .trim()
    .min(1, "Legal last name is required")
    .max(100, "Legal last name must be at most 100 characters"),
  dateOfBirth: z
    .string()
    .regex(isoDate, "Date of birth must be in YYYY-MM-DD format")
    .refine(
      (value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)),
      "Date of birth is not a real date",
    ),
  addressLine1: z
    .string()
    .trim()
    .min(1, "Address is required")
    .max(200, "Address must be at most 200 characters"),
  addressLine2: z.string().trim().max(200).optional().or(z.literal("")),
  city: z
    .string()
    .trim()
    .min(1, "City is required")
    .max(100, "City must be at most 100 characters"),
  region: z.string().trim().max(100).optional().or(z.literal("")),
  postalCode: z
    .string()
    .trim()
    .min(1, "Postal code is required")
    .max(20, "Postal code must be at most 20 characters"),
  country: z
    .string()
    .trim()
    .length(2, "Country must be a two-letter ISO code")
    .transform((value) => value.toUpperCase()),
  documentType: z.enum(["PASSPORT", "DRIVERS_LICENCE", "NATIONAL_ID"]),
});

export const adminKycListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  search: z.string().trim().max(255).optional(),
});

export const adminKycReviewSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reviewNotes: z
    .string()
    .trim()
    .max(1000, "Notes must be at most 1000 characters")
    .optional(),
});

// ---------------------------------------------------------------------------
// Responsible play
// ---------------------------------------------------------------------------

export const setDepositLimitSchema = z.object({
  period: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  // Integer cents, matching the rest of the money API surface.
  amount: z
    .number()
    .int("Amount must be whole cents")
    .positive("A deposit limit must be greater than zero")
    .max(1_000_000_00, "That deposit limit is too high"),
});

export const removeDepositLimitSchema = z.object({
  period: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  // "pending" drops only a staged increase and leaves the active limit alone.
  scope: z.enum(["pending", "limit"]).default("pending"),
});

export const startPlayBreakSchema = z.object({
  type: z.enum(["COOL_OFF", "SELF_EXCLUSION"]),
  optionId: z.string().trim().min(1).max(10),
  /** Must be true: the user has read that a break cannot be lifted early. */
  acknowledged: z.literal(true, {
    message: "You must confirm you understand a break cannot be undone",
  }),
});

export const sessionReminderSchema = z.object({
  minutes: z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(120), z.null()]),
});

// ---------------------------------------------------------------------------
// Esports events (admin, /admin/esports)
// ---------------------------------------------------------------------------

/** Optional free text: trimmed, and "" stored as null. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .nullish()
    .transform((value) => (value ? value : null));

/** Optional text inside a JSON row: "" dropped, so the stored JSON stays tidy. */
const optionalRowText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .nullish()
    .transform((value) => (value ? value : undefined));

/**
 * One line of a final standings table. Plain text only: no photos, profile
 * links or social handles (rules on people under 25 in gambling advertising).
 */
export const esportsStandingSchema = z.object({
  /** "1", "2", "3–4", "5th–8th": as the organiser publishes it. */
  placing: z.string().trim().min(1, "Add a placing").max(20),
  name: z.string().trim().min(1, "Add a name").max(100),
  team: optionalRowText(100),
  country: optionalRowText(60),
});

export const esportsSourceSchema = z.object({
  label: z.string().trim().min(1, "Add a label").max(200),
  url: z
    .string()
    .trim()
    .max(500)
    .pipe(z.url({ protocol: /^https?$/, message: "Enter a full http(s) link" })),
});

const esportsDate = z.iso.date({ message: "Use a date like 2026-03-08" });

export const esportsEventInputSchema = z
  .object({
    gameSlug: z.enum(ESPORTS_GAME_SLUGS as [string, ...string[]], { message: "Choose a game" }),
    name: z.string().trim().min(3, "Name must be at least 3 characters").max(200),
    /** Leave empty to make one from the name. */
    slug: z
      .string()
      .trim()
      .max(MAX_SLUG_LENGTH)
      .nullish()
      .transform((value) => (value ? value : null))
      .refine((value) => value === null || isValidSlug(value), {
        message: "Use lower-case letters, numbers and single hyphens",
      }),
    startDate: esportsDate,
    endDate: z
      .union([esportsDate, z.literal("")])
      .nullish()
      .transform((value) => (value ? value : null)),
    online: z.boolean(),
    location: optionalText(200),
    organiser: optionalText(200),
    prizePool: optionalText(100),
    status: z.enum(["UPCOMING", "COMPLETED"]),
    standings: z.array(esportsStandingSchema).max(256).default([]),
    recap: optionalText(20_000),
    sources: z.array(esportsSourceSchema).max(50).default([]),
    published: z.boolean(),
  })
  .superRefine((event, ctx) => {
    if (event.endDate && event.endDate < event.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "The end date is before the start date" });
    }
    if (!event.online && !event.location) {
      ctx.addIssue({ code: "custom", path: ["location"], message: "Add a location, or tick Online" });
    }
    if (event.published && event.sources.length === 0) {
      ctx.addIssue({ code: "custom", path: ["sources"], message: "Add at least one source before publishing" });
    }
  });

export type EsportsEventInput = z.infer<typeof esportsEventInputSchema>;

// ---------------------------------------------------------------------------
// Weekly prize draw
// ---------------------------------------------------------------------------

export const drawEntrySchema = z.object({
  gameChoice: z.enum(["EA_SPORTS_FC_27", "TEKKEN_8", "EITHER"], {
    message: "Choose EA SPORTS FC 27, Tekken 8 or Either",
  }),
});

export const drawMatchStartSchema = z.object({
  acceptMatchRules: z.boolean().optional(),
});

export const drawMatchRespondSchema = z.object({
  response: z.enum(["ACCEPT", "DECLINE"]),
  acceptMatchRules: z.boolean().optional(),
});

export const adminRunDrawSchema = z.object({
  /** The admin typed RUN to confirm. */
  confirm: z.literal("RUN", { message: "Type RUN to confirm" }),
});

export const adminPrizeMatchSchema = z.object({
  playerAId: z.string().uuid({ message: "Pick the first player" }),
  playerBId: z.string().uuid({ message: "Pick the second player" }),
  gameType: z.enum(STREAM_GAME_TYPES),
  prizePence: z.number().int(),
  gamesPerMatch: z.number().int(),
});

export const adminDrawMatchUpdateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("extend"), days: z.number().int().min(1).max(14) }),
  z.object({ action: z.literal("cancel") }),
]);
