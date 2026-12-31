// =============================================================================
// PlayStake — Integration Test Helpers
// =============================================================================
// Provides factories, rollback-wrapped transactions, and a callApi helper
// that invokes Next.js route handlers directly without starting an HTTP server.
// =============================================================================

import "dotenv/config";
import { NextRequest } from "next/server";
import { PrismaClient } from "../../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  UserRole,
  LedgerAccountType,
  WidgetSessionStatus,
} from "../../generated/prisma/client.js";
import type { TxClient } from "../../src/lib/db/client.js";
import { getSystemAccount } from "../../src/lib/ledger/accounts.js";
import * as crypto from "crypto";
import { Decimal } from "@prisma/client/runtime/client";

// ---------------------------------------------------------------------------
// Test-specific Prisma client (reuse across tests)
// ---------------------------------------------------------------------------

let _testPrisma: PrismaClient | undefined;

export function getTestPrisma(): PrismaClient {
  if (!_testPrisma) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set for tests");
    }
    const adapter = new PrismaPg({ connectionString });
    _testPrisma = new PrismaClient({ adapter });
  }
  return _testPrisma;
}

export async function disconnectTestPrisma(): Promise<void> {
  if (_testPrisma) {
    await _testPrisma.$disconnect();
    _testPrisma = undefined;
  }
}

/**
 * Remove the compliance records hanging off test users. In production these
 * are deliberately kept when a user row goes (RESTRICT, not CASCADE), so a
 * test that creates them has to clear them before deleting its users.
 */
export async function purgeComplianceRecords(
  prisma: PrismaClient,
  userIds: string[],
): Promise<void> {
  if (userIds.length === 0) return;
  const users = { in: userIds };
  await prisma.customerInteraction.deleteMany({ where: { userId: users } });
  await prisma.playerRiskSignal.deleteMany({ where: { userId: users } });
  await prisma.playBreak.deleteMany({ where: { userId: users } });
  await prisma.kycSubmission.deleteMany({ where: { userId: users } });
  const complaints = await prisma.complaint.findMany({
    where: { userId: users },
    select: { id: true },
  });
  await prisma.complaintEvent.deleteMany({
    where: { complaintId: { in: complaints.map((complaint) => complaint.id) } },
  });
  await prisma.complaint.deleteMany({ where: { userId: users } });
  const cases = await prisma.amlCase.findMany({
    where: { OR: [{ userId: users }, { relatedUserId: users }] },
    select: { id: true },
  });
  await prisma.amlCaseNote.deleteMany({
    where: { caseId: { in: cases.map((amlCase) => amlCase.id) } },
  });
  await prisma.amlCase.deleteMany({ where: { id: { in: cases.map((amlCase) => amlCase.id) } } });

  // The admin audit log is append-only by trigger; suspend it for this table
  // only, long enough to remove rows written by these test users.
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "admin_audit_logs" DISABLE TRIGGER "admin_audit_logs_immutable"',
  );
  try {
    await prisma.adminAuditLog.deleteMany({ where: { actorId: users } });
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "admin_audit_logs" ENABLE TRIGGER "admin_audit_logs_immutable"',
    );
  }
}

/**
 * Run test teardown that deletes ledger entries. The table is append-only by
 * trigger in every environment; tests that create throwaway money movements
 * suspend it for the cleanup only.
 */
export async function withLedgerMutationsAllowed(
  prisma: PrismaClient,
  fn: () => Promise<unknown>,
): Promise<void> {
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "ledger_entries" DISABLE TRIGGER "ledger_entries_immutable"',
  );
  try {
    await fn();
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "ledger_entries" ENABLE TRIGGER "ledger_entries_immutable"',
    );
  }
}

// ---------------------------------------------------------------------------
// Rollback transaction wrapper (reuse pattern from unit tests)
// ---------------------------------------------------------------------------

const ROLLBACK_SENTINEL = "__TEST_ROLLBACK__";

