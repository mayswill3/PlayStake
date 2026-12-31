import {
  BetFundingSource,
  BetOutcome,
  BetStatus,
  KycStatus,
  RefereeAssignmentStatus,
  RefereeProfileStatus,
  UserRole,
  type Prisma,
} from "../../../generated/prisma/client";
import { prisma, withTransaction, type TxClient } from "@/lib/db/client";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { appendRefereeAudit, type AuditContext } from "./audit";
import { areSociallyLinked, betWithoutRefereeLinks } from "./conflicts";
import { queueMatchRecording } from "@/lib/recordings/service";
import { voidNoShowMatch } from "@/lib/lobby/match-lifecycle";
import {
  RefereeCodeRequiredError,
  hasAcceptedRefereeCode,
  refereeCodeAcceptance,
} from "@/lib/compliance/rules-acceptance";
import {
  emailRefereeApplicationReceived,
  emailRefereeDecision,
} from "@/lib/email/events";
import { DRAW_CONFIG } from "@/lib/draws/config";

export const REFEREE_DISPUTE_WINDOW_MS = 15 * 60 * 1000;

/** How long an OPEN assignment may sit unclaimed before the match is voided
 *  and both stakes refunded. Matches the general no-show window. Prize matches
 *  (weekly draw) wait longer for staff: DRAW_CONFIG.refereeClaimWindowMs. */
export const REFEREE_CLAIM_TTL_MS = 10 * 60 * 1000;

/** The unclaimed window for an assignment, by who funded the match. */
export function refereeClaimTtlMs(fundingSource: BetFundingSource): number {
  return fundingSource === BetFundingSource.PLATFORM
    ? DRAW_CONFIG.refereeClaimWindowMs
    : REFEREE_CLAIM_TTL_MS;
}

/**
 * Prize matches (the weekly draw, and prize matches admins make) are refereed
 * by PlayStake staff, so no referee fee is due on them. Ordinary referees
 * never see or claim them; admins see and claim only them, using a staff
 * referee profile set up from the admin Weekly Draw page.
 */
async function isStaff(userId: string, db: TxClient | typeof prisma = prisma): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  return user?.role === UserRole.ADMIN;
}
/** How long a claimed referee may stall before starting the match. The
 *  assignment is released back to OPEN so another referee can take it. */
export const REFEREE_START_TTL_MS = 5 * 60 * 1000;
/** Hard ceiling on an in-progress refereed match. Past this the match is
 *  voided and refunded rather than left holding both stakes indefinitely. */
export const REFEREE_MATCH_TTL_MS = 2 * 60 * 60 * 1000;

const activeAssignmentStatuses = [
  RefereeAssignmentStatus.ASSIGNED,
  RefereeAssignmentStatus.READY,
  RefereeAssignmentStatus.IN_PROGRESS,
] as const;

export async function getRefereeProfile(userId: string) {
  const [profile, games, account] = await Promise.all([
    prisma.refereeProfile.findUnique({
      where: { userId },
      include: {
        qualifications: { include: { game: { select: { id: true, name: true } } } },
      },
    }),
    prisma.game.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        kycStatus: true,
        kickAccount: { select: { channelSlug: true, isLive: true } },
      },
    }),
  ]);

  return {
    profile,
    games,
    /** False when the referee must (re-)accept the current Code of Conduct. */
    codeAccepted: profile ? hasAcceptedRefereeCode(profile) : false,
    requirements: {
      kickConnected: Boolean(account.kickAccount?.channelSlug),
      kycVerified: account.kycStatus === KycStatus.VERIFIED,
      /** Required to start officiating (not to claim). */
      kickLive: Boolean(account.kickAccount?.isLive),
    },
  };
}

