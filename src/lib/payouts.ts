// =============================================================================
// PlayStake — Are withdrawals paying out real money yet?
// =============================================================================
// False until the payment provider approves PlayStake. Until then the
// withdraw page says no real money is paid out, so anything describing a
// weekly draw prize must not promise a withdrawal: the prize is added to the
// winner's balance, and withdrawals open once payments are approved.
//
// To switch on: set PAYOUTS_ENABLED to true and deploy (web and worker). The
// draw page, terms, homepage card, beta notice and draw emails all follow.
// The withdraw page has its own notice; change that separately.
// =============================================================================

export const PAYOUTS_ENABLED = false;

/** After "Win more of the games to take the £50." */
export function prizeArrivalSentence(enabled: boolean = PAYOUTS_ENABLED): string {
  return enabled
    ? 'It goes into your PlayStake balance as real money you can withdraw.'
    : "It's added to your PlayStake balance. Withdrawals open once payments are approved.";
}

/** Completes "£50 per match (£25 each if level), …" in the terms. */
export function prizeTermsClause(enabled: boolean = PAYOUTS_ENABLED): string {
  return enabled
    ? 'paid into your PlayStake balance and withdrawable'
    : 'added to your PlayStake balance; withdrawals open once payments are approved';
}

/** A short line for cards and emails. */
export function prizeWithdrawalNote(enabled: boolean = PAYOUTS_ENABLED): string {
  return enabled
    ? 'Prizes are real money you can withdraw.'
    : 'Prizes are added to your balance. Withdrawals open once payments are approved.';
}
