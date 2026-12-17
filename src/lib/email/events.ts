// =============================================================================
// PlayStake — Domain events -> emails
// =============================================================================
// One helper per notifiable event. Each looks up whatever the template needs
// (names, balances) and writes an outbox row. Trigger sites stay one line.
//
// Amounts are formatted here so every email reads the same way.
// =============================================================================

import { Decimal } from "@prisma/client/runtime/client";
import {
  AccountStatus,
  BetFundingSource,
  DrawGameChoice,
  LedgerAccountType,
  UserRole,
} from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import type { TxClient } from "@/lib/db/client";
import { dollarsToCents } from "@/lib/utils/money";
import { formatCents } from "@/lib/utils/format";
import { STAFF_INBOX, queueEmail, queueEmailSafely } from "./outbox";
import { appUrl } from "./layout";
import { STREAM_GAME_CATALOGUE, isStreamGameType } from "@/lib/games/catalogue";
import { formatLondonDateTime, formatLondonDay } from "@/lib/draws/london-time";
import { DRAW_CONFIG } from "@/lib/draws/config";
import { PAYOUTS_ENABLED } from "@/lib/payouts";

type Money = Decimal | string | number;

function money(amount: Money): string {
  return formatCents(dollarsToCents(amount));
}

function when(date: Date): string {
  return date.toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }) + " UTC";
}

/** A player's spendable balance, in dollars. */
async function balanceOf(userId: string, client: TxClient = prisma as TxClient): Promise<string> {
  const account = await client.ledgerAccount.findUnique({
    where: { userId_accountType: { userId, accountType: LedgerAccountType.PLAYER_BALANCE } },
    select: { balance: true },
  });
  return money(account?.balance ?? 0);
}

async function nameOf(userId: string, client: TxClient = prisma as TxClient): Promise<string> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { displayName: true },
  });
  return user?.displayName ?? "there";
}

// ---------------------------------------------------------------------------
// Account & security
// ---------------------------------------------------------------------------

export async function emailPasswordChanged(userId: string): Promise<void> {
  const now = new Date();
  await queueEmailSafely({
    template: "auth.password-changed",
    // Second-resolution key: a repeat change later still sends.
    dedupeKey: `password-changed-${userId}-${Math.floor(now.getTime() / 1000)}`,
    userId,
    payload: { name: await nameOf(userId), changedAt: when(now) },
  });
}

export async function emailTwoFactorChanged(userId: string, enabled: boolean): Promise<void> {
  await queueEmailSafely({
    template: "auth.two-factor-changed",
    dedupeKey: `2fa-${enabled ? "on" : "off"}-${userId}-${Math.floor(Date.now() / 1000)}`,
    userId,
    payload: { name: await nameOf(userId), enabled },
  });
}

export async function emailKycSubmitted(userId: string, submissionId: string): Promise<void> {
  await queueEmailSafely({
    template: "kyc.submitted",
    dedupeKey: `kyc-submitted-${submissionId}`,
    userId,
    payload: { name: await nameOf(userId) },
  });
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

export async function emailDepositSucceeded(input: {
  userId: string;
  transactionId: string;
  amount: Money;
}): Promise<void> {
  await queueEmailSafely({
    template: "wallet.deposit-succeeded",
    dedupeKey: `deposit-ok-${input.transactionId}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      amount: money(input.amount),
      balance: await balanceOf(input.userId),
    },
  });
}

export async function emailDepositFailed(input: {
  userId: string;
  transactionId: string;
  amount: Money;
  reason: string;
}): Promise<void> {
  await queueEmailSafely({
    template: "wallet.deposit-failed",
    dedupeKey: `deposit-fail-${input.transactionId}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      amount: money(input.amount),
      reason: input.reason,
    },
  });
}