export async function applyToReferee(input: {
  userId: string;
  bio?: string;
  gameIds: string[];
}) {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { kickAccount: { select: { channelSlug: true } } },
  });
  if (!user?.kickAccount?.channelSlug) {
    throw new ValidationError("Connect a Kick account before applying to referee");
  }
  if (input.bio && input.bio.length > 500) {
    throw new ValidationError("Bio must be 500 characters or fewer");
  }
  if (input.gameIds.length === 0) {
    throw new ValidationError("Select at least one game you can referee");
  }

  const validGames = await prisma.game.findMany({
    where: { id: { in: [...new Set(input.gameIds)] }, isActive: true },
    select: { id: true },
  });
  if (validGames.length !== new Set(input.gameIds).size) {
    throw new ValidationError("One or more selected games are unavailable");
  }

  return prisma.$transaction(async (tx) => {
    const profile = await tx.refereeProfile.upsert({
      where: { userId: input.userId },
      // Applying means accepting the current Referee Code of Conduct.
      create: {
        userId: input.userId,
        bio: input.bio?.trim() || null,
        ...refereeCodeAcceptance(),
      },
      update: {
        bio: input.bio?.trim() || null,
        ...refereeCodeAcceptance(),
        // Any qualification change requires a fresh administrator review.
        status: RefereeProfileStatus.PENDING,
        isAvailable: false,
        approvedAt: null,
      },
    });
    await tx.refereeQualification.deleteMany({
      where: { refereeProfileId: profile.id },
    });
    await tx.refereeQualification.createMany({
      data: validGames.map((game) => ({
        refereeProfileId: profile.id,
        gameId: game.id,
      })),
      skipDuplicates: true,
    });
    await emailRefereeApplicationReceived(input.userId, profile.id);

    return profile;
  });
}

export async function setRefereeAvailability(
  userId: string,
  isAvailable: boolean,
  acceptCode = false,
) {
  const profile = await prisma.refereeProfile.findUnique({
    where: { userId },
    include: {
      user: {
        select: {
          kycStatus: true,
          kickAccount: { select: { channelSlug: true } },
        },
      },
    },
  });
  if (!profile) throw new NotFoundError("Referee application not found");
  if (profile.status !== RefereeProfileStatus.APPROVED) {
    throw new AuthorizationError("Your referee application must be approved first");
  }
  if (profile.user.kycStatus !== KycStatus.VERIFIED) {
    throw new AuthorizationError("Identity verification is required to referee");
  }
  if (!profile.user.kickAccount?.channelSlug) {
    throw new AuthorizationError("A connected Kick account is required to referee");
  }
  // Going available means taking matches: the current Code must be accepted.
  if (isAvailable && !acceptCode && !hasAcceptedRefereeCode(profile)) {
    throw new RefereeCodeRequiredError();
  }

  return prisma.refereeProfile.update({
    where: { id: profile.id },
    data: { isAvailable, ...(acceptCode ? refereeCodeAcceptance() : {}) },
  });
}

const assignmentInclude = {
  bet: {
    include: {
      game: { select: { id: true, name: true } },
      playerA: {
        select: {
          id: true,
          displayName: true,
          kickAccount: {
            select: { channelSlug: true, isLive: true, declaredGameId: true },
          },
        },
      },
      playerB: {
        select: {
          id: true,
          displayName: true,
          kickAccount: {
            select: { channelSlug: true, isLive: true, declaredGameId: true },
          },
        },
      },
    },
  },
  refereeProfile: {
    include: {
      user: {
        select: {
          id: true,
          displayName: true,
          kickAccount: { select: { channelSlug: true } },
        },
      },
    },
  },
} satisfies Prisma.RefereeAssignmentInclude;

