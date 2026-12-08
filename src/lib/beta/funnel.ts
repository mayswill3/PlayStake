// =============================================================================
// PlayStake — Beta funnel numbers
// =============================================================================
// The stages from the social plan: joined the list → sent an account link →
// registered → ID verified → Kick connected → played a match. Beta sign-ups
// and accounts are matched on email address (case-insensitive); there is no
// foreign key, because most people on the list don't have an account yet.
//
// Demo rows on the beta list are always left out.
// =============================================================================

import { Prisma, GamstopStatus } from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { getActiveBreak } from "@/lib/responsible-play/service";

/** A match that actually got going. Cancelled, voided and never-accepted ones don't count. */
const PLAYED_A_MATCH = Prisma.sql`EXISTS (
  SELECT 1 FROM bets x
  WHERE (x.player_a_id = u.id OR x.player_b_id = u.id)
    AND x.status IN ('MATCHED', 'RESULT_REPORTED', 'SETTLED', 'DISPUTED')
)`;

export interface FunnelStages {
  registered: number;
  idVerified: number;
  kickConnected: number;
  played: number;
}

export interface SourceFunnelRow extends FunnelStages {
  /** utm_source of the link they came by; null when there wasn't one. */
  source: string | null;
  signups: number;
  invited: number;
  unsubscribed: number;
}

export interface BetaFunnel {
  since: string | null;
  bySource: SourceFunnelRow[];
  /** Players who registered without joining the list first. */
  direct: FunnelStages;
}

/** Funnel by source, for sign-ups (and direct registrations) since `since`. */
export async function getBetaFunnel(since: Date | null): Promise<BetaFunnel> {
  const signupsSince = since ? Prisma.sql`AND b.created_at >= ${since}` : Prisma.empty;
  const usersSince = since ? Prisma.sql`AND u.created_at >= ${since}` : Prisma.empty;

  const bySource = await prisma.$queryRaw<SourceFunnelRow[]>`
    SELECT b.source,
      COUNT(*)::int AS signups,
      COUNT(b.invited_at)::int AS invited,
      COUNT(b.unsubscribed_at)::int AS unsubscribed,
      COUNT(u.id)::int AS registered,
      COUNT(u.id) FILTER (WHERE u.kyc_status = 'VERIFIED')::int AS "idVerified",
      COUNT(k.id)::int AS "kickConnected",
      COUNT(u.id) FILTER (WHERE ${PLAYED_A_MATCH})::int AS played
    FROM beta_signups b
    LEFT JOIN users u ON lower(u.email) = lower(b.email)
    LEFT JOIN kick_accounts k ON k.user_id = u.id
    WHERE b.is_demo = false ${signupsSince}
    GROUP BY b.source
    ORDER BY signups DESC, b.source ASC NULLS LAST
  `;

  const [direct] = await prisma.$queryRaw<FunnelStages[]>`
    SELECT COUNT(*)::int AS registered,
      COUNT(*) FILTER (WHERE u.kyc_status = 'VERIFIED')::int AS "idVerified",
      COUNT(k.id)::int AS "kickConnected",
      COUNT(*) FILTER (WHERE ${PLAYED_A_MATCH})::int AS played
    FROM users u
    LEFT JOIN kick_accounts k ON k.user_id = u.id
    WHERE u.role = 'PLAYER' ${usersSince}
      AND NOT EXISTS (
        SELECT 1 FROM beta_signups b WHERE lower(b.email) = lower(u.email) AND b.is_demo = false
      )
  `;

  return { since: since?.toISOString() ?? null, bySource, direct };
}

export interface ReadyPlayer {
  id: string;
  displayName: string;
  username: string | null;
  kickChannel: string | null;
  isLive: boolean;
  declaredGame: string | null;
  /** The game they picked on the beta form, if they joined the list. */
  gameInterest: string | null;
  source: string | null;
  registeredAt: Date;
  kickConnectedAt: Date;
}

/** How many to show; the oldest are first, so these are the ones to act on. */
const READY_LIST_SHOWN = 100;
/** Upper bound on rows checked, to keep the page cheap if the backlog grows. */
const READY_LIST_SCAN = 1000;

export interface ReadyForFirstMatch {
  /** Everyone waiting (up to the scan bound), not just those shown. */
  total: number;
  players: ReadyPlayer[];
}

/**
 * Players who could play now but haven't yet: ID verified, Kick connected,
 * no match that got going. Longest waiting first, so ops can pair them with a
 * friendly streamer and a referee. Anyone who couldn't play anyway (on a
 * break, self-excluded, on GAMSTOP, restricted) is left out.
 */
export async function getReadyForFirstMatch(): Promise<ReadyForFirstMatch> {
  const rows = await prisma.$queryRaw<(ReadyPlayer & { gamstopStatus: GamstopStatus | null })[]>`
    SELECT u.id,
      u.display_name AS "displayName",
      u.username,
      u.gamstop_status AS "gamstopStatus",
      k.channel_slug AS "kickChannel",
      k.is_live AS "isLive",
      g.name AS "declaredGame",
      b.game AS "gameInterest",
      b.source,
      u.created_at AS "registeredAt",
      k.created_at AS "kickConnectedAt"
    FROM users u
    JOIN kick_accounts k ON k.user_id = u.id
    LEFT JOIN games g ON g.id = k.declared_game_id
    LEFT JOIN beta_signups b ON lower(b.email) = lower(u.email) AND b.is_demo = false
    WHERE u.role = 'PLAYER'
      AND u.deleted_at IS NULL
      AND u.account_status = 'ACTIVE'
      AND u.kyc_status = 'VERIFIED'
      AND NOT ${PLAYED_A_MATCH}
    ORDER BY k.created_at ASC
    LIMIT ${READY_LIST_SCAN}
  `;

  const ready: ReadyPlayer[] = [];
  for (const { gamstopStatus, ...player } of rows) {
    if (gamstopStatus === GamstopStatus.EXCLUDED) continue;
    if (await getActiveBreak(player.id)) continue;
    ready.push(player);
  }
  return { total: ready.length, players: ready.slice(0, READY_LIST_SHOWN) };
}