export async function emailWithdrawalRequested(input: {
  userId: string;
  transactionId: string;
  amount: Money;
}): Promise<void> {
  await queueEmailSafely({
    template: "wallet.withdrawal-requested",
    dedupeKey: `withdrawal-req-${input.transactionId}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      amount: money(input.amount),
      balance: await balanceOf(input.userId),
    },
  });
}

export async function emailWithdrawalPaid(input: {
  userId: string;
  transactionId: string;
  amount: Money;
}): Promise<void> {
  await queueEmailSafely({
    template: "wallet.withdrawal-paid",
    dedupeKey: `withdrawal-paid-${input.transactionId}`,
    userId: input.userId,
    payload: { name: await nameOf(input.userId), amount: money(input.amount) },
  });
}

export async function emailWithdrawalFailed(input: {
  userId: string;
  transactionId: string;
  amount: Money;
  reason: string;
}): Promise<void> {
  await queueEmailSafely({
    template: "wallet.withdrawal-failed",
    dedupeKey: `withdrawal-fail-${input.transactionId}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      amount: money(input.amount),
      reason: input.reason,
    },
  });
}

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

/** Both players get a result email after a bet settles. */
export async function emailBetSettled(betId: string): Promise<void> {
  if (await isPrizeMatch(betId)) return emailDrawMatchResult(betId);
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      id: true,
      amount: true,
      outcome: true,
      playerAId: true,
      playerBId: true,
      game: { select: { name: true } },
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
      platformFeeAmount: true,
    },
  });
  if (!bet || !bet.playerB) return;

  const stake = new Decimal(bet.amount);
  const fee = new Decimal(bet.platformFeeAmount ?? 0);
  // The winner receives the pot less the platform fee; a draw returns stakes.
  const winnings = stake.mul(2).sub(fee).sub(stake);

  for (const side of ["A", "B"] as const) {
    const me = side === "A" ? bet.playerA : bet.playerB;
    const them = side === "A" ? bet.playerB : bet.playerA;
    const won =
      (side === "A" && bet.outcome === "PLAYER_A_WIN") ||
      (side === "B" && bet.outcome === "PLAYER_B_WIN");
    const draw = bet.outcome === "DRAW";

    await queueEmailSafely({
      template: "bet.settled",
      dedupeKey: `bet-settled-${bet.id}-${me.id}`,
      userId: me.id,
      payload: {
        name: me.displayName,
        gameName: bet.game.name,
        opponent: them.displayName,
        outcome: won ? "won" : draw ? "draw" : "lost",
        stake: money(stake),
        netResult: won
          ? `+${money(winnings)}`
          : draw
            ? money(stake)
            : `-${money(stake)}`,
        balance: await balanceOf(me.id),
        betId: bet.id,
      },
    });
  }
}

/** Both players get told when a match is voided and their stake refunded. */
export async function emailBetVoided(betId: string, reason: string): Promise<void> {
  if (await isPrizeMatch(betId)) return emailDrawMatchVoided(betId, reason);
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      id: true,
      amount: true,
      game: { select: { name: true } },
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
    },
  });
  if (!bet) return;

  for (const player of [bet.playerA, bet.playerB]) {
    if (!player) continue;
    await queueEmailSafely({
      template: "bet.voided",
      dedupeKey: `bet-voided-${bet.id}-${player.id}`,
      userId: player.id,
      payload: {
        name: player.displayName,
        gameName: bet.game.name,
        stake: money(bet.amount),
        reason,
        betId: bet.id,
      },
    });
  }
}

export async function emailDisputeFiled(betId: string, filedByUserId: string): Promise<void> {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      id: true,
      game: { select: { name: true } },
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
    },
  });
  if (!bet) return;

  for (const player of [bet.playerA, bet.playerB]) {
    if (!player) continue;
    await queueEmailSafely({
      template: "bet.dispute-filed",
      dedupeKey: `dispute-filed-${bet.id}-${player.id}`,
      userId: player.id,
      payload: {
        name: player.displayName,
        gameName: bet.game.name,
        betId: bet.id,
        byOpponent: player.id !== filedByUserId,
      },
    });
  }
}