export async function listRefereeAssignments(userId: string, scope: string) {
  if (scope === "player") {
    return prisma.refereeAssignment.findMany({
      where: {
        bet: { OR: [{ playerAId: userId }, { playerBId: userId }] },
        status: {
          notIn: [RefereeAssignmentStatus.CANCELLED, RefereeAssignmentStatus.COMPLETED],
        },
      },
      include: assignmentInclude,
      orderBy: { createdAt: "desc" },
      take: 10,
    });
  }

  const profile = await prisma.refereeProfile.findUnique({
    where: { userId },
    include: { qualifications: { select: { gameId: true } } },
  });
  if (!profile) throw new AuthorizationError("Apply to become a referee first");

  if (scope === "mine") {
    return prisma.refereeAssignment.findMany({
      where: { refereeProfileId: profile.id },
      include: assignmentInclude,
      orderBy: { createdAt: "desc" },
      take: 25,
    });
  }

  // Approved referees see waiting matches even while unavailable, so demand is
  // visible before they commit to going available. Claiming still requires
  // availability (and KYC) — claimAssignment enforces that, not this listing.
  if (profile.status !== RefereeProfileStatus.APPROVED) {
    return [];
  }

  const gameIds = profile.qualifications.map((item) => item.gameId);
  const claimable = {
    status: BetStatus.MATCHED,
    playerAId: { not: userId },
    playerBId: { not: userId },
    // Not a match for anyone the referee follows, is followed by or has a block with.
    ...betWithoutRefereeLinks(userId),
  } satisfies Prisma.BetWhereInput;
  const candidates = await prisma.refereeAssignment.findMany({
    where: {
      status: RefereeAssignmentStatus.OPEN,
      OR: [
        { bet: { ...claimable, gameId: { in: gameIds }, fundingSource: BetFundingSource.PLAYERS } },
        ...((await isStaff(userId))
          ? [{ bet: { ...claimable, fundingSource: BetFundingSource.PLATFORM } }]
          : []),
      ],
    },
    include: assignmentInclude,
    orderBy: { createdAt: "asc" },
    take: 25,
  });

  return candidates.filter(isAssignmentStillEligible);
}

function isAssignmentStillEligible(
  assignment: Prisma.RefereeAssignmentGetPayload<{ include: typeof assignmentInclude }>,
) {
  const { playerA, playerB, gameId } = assignment.bet;
  return Boolean(
    playerA.kickAccount?.isLive &&
      playerB?.kickAccount?.isLive &&
      playerA.kickAccount.declaredGameId === gameId &&
      playerB.kickAccount.declaredGameId === gameId,
  );
}

export async function claimAssignment(
  userId: string,
  assignmentId: string,
  context?: AuditContext,
) {
  return withTransaction(async (tx) => {
    const target = await tx.refereeAssignment.findUnique({
      where: { id: assignmentId },
      select: { bet: { select: { fundingSource: true } } },
    });
    if (target?.bet.fundingSource === BetFundingSource.PLATFORM) {
      return claimPrizeMatchAsStaff(tx, userId, assignmentId, context);
    }

    const profile = await tx.refereeProfile.findUnique({
      where: { userId },
      include: {
        qualifications: { select: { gameId: true } },
        user: {
          select: {
            kycStatus: true,
            kickAccount: { select: { channelSlug: true } },
          },
        },
      },
    });
    if (!profile || profile.status !== RefereeProfileStatus.APPROVED) {
      throw new AuthorizationError("Only approved referees can claim matches");
    }
    if (!profile.isAvailable) throw new ConflictError("Set yourself available first");
    if (!hasAcceptedRefereeCode(profile)) throw new RefereeCodeRequiredError();
    if (
      profile.user.kycStatus !== KycStatus.VERIFIED ||
      !profile.user.kickAccount?.channelSlug
    ) {
      throw new AuthorizationError("KYC and a connected Kick account are required");
    }

    const rows: Array<{ status: RefereeAssignmentStatus }> = await tx.$queryRaw`
      SELECT status FROM referee_assignments
      WHERE id = ${assignmentId}::uuid
      FOR UPDATE
    `;
    if (!rows[0]) throw new NotFoundError("Referee assignment not found");
    if (rows[0].status !== RefereeAssignmentStatus.OPEN) {
      throw new ConflictError("This match has already been claimed");
    }

    const assignment = await tx.refereeAssignment.findUniqueOrThrow({
      where: { id: assignmentId },
      include: assignmentInclude,
    });
    if (
      assignment.bet.playerAId === userId ||
      assignment.bet.playerBId === userId
    ) {
      throw new AuthorizationError("Players cannot referee their own match");
    }
    const players = [assignment.bet.playerAId, assignment.bet.playerBId].filter((id): id is string => Boolean(id));
    for (const playerId of players) {
      if (await areSociallyLinked(userId, playerId, tx)) {
        throw new AuthorizationError(
          "You can't referee this match: you follow, are followed by or have blocked one of the players.",
        );
      }
    }
    if (!profile.qualifications.some((item) => item.gameId === assignment.bet.gameId)) {
      throw new AuthorizationError("You are not qualified for this game");
    }
    return completeClaim(tx, { userId, profileId: profile.id, assignment, context });
  });
}

