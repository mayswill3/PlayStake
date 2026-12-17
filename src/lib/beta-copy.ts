import { PAYOUTS_ENABLED } from './payouts';

/**
 * The beta's money position, worded once so every page and email says the
 * same thing: stakes are test money, but the free weekly draw pays real prizes
 * (PlayStake funds them; entry never costs anything).
 */
export const BETA_MONEY_SENTENCE = `Stakes use test money, so no real-money wagering takes place yet. The free weekly prize draw is the exception: its prizes are real money, paid by PlayStake${
  PAYOUTS_ENABLED ? '' : ' into your balance, and withdrawals open once payments are approved'
}.`;

export const BETA_NOTICE = `PlayStake is in a test beta. ${BETA_MONEY_SENTENCE}`;

export const BETA_NOTICE_SHORT = 'Test beta: stakes use test money. Free weekly draw prizes are real.';