export async function emailDisputeResolved(betId: string, outcome: string): Promise<void> {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      id: true,
      game: { select: { name: true } },
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
    },
  });
  if (!bet) return;

  for (const player of [bet.playerA, bet.playerB]) {
    if (!player) continue;
    await queueEmailSafely({
      template: "bet.dispute-resolved",
      dedupeKey: `dispute-resolved-${bet.id}-${player.id}`,
      userId: player.id,
      payload: {
        name: player.displayName,
        gameName: bet.game.name,
        outcome,
        betId: bet.id,
      },
    });
  }
}

/** Players get the referee's call plus the deadline to dispute it. */
export async function emailRefereeDecision(input: {
  betId: string;
  decision: string;
  disputeDeadline: Date;
}): Promise<void> {
  const bet = await prisma.bet.findUnique({
    where: { id: input.betId },
    select: {
      id: true,
      game: { select: { name: true } },
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
    },
  });
  if (!bet) return;

  const decisionText = (player: string, opponent: string) =>
    input.decision === "DRAW"
      ? "Draw"
      : input.decision === "PLAYER_A_WIN"
        ? `${bet.playerA.displayName} won`
        : `${bet.playerB?.displayName ?? opponent} won`;

  for (const player of [bet.playerA, bet.playerB]) {
    if (!player) continue;
    await queueEmailSafely({
      template: "bet.referee-decision",
      dedupeKey: `referee-decision-${bet.id}-${player.id}`,
      userId: player.id,
      payload: {
        name: player.displayName,
        gameName: bet.game.name,
        decision: decisionText(player.displayName, player.displayName),
        disputeDeadline: when(input.disputeDeadline),
        betId: bet.id,
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Referees
// ---------------------------------------------------------------------------

export async function emailRefereeApplicationReceived(userId: string, profileId: string): Promise<void> {
  await queueEmailSafely({
    template: "referee.application-received",
    dedupeKey: `referee-applied-${profileId}`,
    userId,
    payload: { name: await nameOf(userId) },
  });
}

export async function emailRefereeApplicationDecided(input: {
  userId: string;
  profileId: string;
  status: "approved" | "rejected" | "suspended";
  notes?: string | null;
}): Promise<void> {
  await queueEmailSafely({
    template: "referee.application-decided",
    dedupeKey: `referee-${input.status}-${input.profileId}-${Math.floor(Date.now() / 1000)}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      status: input.status,
      notes: input.notes ?? null,
    },
  });
}

export async function emailRefereeFeePaid(input: {
  userId: string;
  assignmentId: string;
  amount: Money;
  gameName: string;
}): Promise<void> {
  await queueEmailSafely({
    template: "referee.fee-paid",
    dedupeKey: `referee-fee-${input.assignmentId}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      amount: money(input.amount),
      gameName: input.gameName,
      balance: await balanceOf(input.userId),
    },
  });
}

/**
 * Backup for the in-app alert when a match needs a referee: emails every
 * approved, available referee qualified for that game. Optional, so referees
 * who have turned match emails off are skipped by queueEmail.
 */
export async function emailRefereesMatchAvailable(betId: string): Promise<void> {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      gameId: true,
      amount: true,
      platformFeePercent: true,
      playerAId: true,
      playerBId: true,
      game: { select: { name: true } },
      playerA: { select: { displayName: true } },
      playerB: { select: { displayName: true } },
      refereeAssignment: { select: { id: true, rewardPercent: true } },
    },
  });
  if (!bet?.refereeAssignment) return;

  // The referee earns a share of the platform fee, not of the players' pot.
  const reward = new Decimal(bet.amount)
    .mul(2)
    .mul(bet.platformFeePercent)
    .mul(bet.refereeAssignment.rewardPercent)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const candidates = await prisma.refereeProfile.findMany({
    where: {
      status: "APPROVED",
      isAvailable: true,
      qualifications: { some: { gameId: bet.gameId } },
      userId: { notIn: [bet.playerAId, bet.playerBId].filter(Boolean) as string[] },
      user: { kycStatus: "VERIFIED" },
    },
    select: { userId: true, user: { select: { displayName: true } } },
    take: 50,
  });

  const players = `${bet.playerA.displayName} vs ${bet.playerB?.displayName ?? "an opponent"}`;

  for (const candidate of candidates) {
    await queueEmailSafely({
      template: "referee.match-available",
      dedupeKey: `referee-available-${bet.refereeAssignment.id}-${candidate.userId}`,
      userId: candidate.userId,
      payload: {
        name: candidate.user.displayName,
        gameName: bet.game.name,
        players,
        reward: money(reward),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Responsible play
// ---------------------------------------------------------------------------

export async function emailDepositLimitChanged(input: {
  userId: string;
  limitId: string;
  period: string;
  amount: Money;
  effectiveAt?: Date | null;
}): Promise<void> {
  await queueEmailSafely({
    template: "responsible.deposit-limit-changed",
    dedupeKey: `deposit-limit-${input.limitId}-${Math.floor(Date.now() / 1000)}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      period: input.period,
      amount: money(input.amount),
      effectiveAt: input.effectiveAt ? when(input.effectiveAt) : null,
    },
  });
}

export async function emailBreakStarted(input: {
  userId: string;
  breakId: string;
  kind: string;
  endsAt: Date | null;
}): Promise<void> {
  await queueEmailSafely({
    template: "responsible.break-started",
    dedupeKey: `break-started-${input.breakId}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      kind: input.kind.replace(/_/g, " "),
      endsAt: input.endsAt ? when(input.endsAt) : null,
    },
  });
}

export async function emailBreakEnded(input: {
  userId: string;
  breakId: string;
  kind: string;
}): Promise<void> {
  await queueEmailSafely({
    template: "responsible.break-ended",
    dedupeKey: `break-ended-${input.breakId}`,
    userId: input.userId,
    payload: { name: await nameOf(input.userId), kind: input.kind.replace(/_/g, " ") },
  });
}

// ---------------------------------------------------------------------------
// Other
// ---------------------------------------------------------------------------

export async function emailKickConnectionChanged(input: {
  userId: string;
  channel: string;
  connected: boolean;
}): Promise<void> {
  await queueEmailSafely({
    template: "kick.connection-changed",
    dedupeKey: `kick-${input.connected ? "on" : "off"}-${input.userId}-${Math.floor(Date.now() / 1000)}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      channel: input.channel,
      connected: input.connected,
    },
  });
}

/** Ops alerts to EMAIL_ADMIN (in production, the staff inbox if unset). */
export async function emailAdminAlert(input: {
  key: string;
  title: string;
  detail: string;
  url?: string | null;
}): Promise<void> {
  const to =
    process.env.EMAIL_ADMIN ?? (process.env.NODE_ENV === "production" ? STAFF_INBOX : undefined);
  if (!to) return;
  await queueEmailSafely({
    template: "admin.alert",
    dedupeKey: `admin-${input.key}`,
    toEmail: to,
    payload: { title: input.title, detail: input.detail, url: input.url ?? null },
  });
}

// ---------------------------------------------------------------------------
// Sign-up alerts: staff hear about each new beta-list sign-up and account
// ---------------------------------------------------------------------------

/** Who gets sign-up alerts in production when EMAIL_SIGNUP_ALERTS is unset. */
const SIGNUP_ALERT_DEFAULT = ["william.mays@playstake.org", "charles.gordon@playstake.org"];

/**
 * EMAIL_SIGNUP_ALERTS is a comma-separated list; set it to "" to turn the
 * alerts off. Unset, production uses SIGNUP_ALERT_DEFAULT and anywhere else
 * sends nothing, so local sign-ups and tests never email staff.
 */
export function signupAlertRecipients(): string[] {
  const configured = process.env.EMAIL_SIGNUP_ALERTS;
  if (configured === undefined) {
    return process.env.NODE_ENV === "production" ? SIGNUP_ALERT_DEFAULT : [];
  }
  return configured
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
}

/**
 * One alert per recipient. `key` names the sign-up, so a retried or repeated
 * request never alerts twice. Never throws: the sign-up is already saved.
 */
async function emailSignupAlert(input: {
  key: string;
  title: string;
  detail: string;
  url: string;
}): Promise<void> {
  for (const to of signupAlertRecipients()) {
    await queueEmailSafely({
      template: "admin.alert",
      dedupeKey: `signup-alert-${input.key}-${to.toLowerCase()}`,
      toEmail: to,
      payload: { title: input.title, detail: input.detail, url: input.url },
    });
  }
}

export async function emailBetaSignupAlert(signup: {
  id: string;
  email: string;
  name: string | null;
  playerType: string;
  game: string | null;
  source: string | null;
  campaign: string | null;
}): Promise<void> {
  const from = [signup.source, signup.campaign].filter(Boolean).join(" / ");
  await emailSignupAlert({
    key: `beta-${signup.id}`,
    title: `New beta sign-up: ${signup.name ?? signup.email}`,
    detail: [
      signup.email,
      signup.playerType,
      signup.game ? `plays ${signup.game}` : "no game given",
      from ? `came from ${from}` : "no campaign source",
    ].join(" · "),
    url: appUrl("/admin/beta-signups"),
  });
}

export async function emailRegistrationAlert(user: {
  id: string;
  email: string;
  displayName: string;
  method: "email" | "Google";
}): Promise<void> {
  await emailSignupAlert({
    key: `user-${user.id}`,
    title: `New account: ${user.displayName}`,
    detail: `${user.email} · signed up with ${user.method}`,
    url: appUrl(`/admin/users/${user.id}`),
  });
}

export { queueEmail };

// ---------------------------------------------------------------------------
// Weekly prize draw
// ---------------------------------------------------------------------------

const GAME_CHOICE_LABEL: Record<DrawGameChoice, string> = {
  EA_SPORTS_FC_27: STREAM_GAME_CATALOGUE["ea-sports-fc-27"].name,
  TEKKEN_8: STREAM_GAME_CATALOGUE["tekken-8"].name,
  EITHER: `${STREAM_GAME_CATALOGUE["ea-sports-fc-27"].name} or ${STREAM_GAME_CATALOGUE["tekken-8"].name}`,
};

function gameName(gameType: string): string {
  return isStreamGameType(gameType) ? STREAM_GAME_CATALOGUE[gameType].name : gameType;
}

/** Prize matches (weekly draw or admin-made): PlayStake funded, nobody staked. */
async function isPrizeMatch(betId: string): Promise<boolean> {
  const bet = await prisma.bet.findUnique({ where: { id: betId }, select: { fundingSource: true } });
  return bet?.fundingSource === BetFundingSource.PLATFORM;
}

/** Confirms a free entry to the weekly draw. */
export async function emailDrawEntered(entryId: string): Promise<void> {
  const entry = await prisma.drawEntry.findUnique({
    where: { id: entryId },
    select: {
      userId: true,
      gameChoice: true,
      user: { select: { displayName: true } },
      draw: { select: { closesAt: true, prizeAmount: true, gamesPerMatch: true } },
    },
  });
  if (!entry) return;
  await queueEmailSafely({
    template: "draw.entered",
    dedupeKey: `draw-entered-${entryId}`,
    userId: entry.userId,
    payload: {
      name: entry.user.displayName,
      game: GAME_CHOICE_LABEL[entry.gameChoice],
      closesAt: formatLondonDateTime(entry.draw.closesAt),
      prize: money(entry.draw.prizeAmount),
      games: entry.draw.gamesPerMatch,
    },
  });
}

/** Both players learn who they play, the game, the prize and the deadline. */
export async function emailDrawMatchDrawn(drawMatchId: string): Promise<void> {
  const match = await prisma.drawMatch.findUnique({
    where: { id: drawMatchId },
    select: {
      id: true,
      source: true,
      gameType: true,
      gamesPerMatch: true,
      prizeAmount: true,
      playBy: true,
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
    },
  });
  if (!match) return;
  for (const [me, them] of [
    [match.playerA, match.playerB],
    [match.playerB, match.playerA],
  ] as const) {
    await queueEmailSafely({
      template: "draw.match-drawn",
      dedupeKey: `draw-drawn-${match.id}-${me.id}`,
      userId: me.id,
      payload: {
        name: me.displayName,
        opponent: them.displayName,
        game: gameName(match.gameType),
        games: match.gamesPerMatch,
        prize: money(match.prizeAmount),
        playBy: formatLondonDateTime(match.playBy),
        picked: match.source === "ADMIN",
        payoutsEnabled: PAYOUTS_ENABLED,
      },
    });
  }
}

/** Left unpaired, or the draw was cancelled: the entry moves to next week. */
export async function emailDrawCarriedOver(input: {
  userId: string;
  fromDrawId: string;
  reason: "unpaired" | "cancelled";
  nextClosesAt: Date;
}): Promise<void> {
  await queueEmailSafely({
    template: "draw.carried-over",
    dedupeKey: `draw-carried-${input.fromDrawId}-${input.userId}`,
    userId: input.userId,
    payload: {
      name: await nameOf(input.userId),
      reason: input.reason,
      closesAt: formatLondonDateTime(input.nextClosesAt),
    },
  });
}

/**
 * Staff referee every prize match. Each active admin is told the moment one
 * starts, so it's claimed inside DRAW_CONFIG.refereeClaimWindowMs.
 */
/**
 * An admin.alert to every active admin with a verified email, one email each
 * (deduplicated per admin by key). If there are no such admins it goes to the
 * staff inbox instead, so an alert is never silently dropped.
 */
export async function emailEveryAdmin(input: {
  key: string;
  title: string;
  detail: string;
  url?: string | null;
  lines?: string[];
  facts?: Array<{ label: string; value: string }>;
}): Promise<number> {
  const admins = await prisma.user.findMany({
    where: {
      role: UserRole.ADMIN,
      accountStatus: AccountStatus.ACTIVE,
      emailVerified: true,
      deletedAt: null,
    },
    select: { id: true, email: true },
  });
  if (admins.length === 0) {
    await emailAdminAlert({ key: input.key, title: input.title, detail: input.detail, url: input.url });
    return 0;
  }
  for (const admin of admins) {
    await queueEmailSafely({
      template: "admin.alert",
      dedupeKey: `${input.key}-${admin.id}`,
      toEmail: admin.email,
      payload: {
        title: input.title,
        detail: input.detail,
        url: input.url ?? null,
        ...(input.lines?.length ? { lines: input.lines } : {}),
        ...(input.facts?.length ? { facts: input.facts } : {}),
      },
    });
  }
  return admins.length;
}

async function displayNameOf(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
  return user?.displayName ?? null;
}

const claimWindowMinutes = () => Math.round(DRAW_CONFIG.refereeClaimWindowMs / 60_000);

export async function emailDrawMatchStartedToStaff(betId: string): Promise<void> {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      id: true,
      gameMetadata: true,
      game: { select: { name: true } },
      playerA: { select: { displayName: true } },
      playerB: { select: { displayName: true } },
    },
  });
  if (!bet) return;
  const meta = (bet.gameMetadata ?? {}) as { gamesPerMatch?: number; prizeAmount?: string };
  await emailEveryAdmin({
    key: `draw-start-${bet.id}`,
    title: `Prize match started: ${bet.playerA.displayName} vs ${bet.playerB?.displayName ?? "?"}`,
    detail: `${bet.game.name}, ${meta.gamesPerMatch ?? "?"} games, ${meta.prizeAmount ? money(meta.prizeAmount) : "?"} prize. Both players are live now. Claim it in the Referee Hub within ${claimWindowMinutes()} minutes, or it's voided and they have to start again.`,
    url: appUrl("/referee"),
  });
}

/** An admin made a prize match by hand: every admin hears about it. */
export async function emailDrawMatchCreatedToStaff(drawMatchId: string): Promise<void> {
  const match = await prisma.drawMatch.findUnique({
    where: { id: drawMatchId },
    select: {
      id: true,
      gameType: true,
      gamesPerMatch: true,
      prizeAmount: true,
      playBy: true,
      playerA: { select: { displayName: true } },
      playerB: { select: { displayName: true } },
      createdById: true,
    },
  });
  if (!match) return;
  const creator = await displayNameOf(match.createdById);
  await emailEveryAdmin({
    key: `draw-created-${match.id}`,
    title: `Prize match created: ${match.playerA.displayName} vs ${match.playerB.displayName}`,
    detail: `${creator ?? "An admin"} created a ${money(match.prizeAmount)} prize match: ${gameName(match.gameType)}, ${match.gamesPerMatch} games, to be played by ${formatLondonDateTime(match.playBy)} (UK time). When both players are live and start it, every admin is emailed and has ${claimWindowMinutes()} minutes to claim it as referee.`,
    url: appUrl("/admin/draws"),
  });
}

/**
 * Sent when a draw runs (Sunday at close, or early by an admin): entries,
 * the matches it created, who was carried over and why, or that it was
 * cancelled. One email per admin per draw.
 */
export async function emailDrawRunSummaryToStaff(drawId: string): Promise<void> {
  const draw = await prisma.weeklyDraw.findUnique({
    where: { id: drawId },
    select: {
      id: true,
      status: true,
      weekStart: true,
      closesAt: true,
      drawnAt: true,
      runBy: true,
      drawLog: true,
      prizeAmount: true,
      maxMatches: true,
      runByUserId: true,
      _count: { select: { entries: true } },
      matches: {
        orderBy: { createdAt: "asc" },
        select: {
          gameType: true,
          playBy: true,
          playerA: { select: { displayName: true } },
          playerB: { select: { displayName: true } },
        },
      },
    },
  });
  if (!draw || (draw.status !== "DRAWN" && draw.status !== "CANCELLED")) return;
  const log = (draw.drawLog ?? {}) as { notDrawn?: string[]; excluded?: unknown[]; capped?: boolean };
  const carried = await prisma.drawEntry.findMany({
    where: { carriedFromDrawId: draw.id },
    select: { user: { select: { displayName: true } } },
    orderBy: { createdAt: "asc" },
  });
  const cancelled = draw.status === "CANCELLED";
  const entries = draw._count.entries;
  const matches = draw.matches.length;
  const week = formatLondonDay(draw.weekStart);
  const runBy =
    draw.runBy === "admin" ? `early, by ${(await displayNameOf(draw.runByUserId)) ?? "an admin"}` : "automatically at close";

  const lines: string[] = [];
  if (cancelled) {
    lines.push(
      `Cancelled: fewer than two eligible entries. Every entry has moved to next week's draw with a guaranteed place. No prize was paid and the prize doesn't grow.`,
    );
  } else {
    for (const m of draw.matches) {
      lines.push(
        `${m.playerA.displayName} vs ${m.playerB.displayName}: ${gameName(m.gameType)}, play by ${formatLondonDateTime(m.playBy)}.`,
      );
    }
  }
  if (carried.length > 0) {
    lines.push(
      `Carried to next week with a guaranteed place${cancelled ? "" : " (no opponent)"}: ${carried.map((c) => c.user.displayName).join(", ")}.`,
    );
  }
  if ((log.notDrawn?.length ?? 0) > 0) {
    lines.push(
      `${log.notDrawn!.length} ${log.notDrawn!.length === 1 ? "entry wasn't" : "entries weren't"} reached before the ${draw.maxMatches}-match cap and ${log.notDrawn!.length === 1 ? "isn't" : "aren't"} carried over.`,
    );
  }

  await emailEveryAdmin({
    key: `draw-summary-${draw.id}`,
    title: cancelled
      ? `Weekly draw cancelled (week of ${week})`
      : `Weekly draw run: ${matches} ${matches === 1 ? "match" : "matches"} (week of ${week})`,
    detail: `The draw for the week of ${week} ran ${runBy}${draw.drawnAt ? `, ${formatLondonDateTime(draw.drawnAt)} UK time` : ""}.`,
    facts: [
      { label: "Entries", value: String(entries) },
      { label: "Matches created", value: String(matches) },
      { label: "Carried over", value: String(carried.length) },
      { label: "Not eligible", value: String(log.excluded?.length ?? 0) },
      { label: "Prize money committed", value: money(new Decimal(draw.prizeAmount).mul(matches)) },
    ],
    lines,
    url: appUrl("/admin/draws"),
  });
}

/** A scheduled draw couldn't run because an eligibility check was unavailable. */
export async function emailDrawDeferredToStaff(drawId: string, reason: string): Promise<void> {
  const draw = await prisma.weeklyDraw.findUnique({ where: { id: drawId }, select: { id: true, weekStart: true } });
  if (!draw) return;
  await emailEveryAdmin({
    key: `draw-deferred-${draw.id}`,
    title: "Weekly draw delayed",
    detail: `The draw for the week of ${formatLondonDay(draw.weekStart)} couldn't run because an eligibility check was unavailable (${reason}). The worker tries again every minute and the draw runs as soon as the check works. You'll get the summary when it does.`,
    url: appUrl("/admin/draws"),
  });
}

/**
 * The weekly-draw job failed on its last attempt. Deduplicated per hour so a
 * draw that keeps failing every minute sends at most one email an hour.
 */
export async function emailDrawJobFailedToStaff(error: unknown, now: Date = new Date()): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await emailEveryAdmin({
    key: `draw-failed-${now.toISOString().slice(0, 13)}`,
    title: "Weekly draw job failed",
    detail: `The weekly draw worker failed: ${message.slice(0, 500)}`,
    lines: [
      "The worker retries every minute, and a draw that hasn't run stays open until it does, so no entries are lost. Check the worker logs and Sentry, and run the draw from the admin page once the cause is fixed.",
    ],
    url: appUrl("/admin/draws"),
  });
}

async function emailDrawMatchResult(betId: string): Promise<void> {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      id: true,
      amount: true,
      outcome: true,
      game: { select: { name: true } },
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
    },
  });
  if (!bet || !bet.playerB) return;
  const prize = new Decimal(bet.amount).mul(2);
  for (const side of ["A", "B"] as const) {
    const me = side === "A" ? bet.playerA : bet.playerB;
    const them = side === "A" ? bet.playerB : bet.playerA;
    const outcome =
      bet.outcome === "DRAW"
        ? "level"
        : (side === "A") === (bet.outcome === "PLAYER_A_WIN")
          ? "won"
          : "lost";
    await queueEmailSafely({
      template: "draw.match-result",
      dedupeKey: `draw-result-${bet.id}-${me.id}`,
      userId: me.id,
      payload: {
        name: me.displayName,
        opponent: them.displayName,
        game: bet.game.name,
        outcome,
        prize: money(prize),
        received: money(outcome === "won" ? prize : outcome === "level" ? prize.div(2) : 0),
        balance: await balanceOf(me.id),
        betId: bet.id,
        payoutsEnabled: PAYOUTS_ENABLED,
      },
    });
  }
}

async function emailDrawMatchVoided(betId: string, reason: string): Promise<void> {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: {
      id: true,
      gameMetadata: true,
      game: { select: { name: true } },
      playerA: { select: { id: true, displayName: true } },
      playerB: { select: { id: true, displayName: true } },
    },
  });
  if (!bet) return;
  const drawMatchId = (bet.gameMetadata as { drawMatchId?: string } | null)?.drawMatchId;
  const match = drawMatchId
    ? await prisma.drawMatch.findUnique({ where: { id: drawMatchId }, select: { playBy: true } })
    : null;
  const stillOpen = match && match.playBy > new Date();
  for (const player of [bet.playerA, bet.playerB]) {
    if (!player) continue;
    await queueEmailSafely({
      template: "draw.match-voided",
      dedupeKey: `draw-voided-${bet.id}-${player.id}`,
      userId: player.id,
      payload: {
        name: player.displayName,
        game: bet.game.name,
        reason,
        playBy: stillOpen ? formatLondonDateTime(match.playBy) : null,
        betId: bet.id,
      },
    });
  }
}