/**
 * An admin claims a prize match. Staff skip the availability toggle, game
 * qualifications and the KYC/Kick-connection check ordinary referees need,
 * but keep everything that protects the players: the Referee Code, not
 * refereeing their own match or anyone they're linked to, both players
 * still live, and one active match at a time.
 */
async function claimPrizeMatchAsStaff(
  tx: TxClient,
  userId: string,
  assignmentId: string,
  context?: AuditContext,
) {
  if (!(await isStaff(userId, tx))) {
    throw new AuthorizationError("Prize matches are refereed by PlayStake staff");
  }
  const profile = await tx.refereeProfile.findUnique({ where: { userId } });
  if (!profile || profile.status !== RefereeProfileStatus.APPROVED) {
    throw new AuthorizationError(
      "Set up refereeing for draw matches on the admin Weekly Draw page first",
    );
  }
  if (!hasAcceptedRefereeCode(profile)) throw new RefereeCodeRequiredError();

  const rows: Array<{ status: RefereeAssignmentStatus }> = await tx.$queryRaw`
    SELECT status FROM referee_assignments
    WHERE id = ${assignmentId}::uuid
    FOR UPDATE
  `;
  if (!rows[0]) throw new NotFoundError("Referee assignment not found");
  if (rows[0].status !== RefereeAssignmentStatus.OPEN) {
    throw new ConflictError("This match has already been claimed");
  }
  const assignment = await tx.refereeAssignment.findUniqueOrThrow({
    where: { id: assignmentId },
    include: assignmentInclude,
  });
  if (assignment.bet.playerAId === userId || assignment.bet.playerBId === userId) {
    throw new AuthorizationError("Players cannot referee their own match");
  }
  const players = [assignment.bet.playerAId, assignment.bet.playerBId].filter((id): id is string => Boolean(id));
  for (const playerId of players) {
    if (await areSociallyLinked(userId, playerId, tx)) {
      throw new AuthorizationError(
        "You can't referee this match: you follow, are followed by or have blocked one of the players.",
      );
    }
  }
  return completeClaim(tx, {
    userId,
    profileId: profile.id,
    assignment,
    context,
    extraDetails: { staffPrizeMatch: true },
  });
}

/** The end of every claim: still live, one match at a time, then assign. */
async function completeClaim(
  tx: TxClient,
  input: {
    userId: string;
    profileId: string;
    assignment: Prisma.RefereeAssignmentGetPayload<{ include: typeof assignmentInclude }>;
    context?: AuditContext;
    extraDetails?: Record<string, unknown>;
  },
) {
  const { userId, profileId, assignment, context } = input;
  if (!isAssignmentStillEligible(assignment)) {
    throw new ConflictError("Both players must still be live on the same declared game");
  }

  const conflicting = await tx.refereeAssignment.count({
    where: {
      refereeProfileId: profileId,
      status: { in: [...activeAssignmentStatuses] },
    },
  });
  if (conflicting > 0) throw new ConflictError("You already have an active match");

  const updated = await tx.refereeAssignment.update({
    where: { id: assignment.id },
    data: {
      refereeProfileId: profileId,
      status: RefereeAssignmentStatus.ASSIGNED,
      claimedAt: new Date(),
      version: { increment: 1 },
    },
    include: assignmentInclude,
  });
  await appendRefereeAudit(tx, {
    assignmentId: assignment.id,
    actorUserId: userId,
    action: "REFEREE_CLAIMED",
    // Recorded so a later dispute review can see the conflict check ran.
    details: {
      version: updated.version,
      socialLinkCheck: "no follow or block with either player",
      ...input.extraDetails,
    },
    context,
  });
  return updated;
}

export async function advanceAssignment(
  userId: string,
  assignmentId: string,
  action: "READY" | "START",
  context?: AuditContext,
) {
  const updated = await advanceAssignmentInTx(userId, assignmentId, action, context);
  // PlayStake records every match from the moment the referee starts it.
  if (action === "START") await queueMatchRecording(updated.betId);
  return updated;
}