export async function withRollback(
  fn: (tx: TxClient) => Promise<void>
): Promise<void> {
  const prisma = getTestPrisma();
  try {
    await prisma.$transaction(
      async (tx) => {
        await fn(tx);
        throw new Error(ROLLBACK_SENTINEL);
      },
      { maxWait: 30_000, timeout: 120_000 }
    );
  } catch (error: unknown) {
    if (error instanceof Error && error.message === ROLLBACK_SENTINEL) {
      return;
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Password hashing (using bcrypt, same as production)
// ---------------------------------------------------------------------------

import bcrypt from "bcrypt";

async function hashPasswordBcrypt(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

// ---------------------------------------------------------------------------
// Factory: create a user
// ---------------------------------------------------------------------------

export interface TestUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
  passwordHash: string | null;
  emailVerified: boolean;
}

/**
 * Give a test customer the approved identity check a verified account must
 * have. Defaults to an adult in Great Britain; replaces any earlier one.
 */
export async function approveTestIdentity(
  prisma: PrismaClient,
  userId: string,
  overrides: { dateOfBirth?: Date; country?: string; postalCode?: string } = {},
): Promise<void> {
  await prisma.kycSubmission.deleteMany({ where: { userId } });
  await prisma.kycSubmission.create({
    data: {
      userId,
      status: "APPROVED",
      legalFirstName: "Ada",
      legalLastName: "Lovelace",
      dateOfBirth: overrides.dateOfBirth ?? new Date("1990-12-10"),
      addressLine1: "1 Test Street",
      city: "London",
      postalCode: overrides.postalCode ?? "SW1A 1AA",
      country: overrides.country ?? "GB",
      documentType: "PASSPORT",
      reviewedAt: new Date(),
    },
  });
}

export async function createTestUser(
  tx: TxClient,
  overrides: {
    email?: string;
    password?: string;
    displayName?: string;
    role?: "PLAYER" | "DEVELOPER" | "ADMIN";
    emailVerified?: boolean;
  } = {}
): Promise<TestUser & { rawPassword: string }> {
  const uid = crypto.randomUUID().substring(0, 8);
  const rawPassword = overrides.password ?? "TestPass1!";
  const passwordHash = await hashPasswordBcrypt(rawPassword);
  const role =
    overrides.role === "DEVELOPER"
      ? UserRole.DEVELOPER
      : overrides.role === "ADMIN"
        ? UserRole.ADMIN
        : UserRole.PLAYER;

  const user = await tx.user.create({
    data: {
      email: overrides.email ?? `test-${uid}@playstake-test.com`,
      passwordHash,
      displayName: overrides.displayName ?? `TestUser_${uid}`,
      role,
      emailVerified: overrides.emailVerified ?? true,
    },
  });

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    passwordHash: user.passwordHash,
    emailVerified: user.emailVerified,
    rawPassword,
  };
}

// ---------------------------------------------------------------------------
// Factory: create developer profile + escrow limit
// ---------------------------------------------------------------------------

export interface TestDeveloperProfile {
  id: string;
  userId: string;
  companyName: string;
  revSharePercent: number;
}

export async function createTestDeveloperProfile(
  tx: TxClient,
  userId: string,
  overrides: {
    companyName?: string;
    contactEmail?: string;
    revSharePercent?: number;
    isApproved?: boolean;
    maxTotalEscrow?: number;
    maxSingleBet?: number;
  } = {}
): Promise<{
  developerProfile: TestDeveloperProfile;
  escrowLimit: { id: string; maxTotalEscrow: number; maxSingleBet: number };
}> {
  const profile = await tx.developerProfile.create({
    data: {
      userId,
      companyName: overrides.companyName ?? "Test Studio",
      contactEmail:
        overrides.contactEmail ?? `dev-${crypto.randomUUID().substring(0, 8)}@test.com`,
      revSharePercent: overrides.revSharePercent ?? 0.02,
      isApproved: overrides.isApproved ?? true,
    },
  });

  const escrowLimit = await tx.developerEscrowLimit.create({
    data: {
      developerProfileId: profile.id,
      maxTotalEscrow: overrides.maxTotalEscrow ?? 50000,
      maxSingleBet: overrides.maxSingleBet ?? 1000,
      currentEscrow: 0,
      tier: "STARTER",
    },
  });

  return {
    developerProfile: {
      id: profile.id,
      userId: profile.userId,
      companyName: profile.companyName,
      revSharePercent: Number(profile.revSharePercent),
    },
    escrowLimit: {
      id: escrowLimit.id,
      maxTotalEscrow: Number(escrowLimit.maxTotalEscrow),
      maxSingleBet: Number(escrowLimit.maxSingleBet),
    },
  };
}

// ---------------------------------------------------------------------------
// Factory: create a game
// ---------------------------------------------------------------------------

export interface TestGame {
  id: string;
  slug: string;
  developerProfileId: string;
  platformFeePercent: number;
}

export async function createTestGame(
  tx: TxClient,
  developerProfileId: string,
  overrides: {
    name?: string;
    slug?: string;
    minBetAmount?: number;
    maxBetAmount?: number;
    platformFeePercent?: number;
  } = {}
): Promise<TestGame> {
  const uid = crypto.randomUUID().substring(0, 8);
  const game = await tx.game.create({
    data: {
      developerProfileId,
      name: overrides.name ?? `Test Game ${uid}`,
      slug: overrides.slug ?? `test-game-${uid}`,
      description: "Integration test game",
      isActive: true,
      minBetAmount: overrides.minBetAmount ?? 1.0,
      maxBetAmount: overrides.maxBetAmount ?? 500.0,
      platformFeePercent: overrides.platformFeePercent ?? 0.05,
    },
  });

  return {
    id: game.id,
    slug: game.slug,
    developerProfileId: game.developerProfileId,
    platformFeePercent: Number(game.platformFeePercent),
  };
}

// ---------------------------------------------------------------------------
// Factory: create API key (returns the raw key)
// ---------------------------------------------------------------------------

import { generateRandomToken, sha256Hash } from "../../src/lib/utils/crypto.js";

export interface TestApiKey {
  id: string;
  rawKey: string;
  developerProfileId: string;
  permissions: string[];
}

export async function createTestApiKey(
  tx: TxClient,
  developerProfileId: string,
  overrides: {
    label?: string;
    permissions?: string[];
  } = {}
): Promise<TestApiKey> {
  const rawKeyBody = generateRandomToken(32);
  const rawKey = `ps_live_${rawKeyBody}`;
  const keyHash = sha256Hash(rawKey);
  const permissions = overrides.permissions ?? [
    "bet:create",
    "bet:read",
    "result:report",
    "widget:auth",
  ];

  const apiKey = await tx.apiKey.create({
    data: {
      developerProfileId,
      keyPrefix: rawKey.substring(0, 8),
      keyHash,
      label: overrides.label ?? "Test Key",
      permissions,
      isActive: true,
    },
  });

  return {
    id: apiKey.id,
    rawKey,
    developerProfileId,
    permissions,
  };
}

// ---------------------------------------------------------------------------
// Factory: create widget token (returns the raw token)
// ---------------------------------------------------------------------------

export interface TestWidgetToken {
  rawToken: string;
  userId: string;
  gameId: string;
  expiresAt: Date;
}

export async function createTestWidgetToken(
  tx: TxClient,
  userId: string,
  gameId: string
): Promise<TestWidgetToken> {
  const rawTokenBody = generateRandomToken(32);
  const rawToken = `wt_${rawTokenBody}`;
  const tokenHash = sha256Hash(rawToken);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  // Revoke any existing tokens for this user+game
  await tx.widgetSession.updateMany({
    where: {
      userId,
      gameId,
      status: WidgetSessionStatus.ACTIVE,
    },
    data: {
      status: WidgetSessionStatus.REVOKED,
    },
  });

  await tx.widgetSession.create({
    data: {
      userId,
      gameId,
      tokenHash,
      status: WidgetSessionStatus.ACTIVE,
      expiresAt,
    },
  });

  return { rawToken, userId, gameId, expiresAt };
}

// ---------------------------------------------------------------------------
// Factory: create system ledger accounts
// ---------------------------------------------------------------------------

export interface TestSystemAccounts {
  platformRevenue: { id: string };
  stripeSource: { id: string };
  stripeSink: { id: string };
}

export async function createSystemAccounts(
  tx: TxClient
): Promise<TestSystemAccounts> {
  const platformRevenue = await getSystemAccount(
    tx,
    LedgerAccountType.PLATFORM_REVENUE,
  );
  const stripeSource = await getSystemAccount(
    tx,
    LedgerAccountType.STRIPE_SOURCE,
  );
  const stripeSink = await getSystemAccount(
    tx,
    LedgerAccountType.STRIPE_SINK,
  );

  return {
    platformRevenue: { id: platformRevenue.id },
    stripeSource: { id: stripeSource.id },
    stripeSink: { id: stripeSink.id },
  };
}

// ---------------------------------------------------------------------------
// Factory: fund a player's balance
// ---------------------------------------------------------------------------

export async function fundPlayer(
  tx: TxClient,
  userId: string,
  stripeSourceId: string,
  amountDollars: number | string
): Promise<void> {
  const { getOrCreatePlayerAccount } = await import(
    "../../src/lib/ledger/accounts.js"
  );
  const { transfer } = await import("../../src/lib/ledger/transfer.js");
  const { TransactionType } = await import("../../generated/prisma/client.js");

  const decimalAmount = new Decimal(amountDollars.toString());

  // Prime STRIPE_SOURCE with enough balance
  await tx.$executeRaw`
    UPDATE ledger_accounts
    SET balance = balance + ${decimalAmount}::decimal,
        updated_at = NOW()
    WHERE id = ${stripeSourceId}::uuid
  `;

  const playerAccount = await getOrCreatePlayerAccount(tx, userId);

  await transfer(tx, {
    fromAccountId: stripeSourceId,
    toAccountId: playerAccount.id,
    amount: decimalAmount,
    transactionType: TransactionType.DEPOSIT,
    description: "Test deposit",
    idempotencyKey: `test_deposit_${userId}_${crypto.randomUUID()}`,
  });
}

// ---------------------------------------------------------------------------
// Factory: create a session and return the raw token
// ---------------------------------------------------------------------------

export async function createTestSession(
  tx: TxClient,
  userId: string
): Promise<{ sessionToken: string; expiresAt: Date }> {
  const sessionToken = generateRandomToken(32);
  const tokenHash = sha256Hash(sessionToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await tx.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  });

  return { sessionToken, expiresAt };
}

// ---------------------------------------------------------------------------
// callApi: invoke Next.js route handlers directly
// ---------------------------------------------------------------------------

/**
 * Build a Request object and call the specified route handler directly.
 *
 * Since we call route handlers in-process, this bypasses HTTP entirely.
 * For authenticated routes, pass cookies or auth headers in options.
 */
export async function callApi(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  options: {
    body?: unknown;
    formData?: FormData;
    headers?: Record<string, string>;
    sessionToken?: string;
    apiKey?: string;
    widgetToken?: string;
  } = {}
): Promise<{ status: number; body: any; headers: Headers }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": "127.0.0.1",
    ...(options.headers ?? {}),
  };

  // Authentication helpers
  if (options.sessionToken) {
    headers["cookie"] = `playstake_session=${options.sessionToken}`;
  }
  if (options.apiKey) {
    headers["authorization"] = `Bearer ${options.apiKey}`;
  }
  if (options.widgetToken) {
    headers["authorization"] = `WidgetToken ${options.widgetToken}`;
  }

  const requestInit: RequestInit = {
    method,
    headers,
  };

  if (options.formData) {
    // Let undici set the multipart boundary itself.
    delete headers["content-type"];
    requestInit.body = options.formData;
  } else if (options.body !== undefined && method !== "GET") {
    requestInit.body = JSON.stringify(options.body);
  }

  const url = `http://localhost${path}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const request = new NextRequest(url, requestInit as any);

  // Dynamic import of the route handler based on the path
  const { handler, params } = await resolveRouteHandler(method, path);
  let response: Response;

  if (params) {
    response = await handler(request, { params: Promise.resolve(params) });
  } else {
    response = await handler(request);
  }

  let body: any;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    body = await response.json();
  } else {
    body = await response.text();
  }

  return {
    status: response.status,
    body,
    headers: response.headers,
  };
}

// ---------------------------------------------------------------------------
// Route resolution: maps URL paths to imported handler functions
// ---------------------------------------------------------------------------

/**
 * A Next.js route handler. Each route declares its own dynamic-param shape, so
 * the context stays loose here; callApi passes whatever the route expects.
 */
type ResolvedRouteHandler = (
  request: NextRequest,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  context?: any,
) => Promise<Response>;

interface ResolvedRoute {
  handler: ResolvedRouteHandler;
  params?: Record<string, string>;
}

async function resolveRouteHandler(
  method: string,
  path: string
): Promise<ResolvedRoute> {
  // Health check
  if (path === "/api/health") {
    const mod = await import("../../src/app/api/health/route.js");
    return { handler: mod.GET };
  }

  // Venue tournaments
  const venueMatch = path.match(/^\/api\/venues\/([^/?]+)\/(tournaments|manage)(?:\/([^/?]+))?$/);
  if (venueMatch) {
    const [, slug, area, tournament] = venueMatch;
    const mod: Record<string, any> =
      area === "tournaments"
        ? await import("../../src/app/api/venues/[slug]/tournaments/[tournament]/route.js")
        : tournament
          ? await import("../../src/app/api/venues/[slug]/manage/[tournament]/route.js")
          : await import("../../src/app/api/venues/[slug]/manage/route.js");
    return { handler: mod[method], params: tournament ? { slug, tournament } : { slug } };
  }
  const adminVenueMatch = path.match(/^\/api\/admin\/venues(?:\/([^/?]+))?$/);
  if (adminVenueMatch) {
    const mod: Record<string, any> = adminVenueMatch[1]
      ? await import("../../src/app/api/admin/venues/[id]/route.js")
      : await import("../../src/app/api/admin/venues/route.js");
    return { handler: mod[method], ...(adminVenueMatch[1] ? { params: { id: adminVenueMatch[1] } } : {}) };
  }

  // Weekly prize draw
  if (path === "/api/draws/current") {
    const mod = await import("../../src/app/api/draws/current/route.js");
    return { handler: mod.GET };
  }
  if (path === "/api/draws/current/enter") {
    const mod = await import("../../src/app/api/draws/current/enter/route.js");
    return { handler: mod.POST };
  }
  const drawMatchActionMatch = path.match(/^\/api\/draws\/matches\/([^/?]+)\/(start|respond)$/);
  if (drawMatchActionMatch) {
    const mod =
      drawMatchActionMatch[2] === "start"
        ? await import("../../src/app/api/draws/matches/[id]/start/route.js")
        : await import("../../src/app/api/draws/matches/[id]/respond/route.js");
    return { handler: mod.POST, params: { id: decodeURIComponent(drawMatchActionMatch[1]) } };
  }
  if (path === "/api/admin/draws") {
    const mod = await import("../../src/app/api/admin/draws/route.js");
    return { handler: mod.GET };
  }
  if (path === "/api/admin/draws/matches") {
    const mod = await import("../../src/app/api/admin/draws/matches/route.js");
    return { handler: mod.POST };
  }
  if (path === "/api/admin/draws/referee-profile") {
    const mod = await import("../../src/app/api/admin/draws/referee-profile/route.js");
    return { handler: mod.POST };
  }
  const adminDrawRunMatch = path.match(/^\/api\/admin\/draws\/([^/?]+)\/run$/);
  if (adminDrawRunMatch) {
    const mod = await import("../../src/app/api/admin/draws/[id]/run/route.js");
    return { handler: mod.POST, params: { id: decodeURIComponent(adminDrawRunMatch[1]) } };
  }
  const adminDrawMatchMatch = path.match(/^\/api\/admin\/draws\/matches\/([^/?]+)$/);
  if (adminDrawMatchMatch) {
    const mod = await import("../../src/app/api/admin/draws/matches/[id]/route.js");
    return { handler: mod.PATCH, params: { id: decodeURIComponent(adminDrawMatchMatch[1]) } };
  }

  const adminRefereeMatch = path.match(/^\/api\/admin\/referees\/([^/?]+)$/);
  if (adminRefereeMatch) {
    const mod = await import("../../src/app/api/admin/referees/[id]/route.js");
    return { handler: mod.PATCH, params: { id: decodeURIComponent(adminRefereeMatch[1]) } };
  }
  // Dispute review by an admin or approved dispute reviewer
  if (path === "/api/referees/disputes") {
    const mod = await import("../../src/app/api/referees/disputes/route.js");
    return { handler: mod.GET };
  }
  const playbackMatch = path.match(/^\/api\/referees\/disputes\/([^/?]+)\/recordings\/([^/?]+)$/);
  if (playbackMatch) {
    const mod = await import("../../src/app/api/referees/disputes/[id]/recordings/[recordingId]/route.js");
    return {
      handler: mod.GET,
      params: { id: decodeURIComponent(playbackMatch[1]), recordingId: decodeURIComponent(playbackMatch[2]) },
    };
  }
  const reviewMatch = path.match(/^\/api\/referees\/disputes\/([^/?]+)$/);
  if (reviewMatch) {
    const mod = await import("../../src/app/api/referees/disputes/[id]/route.js");
    return {
      handler: method === "PATCH" ? mod.PATCH : method === "POST" ? mod.POST : mod.GET,
      params: { id: decodeURIComponent(reviewMatch[1]) },
    };
  }

  // Didit identity checks
  if (path === "/api/kyc/didit") {
    const mod = await import("../../src/app/api/kyc/didit/route.js");
    return { handler: mod.POST };
  }
  if (path === "/api/kyc/didit/sync") {
    const mod = await import("../../src/app/api/kyc/didit/sync/route.js");
    return { handler: mod.POST };
  }
  if (path === "/api/webhooks/didit") {
    const mod = await import("../../src/app/api/webhooks/didit/route.js");
    return { handler: mod.POST };
  }

  if (path === "/api/user/profile") {
    const mod = await import("../../src/app/api/user/profile/route.js");
    return { handler: method === "PATCH" ? mod.PATCH : mod.GET };
  }

  // Finding players
  if (path.startsWith("/api/users/search")) {
    const mod = await import("../../src/app/api/users/search/route.js");
    return { handler: mod.GET };
  }
  if (path === "/api/users/blocked") {
    const mod = await import("../../src/app/api/users/blocked/route.js");
    return { handler: mod.GET };
  }
  const userActionMatch = path.match(/^\/api\/users\/([^/?]+)\/(follow|block)$/);
  if (userActionMatch) {
    const mod =
      userActionMatch[2] === "follow"
        ? await import("../../src/app/api/users/[username]/follow/route.js")
        : await import("../../src/app/api/users/[username]/block/route.js");
    return {
      handler: method === "DELETE" ? mod.DELETE : mod.POST,
      params: { username: decodeURIComponent(userActionMatch[1]) },
    };
  }
  const userProfileMatch = path.match(/^\/api\/users\/([^/?]+)$/);
  if (userProfileMatch) {
    const mod = await import("../../src/app/api/users/[username]/route.js");
    return { handler: mod.GET, params: { username: decodeURIComponent(userProfileMatch[1]) } };
  }

  // Profile photos
  if (path === "/api/user/avatar") {
    const mod = await import("../../src/app/api/user/avatar/route.js");
    return { handler: method === "DELETE" ? mod.DELETE : mod.POST };
  }
  const avatarMatch = path.match(/^\/api\/avatars\/([^/?]+)(?:\?.*)?$/);
  if (avatarMatch) {
    const mod = await import("../../src/app/api/avatars/[userId]/route.js");
    return { handler: mod.GET, params: { userId: decodeURIComponent(avatarMatch[1]) } };
  }

  // Auth routes
  if (path === "/api/auth/register") {
    const mod = await import("../../src/app/api/auth/register/route.js");
    return { handler: mod.POST };
  }
  if (path === "/api/auth/login") {
    const mod = await import("../../src/app/api/auth/login/route.js");
    return { handler: mod.POST };
  }
  if (path === "/api/auth/logout") {
    const mod = await import("../../src/app/api/auth/logout/route.js");
    return { handler: mod.POST };
  }

  // Wallet routes
  if (path === "/api/wallet/balance") {
    const mod = await import("../../src/app/api/wallet/balance/route.js");
    return { handler: mod.GET };
  }
  if (path === "/api/wallet/funds-protection") {
    const mod = await import("../../src/app/api/wallet/funds-protection/route.js");
    return { handler: method === "POST" ? mod.POST : mod.GET };
  }
  if (path === "/api/wallet/deposit") {
    const mod = await import("../../src/app/api/wallet/deposit/route.js");
    return { handler: mod.POST };
  }
  if (path === "/api/wallet/withdraw") {
    const mod = await import("../../src/app/api/wallet/withdraw/route.js");
    return { handler: mod.POST };
  }
  if (path === "/api/wallet/transactions") {
    const mod = await import(
      "../../src/app/api/wallet/transactions/route.js"
    );
    return { handler: mod.GET };
  }

  // Streamer challenge: /api/streamers/{slug}/challenge

  // Admin access to match recordings
  if (path.startsWith("/api/admin/matches") || path === "/api/admin/recording-access") {
    const clean = path.split("?")[0];
    if (clean === "/api/admin/recording-access") {
      const mod = await import("../../src/app/api/admin/recording-access/route.js");
      return { handler: mod.GET };
    }
    if (clean === "/api/admin/matches") {
      const mod = await import("../../src/app/api/admin/matches/route.js");
      return { handler: mod.GET };
    }
    const view = clean.match(/^\/api\/admin\/matches\/([^/]+)\/recordings\/([^/]+)$/);
    if (view) {
      const mod = await import("../../src/app/api/admin/matches/[betId]/recordings/[recordingId]/route.js");
      return { handler: mod.POST, params: { betId: view[1], recordingId: view[2] } };
    }
    const hold = clean.match(/^\/api\/admin\/matches\/([^/]+)\/hold$/);
    if (hold) {
      const mod = await import("../../src/app/api/admin/matches/[betId]/hold/route.js");
      return { handler: mod.POST, params: { betId: hold[1] } };
    }
    const one = clean.match(/^\/api\/admin\/matches\/([^/]+)$/);
    if (one) {
      const mod = await import("../../src/app/api/admin/matches/[betId]/route.js");
      return { handler: mod.GET, params: { betId: one[1] } };
    }
  }

  if (path === "/api/beta-signup/resend") {
    const mod = await import("../../src/app/api/beta-signup/resend/route.js");
    return { handler: mod.POST };
  }

  if (path === "/api/beta-signup") {
    const mod = await import("../../src/app/api/beta-signup/route.js");
    return { handler: mod.POST };
  }

  if (path.split("?")[0] === "/api/beta-signup/unsubscribe") {
    const mod = await import("../../src/app/api/beta-signup/unsubscribe/route.js");
    return { handler: mod.POST };
  }

  if (path.split("?")[0] === "/api/admin/funnel") {
    const mod = await import("../../src/app/api/admin/funnel/route.js");
    return { handler: mod.GET };
  }

  if (path === "/api/admin/funnel/beta-access") {
    const mod = await import("../../src/app/api/admin/funnel/beta-access/route.js");
    return { handler: mod.POST };
  }

  if (path === "/api/kyc/address") {
    const mod = await import("../../src/app/api/kyc/address/route.js");
    return { handler: method === "POST" ? mod.POST : mod.GET };
  }

  const betWithdrawMatch = path.match(/^\/api\/bets\/([^/?]+)\/withdraw$/);
  if (betWithdrawMatch && method === "POST") {
    const mod = await import("../../src/app/api/bets/[id]/withdraw/route.js");
    return { handler: mod.POST, params: { id: decodeURIComponent(betWithdrawMatch[1]) } };
  }

  const betVoiceMatch = path.match(/^\/api\/bets\/([^/?]+)\/voice$/);
  if (betVoiceMatch) {
    const mod = await import("../../src/app/api/bets/[id]/voice/route.js");
    return { handler: method === "POST" ? mod.POST : mod.GET, params: { id: decodeURIComponent(betVoiceMatch[1]) } };
  }

  const betDisputeMatch = path.match(/^\/api\/bets\/([^/?]+)\/dispute$/);
  if (betDisputeMatch && method === "POST") {
    const mod = await import("../../src/app/api/bets/[id]/dispute/route.js");
    return { handler: mod.POST, params: { id: decodeURIComponent(betDisputeMatch[1]) } };
  }

  const betDetailMatch = path.match(/^\/api\/bets\/([^/?]+)$/);
  if (betDetailMatch && method === "GET") {
    const mod = await import("../../src/app/api/bets/[id]/route.js");
    return {
      handler: mod.GET,
      params: { id: decodeURIComponent(betDetailMatch[1]) },
    };
  }

  const challengeMatch = path.match(/^\/api\/streamers\/([^/]+)\/challenge$/);
  if (challengeMatch) {
    const mod = await import(
      "../../src/app/api/streamers/[slug]/challenge/route.js"
    );
    return { handler: mod.POST, params: { slug: decodeURIComponent(challengeMatch[1]) } };
  }

  // Following: /api/streamers/{slug}/follow, the streamer page, /api/follows
  const followMatch = path.match(/^\/api\/streamers\/([^/]+)\/follow$/);
  if (followMatch) {
    const mod = await import("../../src/app/api/streamers/[slug]/follow/route.js");
    return {
      handler: method === "DELETE" ? mod.DELETE : mod.POST,
      params: { slug: decodeURIComponent(followMatch[1]) },
    };
  }
  const streamerMatch = path.match(/^\/api\/streamers\/([^/]+)$/);
  if (streamerMatch) {
    const mod = await import("../../src/app/api/streamers/[slug]/route.js");
    return { handler: mod.GET, params: { slug: decodeURIComponent(streamerMatch[1]) } };
  }
  if (path === "/api/follows") {
    const mod = await import("../../src/app/api/follows/route.js");
    return { handler: mod.GET };
  }
  if (path === "/api/follows/live") {
    const mod = await import("../../src/app/api/follows/live/route.js");
    return { handler: mod.GET };
  }

  // Lobby invite inbox + respond
  if (path === "/api/lobby/invites") {
    const mod = await import("../../src/app/api/lobby/invites/route.js");
    return { handler: mod.GET };
  }
  if (path === "/api/lobby/respond") {
    const mod = await import("../../src/app/api/lobby/respond/route.js");
    return { handler: mod.POST };
  }
  const lobbyChallengeMatch = path.match(/^\/api\/lobby\/challenges\/([^/]+)$/);
  if (lobbyChallengeMatch && method === "DELETE") {
    const mod = await import(
      "../../src/app/api/lobby/challenges/[id]/route.js"
    );
    return {
      handler: mod.DELETE,
      params: { id: decodeURIComponent(lobbyChallengeMatch[1]) },
    };
  }


  // KYC routes
  if (path === "/api/kyc") {
    const mod = await import("../../src/app/api/kyc/route.js");
    return { handler: method === "GET" ? mod.GET : mod.POST };
  }
  if (path.startsWith("/api/admin/kyc?") || path === "/api/admin/kyc") {
    const mod = await import("../../src/app/api/admin/kyc/route.js");
    return { handler: mod.GET };
  }
  const kycSubmissionMatch = path.match(/^\/api\/admin\/kyc\/([^/?]+)$/);
  if (kycSubmissionMatch) {
    const mod = await import("../../src/app/api/admin/kyc/[id]/route.js");
    return {
      handler: method === "PATCH" ? mod.PATCH : mod.GET,
      params: { id: decodeURIComponent(kycSubmissionMatch[1]) },
    };
  }

  // Responsible play
  if (path === "/api/responsible-play") {
    const mod = await import("../../src/app/api/responsible-play/route.js");
    return { handler: method === "GET" ? mod.GET : mod.PATCH };
  }
  if (path === "/api/responsible-play/deposit-limits") {
    const mod = await import(
      "../../src/app/api/responsible-play/deposit-limits/route.js"
    );
    return { handler: method === "PUT" ? mod.PUT : mod.DELETE };
  }
  if (path === "/api/responsible-play/interactions") {
    const mod = await import("../../src/app/api/responsible-play/interactions/route.js");
    return { handler: mod.GET };
  }
  const promptMatch = path.match(/^\/api\/responsible-play\/interactions\/([^/?]+)$/);
  if (promptMatch) {
    const mod = await import("../../src/app/api/responsible-play/interactions/[id]/route.js");
    return { handler: mod.POST, params: { id: decodeURIComponent(promptMatch[1]) } };
  }
  if (path === "/api/responsible-play/deposit-limit-prompt") {
    const mod = await import("../../src/app/api/responsible-play/deposit-limit-prompt/route.js");
    return { handler: mod.POST };
  }
  const harmSignalMatch = path.match(/^\/api\/admin\/harm-signals\/([^/?]+)$/);
  if (harmSignalMatch) {
    const mod = await import("../../src/app/api/admin/harm-signals/[id]/route.js");
    return {
      handler: method === "POST" ? mod.POST : mod.GET,
      params: { id: decodeURIComponent(harmSignalMatch[1]) },
    };
  }
  if (path === "/api/responsible-play/break/return") {
    const mod = await import(
      "../../src/app/api/responsible-play/break/return/route.js"
    );
    return { handler: mod.POST };
  }
  if (path === "/api/responsible-play/break") {
    const mod = await import(
      "../../src/app/api/responsible-play/break/route.js"
    );
    return { handler: mod.POST };
  }

  // Admin dispute resolution
  const disputeMatch = path.match(/^\/api\/admin\/disputes\/([^/?]+)$/);
  if (disputeMatch) {
    const mod = await import("../../src/app/api/admin/disputes/[id]/route.js");
    return {
      handler: method === "PATCH" ? mod.PATCH : mod.GET,
      params: { id: decodeURIComponent(disputeMatch[1]) },
    };
  }
  if (path.startsWith("/api/admin/referees/operations")) {
    const mod = await import(
      "../../src/app/api/admin/referees/operations/route.js"
    );
    return { handler: mod.GET };
  }
  const amlCaseMatch = path.match(/^\/api\/admin\/aml\/([^/?]+)$/);
  if (amlCaseMatch) {
    const mod = await import("../../src/app/api/admin/aml/[id]/route.js");
    return {
      handler: method === "POST" ? mod.POST : mod.GET,
      params: { id: decodeURIComponent(amlCaseMatch[1]) },
    };
  }
  if (path === "/api/complaints") {
    const mod = await import("../../src/app/api/complaints/route.js");
    return { handler: method === "GET" ? mod.GET : mod.POST };
  }
  if (path.startsWith("/api/admin/complaints?") || path === "/api/admin/complaints") {
    const mod = await import("../../src/app/api/admin/complaints/route.js");
    return { handler: mod.GET };
  }
  const adminComplaintMatch = path.match(/^\/api\/admin\/complaints\/([^/?]+)$/);
  if (adminComplaintMatch) {
    const mod = await import("../../src/app/api/admin/complaints/[id]/route.js");
    return {
      handler: method === "POST" ? mod.POST : mod.GET,
      params: { id: decodeURIComponent(adminComplaintMatch[1]) },
    };
  }
  const selfExclusionMatch = path.match(/^\/api\/admin\/users\/([^/?]+)\/self-exclusion$/);
  if (selfExclusionMatch) {
    const mod = await import("../../src/app/api/admin/users/[id]/self-exclusion/route.js");
    return { handler: mod.POST, params: { id: decodeURIComponent(selfExclusionMatch[1]) } };
  }
  const accountStatusMatch = path.match(/^\/api\/admin\/users\/([^/?]+)\/account-status$/);
  if (accountStatusMatch) {
    const mod = await import(
      "../../src/app/api/admin/users/[id]/account-status/route.js"
    );
    return { handler: mod.POST, params: { id: decodeURIComponent(accountStatusMatch[1]) } };
  }
  const adminUserMatch = path.match(/^\/api\/admin\/users\/([^/?]+)$/);
  if (adminUserMatch) {
    const mod = await import("../../src/app/api/admin/users/[id]/route.js");
    return {
      handler: method === "PATCH" ? mod.PATCH : mod.GET,
      params: { id: decodeURIComponent(adminUserMatch[1]) },
    };
  }
  const refereeHistoryMatch = path.match(/^\/api\/admin\/referees\/([^/?]+)\/assignments$/);
  if (refereeHistoryMatch) {
    const mod = await import(
      "../../src/app/api/admin/referees/[id]/assignments/route.js"
    );
    return {
      handler: mod.GET,
      params: { id: decodeURIComponent(refereeHistoryMatch[1]) },
    };
  }

  throw new Error(`No route handler found for ${method} ${path}`);
}

// ---------------------------------------------------------------------------
// Full scenario builder: creates all pieces needed for a bet lifecycle test
// ---------------------------------------------------------------------------

export interface FullScenario {
  developerUser: TestUser & { rawPassword: string };
  developerProfile: TestDeveloperProfile;
  escrowLimit: { id: string; maxTotalEscrow: number; maxSingleBet: number };
  game: TestGame;
  apiKey: TestApiKey;
  playerA: TestUser & { rawPassword: string };
  playerB: TestUser & { rawPassword: string };
  widgetTokenA: TestWidgetToken;
  widgetTokenB: TestWidgetToken;
  systemAccounts: TestSystemAccounts;
}

/**
 * Create a complete scenario: developer with game and API key,
 * two funded players with widget tokens, and system accounts.
 */
export async function createFullScenario(
  tx: TxClient,
  options: {
    playerABalance?: number;
    playerBBalance?: number;
    revSharePercent?: number;
    maxTotalEscrow?: number;
    maxSingleBet?: number;
    platformFeePercent?: number;
  } = {}
): Promise<FullScenario> {
  // System accounts
  const systemAccounts = await createSystemAccounts(tx);

  // Developer
  const developerUser = await createTestUser(tx, { role: "DEVELOPER" });
  const { developerProfile, escrowLimit } = await createTestDeveloperProfile(
    tx,
    developerUser.id,
    {
      revSharePercent: options.revSharePercent ?? 0.02,
      maxTotalEscrow: options.maxTotalEscrow ?? 50000,
      maxSingleBet: options.maxSingleBet ?? 1000,
    }
  );

  // Game
  const game = await createTestGame(tx, developerProfile.id, {
    platformFeePercent: options.platformFeePercent ?? 0.05,
  });

  // API key
  const apiKey = await createTestApiKey(tx, developerProfile.id);

  // Players
  const playerA = await createTestUser(tx, { displayName: "PlayerA" });
  const playerB = await createTestUser(tx, { displayName: "PlayerB" });

  // Fund players
  const balA = options.playerABalance ?? 100;
  const balB = options.playerBBalance ?? 100;
  if (balA > 0) {
    await fundPlayer(tx, playerA.id, systemAccounts.stripeSource.id, balA);
  }
  if (balB > 0) {
    await fundPlayer(tx, playerB.id, systemAccounts.stripeSource.id, balB);
  }

  // Widget tokens
  const widgetTokenA = await createTestWidgetToken(tx, playerA.id, game.id);
  const widgetTokenB = await createTestWidgetToken(tx, playerB.id, game.id);

  return {
    developerUser,
    developerProfile,
    escrowLimit,
    game,
    apiKey,
    playerA,
    playerB,
    widgetTokenA,
    widgetTokenB,
    systemAccounts,
  };
}

// ---------------------------------------------------------------------------
// Helpers: get account balance in dollars
// ---------------------------------------------------------------------------

export async function getPlayerBalance(
  tx: TxClient,
  userId: string
): Promise<Decimal> {
  const account = await tx.ledgerAccount.findUnique({
    where: {
      userId_accountType: {
        userId,
        accountType: LedgerAccountType.PLAYER_BALANCE,
      },
    },
  });
  return account ? new Decimal(account.balance.toString()) : new Decimal(0);
}

export async function getEscrowBalance(
  tx: TxClient,
  betId: string
): Promise<Decimal> {
  const account = await tx.ledgerAccount.findFirst({
    where: {
      betId,
      accountType: LedgerAccountType.ESCROW,
    },
  });
  return account ? new Decimal(account.balance.toString()) : new Decimal(0);
}

export async function getPlatformRevenueBalance(
  tx: TxClient
): Promise<Decimal> {
  const account = await tx.ledgerAccount.findFirst({
    where: {
      accountType: LedgerAccountType.PLATFORM_REVENUE,
      userId: null,
    },
  });
  return account ? new Decimal(account.balance.toString()) : new Decimal(0);
}

export async function getDeveloperBalance(
  tx: TxClient,
  userId: string
): Promise<Decimal> {
  const account = await tx.ledgerAccount.findUnique({
    where: {
      userId_accountType: {
        userId,
        accountType: LedgerAccountType.DEVELOPER_BALANCE,
      },
    },
  });
  return account ? new Decimal(account.balance.toString()) : new Decimal(0);
}

export async function getCurrentEscrowLimit(
  tx: TxClient,
  escrowLimitId: string
): Promise<Decimal> {
  const limit = await tx.developerEscrowLimit.findUniqueOrThrow({
    where: { id: escrowLimitId },
  });
  return new Decimal(limit.currentEscrow.toString());
}
