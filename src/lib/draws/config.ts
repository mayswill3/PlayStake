// =============================================================================
// PlayStake — Weekly prize draw settings
// =============================================================================
// The one place the draw's rules are set. Nothing in the UI hard-codes these:
// pages read them from here or from the draw row.
//
// Each draw copies prizeAmountPence, gamesPerMatch and maxMatchesPerDraw onto
// its own row when it's created, so changing a value here affects the next
// draw, never one already open or finished.
//
// Times are Europe/London wall-clock times, so they follow BST and GMT: entries
// close at 20:00 on Sunday in London whatever the season.
// =============================================================================

export const DRAW_TIME_ZONE = "Europe/London";

/** ISO weekday numbers: 1 = Monday … 7 = Sunday. */
type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

interface WallClock {
  isoWeekday: IsoWeekday;
  hour: number;
  minute: number;
}

export const DRAW_CONFIG = {
  /** What the winner of a draw match receives, in pence. Must be even. */
  prizeAmountPence: 5000,

  /** Games in each draw match. The player who wins more of them takes the prize. */
  gamesPerMatch: 3,

  /** The draw week starts Monday 00:00 London time… */
  weekStarts: { isoWeekday: 1, hour: 0, minute: 0 } satisfies WallClock,

  /** …and entries close Sunday 20:00 London time, when the draw runs. */
  entriesClose: { isoWeekday: 7, hour: 20, minute: 0 } satisfies WallClock,

  /** Most matches one draw creates: the weekly cost cap is this × the prize (3 × £50 = £150). */
  maxMatchesPerDraw: 3,

  /** A drawn match must be played within this many days of the draw. */
  playByDays: 7,

  /**
   * Who may enter. Being logged in and passing the site's eligibility check
   * (assertEligibleToGamble: 21+, verified ID, GB address, GAMSTOP, cool-offs,
   * self-exclusion, account status) are always required and can't be turned
   * off here. Entry is always free.
   */
  entryRequirements: {
    /** Every draw match is played live on Kick, so entrants need a channel. */
    kickConnected: true,
  },

  /** How long a "Start draw match" request waits for the opponent to accept. */
  startRequestTtlMs: 2 * 60_000,

  /**
   * How long a started draw match waits for an admin to claim it as referee
   * before it's voided (the money goes back to PlayStake and the players can
   * start again). Ordinary matches allow 10 minutes.
   */
  refereeClaimWindowMs: 30 * 60_000,

  /** Bounds for a prize match an admin makes by hand. */
  adminMatch: {
    minPrizePence: 100,
    maxPrizePence: 50_000,
    minGames: 1,
    maxGames: 9,
  },
} as const;

/** The draw's weekly cost if every match is played. */
export function maxWeeklyCostPence(
  prizeAmountPence: number = DRAW_CONFIG.prizeAmountPence,
  maxMatches: number = DRAW_CONFIG.maxMatchesPerDraw,
): number {
  return prizeAmountPence * maxMatches;
}