async function advanceAssignmentInTx(
  userId: string,
  assignmentId: string,
  action: "READY" | "START",
  context?: AuditContext,
) {
  return withTransaction(async (tx) => {
    const assignment = await getOwnedAssignmentForUpdate(tx, userId, assignmentId);
    const expected =
      action === "READY"
        ? RefereeAssignmentStatus.ASSIGNED
        : RefereeAssignmentStatus.READY;
    if (assignment.status !== expected) {
      throw new ConflictError(`Assignment must be ${expected} before ${action.toLowerCase()}`);
    }
    const liveCheck = await tx.refereeAssignment.findUniqueOrThrow({
      where: { id: assignmentId },
      include: {
        bet: {
          include: {
            playerA: {
              select: {
                kickAccount: {
                  select: { isLive: true, declaredGameId: true },
                },
              },
            },
            playerB: {
              select: {
                kickAccount: {
                  select: { isLive: true, declaredGameId: true },
                },
              },
            },
          },
        },
      },
    });
    if (
      !liveCheck.bet.playerA.kickAccount?.isLive ||
      !liveCheck.bet.playerB?.kickAccount?.isLive ||
      liveCheck.bet.playerA.kickAccount.declaredGameId !== liveCheck.bet.gameId ||
      liveCheck.bet.playerB.kickAccount.declaredGameId !== liveCheck.bet.gameId
    ) {
      throw new ConflictError(
        "Both players must be live on Kick with the assigned game",
      );
    }
    // Officiating happens on camera: the referee must be live on their own Kick
    // channel to start, so players and viewers can watch the call being made.
    // Claiming and READY stay open to offline referees to keep claims fast.
    if (action === "START") {
      const refereeKick = await tx.kickAccount.findUnique({
        where: { userId },
        select: { isLive: true },
      });
      if (!refereeKick?.isLive) {
        throw new ConflictError("Go live on Kick before you start officiating");
      }
    }

    const now = new Date();
    const updated = await tx.refereeAssignment.update({
      where: { id: assignmentId },
      data:
        action === "READY"
          ? {
              status: RefereeAssignmentStatus.READY,
              readyAt: now,
              version: { increment: 1 },
            }
          : {
              status: RefereeAssignmentStatus.IN_PROGRESS,
              startedAt: now,
              version: { increment: 1 },
            },
    });
    await appendRefereeAudit(tx, {
      assignmentId,
      actorUserId: userId,
      action: action === "READY" ? "REFEREE_READY" : "MATCH_STARTED",
      details: { version: updated.version },
      context,
    });
    return updated;
  });
}

export async function submitRefereeDecision(input: {
  userId: string;
  assignmentId: string;
  decision: BetOutcome;
  notes: string;
  context?: AuditContext;
}) {
  if (!Object.values(BetOutcome).includes(input.decision)) {
    throw new ValidationError("Decision must select player A, player B, or draw");
  }
  const notes = input.notes.trim();
  if (notes.length < 10 || notes.length > 2000) {
    throw new ValidationError("Decision notes must be between 10 and 2,000 characters");
  }

  const decided = await withTransaction(async (tx) => {
    const assignment = await getOwnedAssignmentForUpdate(
      tx,
      input.userId,
      input.assignmentId,
    );
    if (assignment.status !== RefereeAssignmentStatus.IN_PROGRESS) {
      throw new ConflictError("The match must be in progress before a decision");
    }
    const bet = await tx.bet.findUniqueOrThrow({ where: { id: assignment.betId } });
    if (bet.status !== BetStatus.MATCHED) {
      throw new ConflictError(`Bet is ${bet.status} and cannot receive a decision`);
    }

    const now = new Date();
    const disputeDeadline = new Date(now.getTime() + REFEREE_DISPUTE_WINDOW_MS);
    const evidence = {
      notes,
      submittedAt: now.toISOString(),
      source: "human_referee",
    };
    const updated = await tx.refereeAssignment.update({
      where: { id: input.assignmentId },
      data: {
        status: RefereeAssignmentStatus.DECISION_SUBMITTED,
        decision: input.decision,
        evidence,
        decisionSubmittedAt: now,
        disputeDeadline,
        version: { increment: 1 },
      },
    });
    await tx.bet.update({
      where: { id: bet.id },
      data: {
        status: BetStatus.RESULT_REPORTED,
        outcome: input.decision,
        resultVerified: true,
        resultReportedAt: now,
        resultIdempotencyKey: `referee:${input.assignmentId}:v${updated.version}`,
        resultPayload: evidence,
      },
    });
    await appendRefereeAudit(tx, {
      assignmentId: input.assignmentId,
      actorUserId: input.userId,
      action: "DECISION_SUBMITTED",
      details: {
        decision: input.decision,
        notes,
        disputeDeadline: disputeDeadline.toISOString(),
        version: updated.version,
      },
      context: input.context,
    });
    return updated;
  });

  // Players are told the call and how long they have to dispute it. Outside the
  // transaction: a mail failure must not roll back a recorded decision.
  await emailRefereeDecision({
    betId: decided.betId,
    decision: input.decision,
    disputeDeadline: decided.disputeDeadline ?? new Date(Date.now() + REFEREE_DISPUTE_WINDOW_MS),
  });

  return decided;
}

