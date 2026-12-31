import { WEEKLY_DRAW_ENABLED } from './draws/enabled';
import { PAYOUTS_ENABLED } from './payouts';

/**
 * The beta's money position, worded once so every page and email says the
 * same thing. While the weekly draw is off, there is no real money at all.
 * Once it's on: stakes are test money, but the free weekly draw pays real
 * prizes (PlayStake funds them; entry never costs anything).
 */
export const BETA_MONEY_SENTENCE = WEEKLY_DRAW_ENABLED
  ? `Stakes use test money, so no real-money wagering takes place yet. The free weekly prize draw is the exception: its prizes are real money, paid by PlayStake${
      PAYOUTS_ENABLED ? '' : ' into your balance, and withdrawals open once payments are approved'
    }.`
  : 'The beta uses test money only: no real money is involved.';

export const BETA_NOTICE = WEEKLY_DRAW_ENABLED
  ? `PlayStake is in a test beta. ${BETA_MONEY_SENTENCE}`
  : 'PlayStake is in a test beta. No real-money wagering takes place yet.';

export const BETA_NOTICE_SHORT = WEEKLY_DRAW_ENABLED
  ? 'Test beta: stakes use test money. Free weekly draw prizes are real.'
  : 'Test beta only. No real-money wagering.';

/** Added to answers that say the beta uses test money. Empty while the draw is off. */
export const DRAW_EXCEPTION_BETA = WEEKLY_DRAW_ENABLED
  ? ' The free weekly prize draw is the exception: its prizes are real money, paid by PlayStake.'
  : '';

export const DRAW_EXCEPTION_FAQ = WEEKLY_DRAW_ENABLED
  ? ' The free weekly prize draw never takes any money either, but its prizes are real money, paid by PlayStake.'
  : '';