async function getOwnedAssignmentForUpdate(
  tx: TxClient,
  userId: string,
  assignmentId: string,
) {
  await tx.$queryRaw`
    SELECT id FROM referee_assignments
    WHERE id = ${assignmentId}::uuid
    FOR UPDATE
  `;
  const assignment = await tx.refereeAssignment.findUnique({
    where: { id: assignmentId },
    include: { refereeProfile: { select: { userId: true } } },
  });
  if (!assignment) throw new NotFoundError("Referee assignment not found");
  if (assignment.refereeProfile?.userId !== userId) {
    throw new AuthorizationError("This assignment belongs to another referee");
  }
  return assignment;
}

/**
 * How many OPEN assignments this user could claim right now. Powers the nav
 * badge, so it stays cheap: qualification and player-exclusion filters only —
 * the stricter both-players-live check happens at listing/claim time.
 * Returns 0 for anyone who is not an approved, available referee.
 */
export async function countClaimableAssignments(userId: string): Promise<number> {
  const profile = await prisma.refereeProfile.findUnique({
    where: { userId },
    select: {
      status: true,
      isAvailable: true,
      qualifications: { select: { gameId: true } },
    },
  });
  if (!profile || profile.status !== RefereeProfileStatus.APPROVED) return 0;

  const claimable = {
    status: BetStatus.MATCHED,
    playerAId: { not: userId },
    playerBId: { not: userId },
    ...betWithoutRefereeLinks(userId),
  } satisfies Prisma.BetWhereInput;
  const ordinary = profile.isAvailable && profile.qualifications.length > 0;
  const staff = await isStaff(userId);
  if (!ordinary && !staff) return 0;

  return prisma.refereeAssignment.count({
    where: {
      status: RefereeAssignmentStatus.OPEN,
      OR: [
        ...(ordinary
          ? [{
              bet: {
                ...claimable,
                gameId: { in: profile.qualifications.map((item) => item.gameId) },
                fundingSource: BetFundingSource.PLAYERS,
              },
            }]
          : []),
        ...(staff ? [{ bet: { ...claimable, fundingSource: BetFundingSource.PLATFORM } }] : []),
      ],
    },
  });
}

export type RefereeSweepOutcome =
  | "expired_unclaimed"
  | "released_stalled"
  | "voided_overrun"
  | null;

/**
 * Apply the referee TTL rules to a single assignment. Called by the bet-expiry
 * worker while it holds the bet's advisory lock; never from request handlers.
 *
 * Re-reads the assignment under FOR UPDATE and no-ops unless one of the rules
 * still matches, so a claim, ready/start, or decision landing between the
 * worker's scan and this transaction is never clobbered:
 *
 *   - OPEN and unclaimed past REFEREE_CLAIM_TTL_MS   -> void bet + refund
 *     (prize matches: DRAW_CONFIG.refereeClaimWindowMs; the refund goes back
 *     to PlayStake, and the draw pairing can be started again)
 *   - ASSIGNED/READY stalled past REFEREE_START_TTL_MS -> release back to OPEN
 *   - IN_PROGRESS past REFEREE_MATCH_TTL_MS          -> void bet + refund
 *
 * Voiding goes through voidNoShowMatch, which also cancels the assignment and
 * writes the ASSIGNMENT_CANCELLED audit event.
 */
export async function sweepRefereeAssignment(
  tx: TxClient,
  assignmentId: string,
  now: Date = new Date(),
): Promise<RefereeSweepOutcome> {
  const rows: Array<{ status: RefereeAssignmentStatus }> = await tx.$queryRaw`
    SELECT status FROM referee_assignments
    WHERE id = ${assignmentId}::uuid
    FOR UPDATE
  `;
  if (!rows[0]) return null;

  const assignment = await tx.refereeAssignment.findUniqueOrThrow({
    where: { id: assignmentId },
    include: { bet: { select: { status: true, fundingSource: true } } },
  });
  if (assignment.bet.status !== BetStatus.MATCHED) return null;

  const olderThan = (anchor: Date | null, ttlMs: number) =>
    anchor !== null && now.getTime() - anchor.getTime() >= ttlMs;

  if (
    assignment.status === RefereeAssignmentStatus.OPEN &&
    olderThan(assignment.updatedAt, refereeClaimTtlMs(assignment.bet.fundingSource))
  ) {
    await appendRefereeAudit(tx, {
      assignmentId,
      action: "ASSIGNMENT_EXPIRED",
      details: { reason: "no_referee_claimed", openSince: assignment.updatedAt.toISOString() },
    });
    await voidNoShowMatch(tx, assignment.betId);
    return "expired_unclaimed";
  }

  const stallAnchor =
    assignment.status === RefereeAssignmentStatus.ASSIGNED
      ? assignment.claimedAt
      : assignment.status === RefereeAssignmentStatus.READY
        ? assignment.readyAt
        : null;
  if (stallAnchor !== null && olderThan(stallAnchor, REFEREE_START_TTL_MS)) {
    // Release rather than void: the players are still waiting, so give the
    // match back to the claim pool. updatedAt restarts the claim window.
    const previousStatus = assignment.status;
    await appendRefereeAudit(tx, {
      assignmentId,
      actorUserId: assignment.refereeProfileId
        ? (
            await tx.refereeProfile.findUniqueOrThrow({
              where: { id: assignment.refereeProfileId },
              select: { userId: true },
            })
          ).userId
        : null,
      action: "ASSIGNMENT_RELEASED",
      details: { reason: "referee_stalled", previousStatus },
    });
    await tx.refereeAssignment.update({
      where: { id: assignmentId },
      data: {
        status: RefereeAssignmentStatus.OPEN,
        refereeProfileId: null,
        claimedAt: null,
        readyAt: null,
        version: { increment: 1 },
      },
    });
    return "released_stalled";
  }

  if (
    assignment.status === RefereeAssignmentStatus.IN_PROGRESS &&
    olderThan(assignment.startedAt, REFEREE_MATCH_TTL_MS)
  ) {
    await appendRefereeAudit(tx, {
      assignmentId,
      action: "MATCH_OVERRUN",
      details: {
        reason: "match_exceeded_ceiling",
        startedAt: assignment.startedAt?.toISOString() ?? null,
      },
    });
    await voidNoShowMatch(tx, assignment.betId);
    return "voided_overrun";
  }

  return null;
}

export async function createRefereeAssignmentForBet(
  tx: TxClient,
  input: { betId: string; actorUserId: string },
) {
  const assignment = await tx.refereeAssignment.create({
    data: { betId: input.betId },
  });
  await appendRefereeAudit(tx, {
    assignmentId: assignment.id,
    actorUserId: input.actorUserId,
    action: "ASSIGNMENT_OPENED",
    details: {
      betId: input.betId,
      rewardPolicy: "10_PERCENT_OF_PLATFORM_FEE",
    },
  });
  return assignment;
}
