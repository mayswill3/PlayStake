// =============================================================================
// PlayStake — Email templates
// =============================================================================
// One entry per email. Each takes a JSON-serialisable payload (stored in the
// outbox row) and returns the subject plus the layout content, so the worker
// can render any email from just a template name and its payload.
//
// `essential: true` means the email always sends — security, money and
// responsible-play messages. Everything else respects the user's
// emailNotifications preference, and is never sent to anyone self-excluded,
// on a break, registered with GAMSTOP, or with a restricted account.
//
// `marketing: true` marks promotional email. It additionally needs the
// user's explicit marketing consent. (follow.streamer-live, and
// beta.access-open, which goes to the beta list: people who ticked "Send me
// beta updates" and have no account; its sender filters the list itself.)
// =============================================================================

import { appUrl, renderHtml, renderText, type EmailLayoutInput } from './layout';
import { BETA_MONEY_SENTENCE } from '@/lib/beta-copy';
import { prizeWithdrawalNote } from '@/lib/payouts';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  /** Extra mail headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
}

interface TemplateDefinition<P> {
  essential: boolean;
  marketing?: boolean;
  subject: (payload: P) => string;
  content: (payload: P) => EmailLayoutInput;
  /** The one-click unsubscribe URL (RFC 8058), when the email offers one. */
  oneClickUnsubscribe?: (payload: P) => string | null;
}

/** Payloads are stored as JSON, so every field must survive a round trip. */
type Payloads = {
  // --- Account & security -------------------------------------------------
  'auth.verify-email': { name: string; url: string };
  'auth.password-reset': { name: string; url: string };
  'auth.password-changed': { name: string; changedAt: string };
  'auth.two-factor-changed': { name: string; enabled: boolean };
  // --- Identity verification ---------------------------------------------
  'kyc.submitted': { name: string };
  'kyc.approved': { name: string };
  'kyc.rejected': { name: string; reviewNotes?: string | null };
  // --- Money --------------------------------------------------------------
  'wallet.deposit-succeeded': { name: string; amount: string; balance: string };
  'wallet.deposit-failed': { name: string; amount: string; reason: string };
  'wallet.withdrawal-requested': { name: string; amount: string; balance: string };
  'wallet.withdrawal-paid': { name: string; amount: string };
  'wallet.withdrawal-failed': { name: string; amount: string; reason: string };
  // --- Matches ------------------------------------------------------------
  'bet.settled': {
    name: string;
    gameName: string;
    opponent: string;
    outcome: 'won' | 'lost' | 'draw';
    stake: string;
    netResult: string;
    balance: string;
    betId: string;
  };
  'bet.voided': { name: string; gameName: string; stake: string; reason: string; betId: string };
  'bet.dispute-filed': { name: string; gameName: string; betId: string; byOpponent: boolean };
  'bet.dispute-resolved': { name: string; gameName: string; outcome: string; betId: string };
  'bet.referee-decision': {
    name: string;
    gameName: string;
    decision: string;
    disputeDeadline: string;
    betId: string;
  };
  // --- Referees -----------------------------------------------------------
  'referee.application-received': { name: string };
  'referee.application-decided': {
    name: string;
    status: 'approved' | 'rejected' | 'suspended';
    notes?: string | null;
  };
  'referee.match-available': { name: string; gameName: string; players: string; reward: string };
  'referee.fee-paid': { name: string; amount: string; gameName: string; balance: string };
  // --- Responsible play ---------------------------------------------------
  'responsible.deposit-limit-changed': {
    name: string;
    period: string;
    amount: string;
    effectiveAt?: string | null;
  };
  'responsible.break-started': { name: string; kind: string; endsAt: string | null };
  'responsible.break-ended': { name: string; kind: string };
  // --- Complaints ---------------------------------------------------------
  'complaint.received': { name: string; reference: string; dueBy: string };
  'complaint.update': { name: string; reference: string; message: string };
  'complaint.final-response': {
    name: string;
    reference: string;
    outcome: string;
    response: string;
  };
  // --- Other --------------------------------------------------------------
  'kick.connection-changed': { name: string; channel: string; connected: boolean };
  // --- Beta list and onboarding -------------------------------------------
  /**
   * `next` picks what the email points to: 'register' (the beta is open, make
   * an account), 'open-app' (they already have one), or nothing (no account
   * link: investors and partners, and rows queued before the funnel existed).
   */
  'beta.signup-received': {
    name: string;
    next?: 'register' | 'open-app';
    unsubscribeToken?: string;
  };
  /** To people already on the beta list who haven't made an account. */
  'beta.access-open': { name: string; unsubscribeToken: string };
  /** Registered, but no Kick channel connected yet (sent at most twice). */
  'onboarding.finish-setup': { name: string; needsId: boolean; reminder: 1 | 2 };
  // --- Follows (marketing: needs consent) --------------------------------
  'follow.streamer-live': { name: string; streamerName: string; gameName: string | null; channelSlug: string };
  // --- Admin (to the ops inbox, not players) ------------------------------
  'admin.alert': {
    title: string;
    detail: string;
    url?: string | null;
    /** Extra paragraphs after the detail, e.g. one line per match. */
    lines?: string[];
    facts?: Array<{ label: string; value: string }>;
  };
  // --- Venue tournaments -----------------------------------------------------
  'venue.signed-up': {
    name: string;
    playerName: string;
    tournament: string;
    venue: string;
    address: string;
    startsAt: string;
    path: string;
  };
  // --- Weekly prize draw -----------------------------------------------------
  'draw.entered': { name: string; game: string; closesAt: string; prize: string; games: number };
  'draw.match-drawn': {
    name: string;
    opponent: string;
    game: string;
    games: number;
    prize: string;
    playBy: string;
    /** Picked by an admin rather than by the weekly draw. */
    picked: boolean;
    /** PAYOUTS_ENABLED when queued; absent reads as false (withdrawals not open). */
    payoutsEnabled?: boolean;
  };
  'draw.carried-over': { name: string; reason: 'unpaired' | 'cancelled'; closesAt: string };
  'draw.match-result': {
    name: string;
    opponent: string;
    game: string;
    outcome: 'won' | 'lost' | 'level';
    prize: string;
    received: string;
    balance: string;
    betId: string;
    /** PAYOUTS_ENABLED when queued; absent reads as false (withdrawals not open). */
    payoutsEnabled?: boolean;
  };
  'draw.match-voided': {
    name: string;
    game: string;
    reason: string;
    /** Formatted play-by date, or null when it has passed. */
    playBy: string | null;
    betId: string;
  };
};

export type EmailTemplateName = keyof Payloads;
export type EmailPayload<N extends EmailTemplateName> = Payloads[N];

const bets = (betId: string) => appUrl(`/bets/${betId}`);

/** The page link people click, and the URL mail providers POST to directly. */
export function betaUnsubscribeUrls(token: string): { page: string; oneClick: string } {
  const query = `token=${encodeURIComponent(token)}`;
  return {
    page: appUrl(`/beta/unsubscribe?${query}`),
    oneClick: appUrl(`/api/beta-signup/unsubscribe?${query}`),
  };
}

/** Everything between joining the list and a first match, in order. */
export const BETA_SETUP_STEPS = [
  'Create your account and verify your email.',
  'Verify your ID. You must be 21 or over and live in England, Scotland or Wales.',
  'Connect your Kick channel.',
  'Go live on Kick with your game and take a challenge.',
];

const BETA_WHY_RECEIVED =
  'You received this because this email address was entered on playstake.org. If that was not you, you can ignore this email and we will not contact you again.';
const BETA_ADD_CONTACT = 'To make sure our emails reach you, add support@playstake.org to your contacts.';
const BETA_TEST_MONEY = BETA_MONEY_SENTENCE;

const TEMPLATES: { [N in EmailTemplateName]: TemplateDefinition<Payloads[N]> } = {
  // ---------------------------------------------------------------- account
  'auth.verify-email': {
    essential: true,
    subject: () => 'Verify your PlayStake email',
    content: (p) => ({
      eyebrow: 'Welcome',
      heading: 'Verify your email address',
      name: p.name,
      paragraphs: [
        'Confirm this address to finish setting up your PlayStake account.',
        'This link expires in 24 hours. If you did not create this account, you can ignore this email.',
      ],
      cta: { label: 'Verify email', url: p.url },
    }),
  },
  'auth.password-reset': {
    essential: true,
    subject: () => 'Reset your PlayStake password',
    content: (p) => ({
      eyebrow: 'Security',
      heading: 'Reset your password',
      name: p.name,
      paragraphs: [
        'Use the secure link below to choose a new password.',
        'It expires in one hour and can only be used once. If you did not request it, you can ignore this email — your password will not change.',
      ],
      cta: { label: 'Reset password', url: p.url },
    }),
  },
  'auth.password-changed': {
    essential: true,
    subject: () => 'Your PlayStake password was changed',
    content: (p) => ({
      eyebrow: 'Security',
      heading: 'Your password was changed',
      name: p.name,
      paragraphs: [
        `The password on your PlayStake account was changed on ${p.changedAt}.`,
        'If this was you, no action is needed.',
      ],
      callout: 'If this was not you, reset your password immediately and contact support.',
      cta: { label: 'Reset password', url: appUrl('/forgot-password') },
    }),
  },
  'auth.two-factor-changed': {
    essential: true,
    subject: (p) =>
      p.enabled ? 'Two-factor authentication enabled' : 'Two-factor authentication disabled',
    content: (p) => ({
      eyebrow: 'Security',
      heading: p.enabled
        ? 'Two-factor authentication is on'
        : 'Two-factor authentication is off',
      name: p.name,
      paragraphs: p.enabled
        ? [
            'Your account now asks for a code from your authenticator app at sign-in.',
            'Keep your backup codes somewhere safe — they are the way back in if you lose your device.',
          ]
        : ['Two-factor authentication has been turned off for your account.'],
      callout: p.enabled
        ? undefined
        : 'If this was not you, turn it back on and change your password straight away.',
      cta: { label: 'Open security settings', url: appUrl('/settings') },
    }),
  },
  // -------------------------------------------------------------------- kyc
  'kyc.submitted': {
    essential: true,
    subject: () => 'We have your verification documents',
    content: (p) => ({
      eyebrow: 'Identity check',
      heading: 'Documents received',
      name: p.name,
      paragraphs: [
        'A reviewer will check your documents, usually within one business day.',
        'We will email you as soon as there is a decision. Deposits and withdrawals stay locked until then.',
      ],
      cta: { label: 'View status', url: appUrl('/verification') },
    }),
  },
  'kyc.approved': {
    essential: true,
    subject: () => 'Your PlayStake identity check is approved',
    content: (p) => ({
      eyebrow: 'Identity check',
      heading: 'You are verified',
      name: p.name,
      paragraphs: [
        'Your identity has been verified. Deposits and withdrawals are now unlocked on your account.',
      ],
      cta: { label: 'Go to your wallet', url: appUrl('/wallet') },
    }),
  },
  'kyc.rejected': {
    essential: true,
    subject: () => 'Your PlayStake identity check needs another look',
    content: (p) => ({
      eyebrow: 'Identity check',
      heading: 'We could not verify your documents',
      name: p.name,
      paragraphs: [
        'We could not verify your identity from the documents provided.',
        ...(p.reviewNotes ? [`Reviewer notes: ${p.reviewNotes}`] : []),
        'You can submit new documents at any time — clear photos of the whole document work best.',
      ],
      cta: { label: 'Submit new documents', url: appUrl('/verification') },
    }),
  },
  // ------------------------------------------------------------------ money
  'wallet.deposit-succeeded': {
    essential: true,
    subject: (p) => `Deposit received — ${p.amount}`,
    content: (p) => ({
      eyebrow: 'Deposit',
      heading: 'Your deposit landed',
      name: p.name,
      paragraphs: ['Your funds are available to stake right away.'],
      facts: [
        { label: 'Amount', value: p.amount, accent: true },
        { label: 'New balance', value: p.balance },
      ],
      cta: { label: 'Open your wallet', url: appUrl('/wallet') },
    }),
  },
  'wallet.deposit-failed': {
    essential: true,
    subject: () => 'Your PlayStake deposit did not go through',
    content: (p) => ({
      eyebrow: 'Deposit',
      heading: 'That deposit failed',
      name: p.name,
      paragraphs: [
        `We could not take the ${p.amount} payment.`,
        `Reason given by the payment provider: ${p.reason}`,
        'No money has left your account. You can try again with the same or another payment method.',
      ],
      cta: { label: 'Try again', url: appUrl('/wallet/deposit') },
    }),
  },
  'wallet.withdrawal-requested': {
    essential: true,
    subject: (p) => `Withdrawal requested — ${p.amount}`,
    content: (p) => ({
      eyebrow: 'Withdrawal',
      heading: 'Your withdrawal is on its way',
      name: p.name,
      paragraphs: [
        'We have sent this to your connected payout account. Banks usually take one to three business days.',
      ],
      facts: [
        { label: 'Amount', value: p.amount, accent: true },
        { label: 'Remaining balance', value: p.balance },
      ],
      callout: 'Did not request this? Contact support immediately.',
      cta: { label: 'View transactions', url: appUrl('/wallet/transactions') },
    }),
  },
  'wallet.withdrawal-paid': {
    essential: true,
    subject: (p) => `Withdrawal paid — ${p.amount}`,
    content: (p) => ({
      eyebrow: 'Withdrawal',
      heading: 'Your payout has arrived',
      name: p.name,
      paragraphs: [`${p.amount} has been paid out to your connected account.`],
      cta: { label: 'View transactions', url: appUrl('/wallet/transactions') },
    }),
  },
  'wallet.withdrawal-failed': {
    essential: true,
    subject: () => 'Your PlayStake withdrawal failed',
    content: (p) => ({
      eyebrow: 'Withdrawal',
      heading: 'That withdrawal could not be paid',
      name: p.name,
      paragraphs: [
        `Your payout of ${p.amount} was returned, and the money is back in your PlayStake balance.`,
        `Reason given by the payment provider: ${p.reason}`,
        'Check your payout details are correct, then try again.',
      ],
      cta: { label: 'Check payout details', url: appUrl('/wallet') },
    }),
  },
  // ----------------------------------------------------------------- matches
  'bet.settled': {
    essential: false,
    subject: (p) =>
      p.outcome === 'won'
        ? `You won ${p.netResult} — ${p.gameName}`
        : p.outcome === 'draw'
          ? `Match drawn — ${p.gameName}`
          : `Match settled — ${p.gameName}`,
    content: (p) => ({
      eyebrow: 'Match settled',
      heading:
        p.outcome === 'won'
          ? `You beat ${p.opponent}`
          : p.outcome === 'draw'
            ? `You drew with ${p.opponent}`
            : `${p.opponent} took that one`,
      name: p.name,
      paragraphs: [
        p.outcome === 'won'
          ? 'Your winnings are already in your balance.'
          : p.outcome === 'draw'
            ? 'Both stakes have been returned in full.'
            : 'Your stake has been paid to your opponent.',
      ],
      facts: [
        { label: 'Game', value: p.gameName },
        { label: 'Stake', value: p.stake },
        { label: p.outcome === 'lost' ? 'Result' : 'You received', value: p.netResult, accent: true },
        { label: 'New balance', value: p.balance },
      ],
      cta: { label: 'View match', url: bets(p.betId) },
      optional: true,
    }),
  },
  'bet.voided': {
    essential: true,
    subject: (p) => `Match voided — ${p.stake} refunded`,
    content: (p) => ({
      eyebrow: 'Match voided',
      heading: 'Your stake has been refunded',
      name: p.name,
      paragraphs: [
        `Your ${p.gameName} match was voided, so nobody won or lost.`,
        `Reason: ${p.reason}`,
        `${p.stake} is back in your balance.`,
      ],
      cta: { label: 'View match', url: bets(p.betId) },
    }),
  },
  'bet.dispute-filed': {
    essential: true,
    subject: (p) => `Match disputed — ${p.gameName}`,
    content: (p) => ({
      eyebrow: 'Dispute',
      heading: p.byOpponent ? 'Your opponent disputed the result' : 'Your dispute has been filed',
      name: p.name,
      paragraphs: [
        'Settlement is paused while our team reviews the match. Both stakes stay in escrow until it is resolved.',
        'We will email you as soon as there is a decision.',
      ],
      cta: { label: 'View match', url: bets(p.betId) },
    }),
  },
  'bet.dispute-resolved': {
    essential: true,
    subject: (p) => `Dispute resolved — ${p.gameName}`,
    content: (p) => ({
      eyebrow: 'Dispute',
      heading: 'Your dispute has been resolved',
      name: p.name,
      paragraphs: [`Outcome: ${p.outcome}`, 'Any funds owed have been moved to your balance.'],
      cta: { label: 'View match', url: bets(p.betId) },
    }),
  },
  'bet.referee-decision': {
    essential: true,
    subject: (p) => `Referee result — ${p.gameName}`,
    content: (p) => ({
      eyebrow: 'Referee decision',
      heading: 'The referee has recorded a result',
      name: p.name,
      paragraphs: [`Decision: ${p.decision}`],
      callout: `If you think this is wrong, open a dispute before ${p.disputeDeadline}. After that the result is final and funds are paid out.`,
      cta: { label: 'View match', url: bets(p.betId) },
    }),
  },
  // ---------------------------------------------------------------- referees
  'referee.application-received': {
    essential: true,
    subject: () => 'We have your referee application',
    content: (p) => ({
      eyebrow: 'Referee',
      heading: 'Application received',
      name: p.name,
      paragraphs: [
        'An admin will review your Kick channel, identity check and chosen games.',
        'We will email you with a decision.',
      ],
      cta: { label: 'Open Referee Hub', url: appUrl('/referee') },
    }),
  },
  'referee.application-decided': {
    essential: true,
    subject: (p) =>
      p.status === 'approved'
        ? 'You are approved to referee on PlayStake'
        : p.status === 'suspended'
          ? 'Your PlayStake referee access is suspended'
          : 'Your PlayStake referee application was not approved',
    content: (p) => ({
      eyebrow: 'Referee',
      heading:
        p.status === 'approved'
          ? 'You are an approved referee'
          : p.status === 'suspended'
            ? 'Your referee access is suspended'
            : 'Your application was not approved',
      name: p.name,
      paragraphs:
        p.status === 'approved'
          ? [
              'Set yourself available in the Referee Hub and you can claim matches on the games you picked.',
              'You earn 10% of the platform fee on every match you officiate.',
            ]
          : [
              ...(p.notes ? [`Notes from the reviewer: ${p.notes}`] : []),
              p.status === 'suspended'
                ? 'You cannot claim new matches while your access is suspended.'
                : 'You are welcome to apply again.',
            ],
      cta: { label: 'Open Referee Hub', url: appUrl('/referee') },
    }),
  },
  'referee.match-available': {
    essential: false,
    subject: (p) => `A ${p.gameName} match needs a referee`,
    content: (p) => ({
      eyebrow: 'Referee',
      heading: 'A match is waiting for you',
      name: p.name,
      paragraphs: [
        `${p.players} need an independent referee.`,
        'Matches are claimed first come, first served, and expire if nobody claims them within 10 minutes.',
      ],
      facts: [
        { label: 'Game', value: p.gameName },
        { label: 'Your fee', value: p.reward, accent: true },
      ],
      cta: { label: 'Claim this match', url: appUrl('/referee') },
      optional: true,
    }),
  },
  'referee.fee-paid': {
    essential: true,
    subject: (p) => `You earned ${p.amount} refereeing`,
    content: (p) => ({
      eyebrow: 'Referee',
      heading: 'Your referee fee has been paid',
      name: p.name,
      paragraphs: [`Thanks for officiating the ${p.gameName} match.`],
      facts: [
        { label: 'Fee earned', value: p.amount, accent: true },
        { label: 'New balance', value: p.balance },
      ],
      cta: { label: 'Open your wallet', url: appUrl('/wallet') },
    }),
  },
  // ------------------------------------------------------- responsible play
  'responsible.deposit-limit-changed': {
    essential: true,
    subject: (p) => `Your ${p.period.toLowerCase()} deposit limit is now ${p.amount}`,
    content: (p) => ({
      eyebrow: 'Safer gambling',
      heading: 'Your deposit limit has changed',
      name: p.name,
      paragraphs: [
        p.effectiveAt
          ? `Your ${p.period.toLowerCase()} limit will change to ${p.amount} on ${p.effectiveAt}. Increases take effect after a cooling-off period; decreases apply immediately.`
          : `Your ${p.period.toLowerCase()} deposit limit is now ${p.amount}, effective immediately.`,
      ],
      cta: { label: 'Review your limits', url: appUrl('/responsible-play') },
    }),
  },
  'responsible.break-started': {
    essential: true,
    subject: (p) => `Your ${p.kind.toLowerCase()} has started`,
    content: (p) => ({
      eyebrow: 'Safer gambling',
      heading: `Your ${p.kind.toLowerCase()} is active`,
      name: p.name,
      paragraphs: [
        p.endsAt
          ? `You will not be able to deposit or place bets until ${p.endsAt}.`
          : 'You will not be able to deposit or place bets until you contact support.',
        'Any funds in your balance remain yours and can be withdrawn.',
        'If gambling stops being fun, support is available at gamcare.org.uk or on 0808 8020 133.',
      ],
    }),
  },
  'responsible.break-ended': {
    essential: true,
    subject: (p) =>
      p.kind.toLowerCase() === 'self exclusion'
        ? 'Your PlayStake self-exclusion period has ended'
        : 'Your PlayStake break has ended',
    content: (p) =>
      p.kind.toLowerCase() === 'self exclusion'
        ? {
            eyebrow: 'Safer gambling',
            heading: 'Your self-exclusion period has ended',
            name: p.name,
            paragraphs: [
              'Your account stays closed to gambling. Nothing changes unless you choose to come back.',
              'If you do want to return, you can ask to from Safer gambling in your account. Your account reopens 24 hours after you ask.',
              'If you would rather stay excluded, you can start a new self-exclusion at any time. Free, confidential support is available from GamCare on 0808 8020 133 or at gamcare.org.uk.',
            ],
          }
        : {
            eyebrow: 'Safer gambling',
            heading: 'Your account is active again',
            name: p.name,
            paragraphs: [
              `Your ${p.kind.toLowerCase()} has ended, and you can deposit and play again.`,
              'You can start another break or set deposit limits at any time.',
            ],
            cta: { label: 'Review your settings', url: appUrl('/responsible-play') },
          },
  },
  // -------------------------------------------------------------- complaints
  'complaint.received': {
    essential: true,
    subject: (p) => `We've received your complaint (${p.reference})`,
    content: (p) => ({
      eyebrow: 'Complaints',
      heading: 'Your complaint has been received',
      name: p.name,
      paragraphs: [
        `Your reference is ${p.reference}. Please quote it if you contact us about this complaint.`,
        `We will look into it and send you our final response by ${p.dueBy} at the latest — usually much sooner. If we need more information we will email you.`,
        'If you are not happy with our final response, or we have not sent one within eight weeks, you can take your complaint to IBAS (the Independent Betting Adjudication Service), free of charge, at www.ibas-uk.com.',
      ],
      cta: { label: 'Our complaints procedure', url: appUrl('/complaints') },
    }),
  },
  'complaint.update': {
    essential: true,
    subject: (p) => `An update on your complaint (${p.reference})`,
    content: (p) => ({
      eyebrow: 'Complaints',
      heading: `Update on ${p.reference}`,
      name: p.name,
      paragraphs: [p.message, 'You can reply to this email if you have anything to add.'],
    }),
  },
  'complaint.final-response': {
    essential: true,
    subject: (p) => `Our final response to your complaint (${p.reference})`,
    content: (p) => ({
      eyebrow: 'Complaints',
      heading: 'Our final response',
      name: p.name,
      paragraphs: [
        `Complaint ${p.reference}: ${p.outcome}.`,
        p.response,
        'This is our final response under our complaints procedure. If you are not satisfied with it, you can refer your complaint to IBAS, the Independent Betting Adjudication Service. IBAS is independent of PlayStake and its service is free for you to use. Visit www.ibas-uk.com to start a referral, and please do so within six months of the date of this email.',
      ],
      cta: { label: 'Refer to IBAS', url: 'https://www.ibas-uk.com' },
    }),
  },
  // ------------------------------------------------------------------- other
  'kick.connection-changed': {
    essential: false,
    subject: (p) => (p.connected ? 'Kick channel connected' : 'Kick channel disconnected'),
    content: (p) => ({
      eyebrow: 'Kick',
      heading: p.connected
        ? `${p.channel} is connected`
        : `${p.channel} has been disconnected`,
      name: p.name,
      paragraphs: [
        p.connected
          ? 'Your Kick channel is linked, so you can go live and take challenges.'
          : 'Your Kick channel is no longer linked. You will not receive challenges until you reconnect.',
      ],
      callout: p.connected ? undefined : 'If this was not you, reconnect and change your password.',
      cta: { label: 'Open PlayStake', url: appUrl('/dashboard') },
      optional: true,
    }),
  },
  'follow.streamer-live': {
    essential: false,
    // Promotional: an invitation to watch or challenge. Sent only with
    // marketing consent, and never to anyone on a break, self-excluded, on
    // GAMSTOP or recently flagged for harm (see queueEmail).
    marketing: true,
    subject: (p) => `${p.streamerName} is live on PlayStake`,
    content: (p) => ({
      eyebrow: 'Following',
      heading: `${p.streamerName} is live`,
      name: p.name,
      paragraphs: [
        p.gameName
          ? `${p.streamerName} just went live playing ${p.gameName}.`
          : `${p.streamerName} just went live.`,
        'You get this because you follow them and have news and offers turned on. You can turn these emails off in Settings, or unfollow from their page.',
      ],
      cta: { label: 'Watch now', url: appUrl(`/streams/${p.channelSlug}`) },
    }),
  },
  // Kept plain and transactional (no offers or hype) so mail providers
  // treat it as the confirmation it is, not marketing. It does point to the
  // next step, because the beta is open and that is what they signed up for.
  'beta.signup-received': {
    essential: true,
    subject: () => 'Your PlayStake beta sign-up',
    content: (p) => {
      const unsubscribeUrl = p.unsubscribeToken ? betaUnsubscribeUrls(p.unsubscribeToken).page : undefined;
      if (p.next === 'register') {
        return {
          eyebrow: 'Beta sign-up',
          heading: 'Your sign-up is confirmed',
          name: p.name,
          paragraphs: [
            `Thanks for signing up for the PlayStake beta. The beta is open, so you can create your account now. ${BETA_TEST_MONEY}`,
            'Four steps to your first match:',
          ],
          steps: BETA_SETUP_STEPS,
          cta: { label: 'Create your account', url: appUrl('/register') },
          closing: [BETA_WHY_RECEIVED, BETA_ADD_CONTACT],
          unsubscribeUrl,
        };
      }
      if (p.next === 'open-app') {
        return {
          eyebrow: 'Beta sign-up',
          heading: 'Your sign-up is confirmed',
          name: p.name,
          paragraphs: [
            'Thanks for signing up for the PlayStake beta. You already have a PlayStake account with this email address, so you can sign in and carry on from where you left off.',
          ],
          cta: { label: 'Open PlayStake', url: appUrl('/dashboard') },
          closing: [BETA_WHY_RECEIVED, BETA_ADD_CONTACT],
          unsubscribeUrl,
        };
      }
      return {
        eyebrow: 'Beta sign-up',
        heading: 'Your sign-up is confirmed',
        name: p.name,
        paragraphs: [
          'Thanks for signing up for the PlayStake beta. We will email you at this address when your access is ready.',
          BETA_WHY_RECEIVED,
          BETA_ADD_CONTACT,
        ],
        unsubscribeUrl,
      };
    },
    oneClickUnsubscribe: (p) => (p.unsubscribeToken ? betaUnsubscribeUrls(p.unsubscribeToken).oneClick : null),
  },
  'beta.access-open': {
    essential: false,
    marketing: true,
    subject: () => 'The PlayStake beta is open',
    content: (p) => ({
      eyebrow: 'Beta access',
      heading: 'Your beta access is ready',
      name: p.name,
      paragraphs: [
        `You signed up for the PlayStake beta, and it is now open. Create your account to get started. ${BETA_TEST_MONEY}`,
        'Four steps to your first match:',
      ],
      steps: BETA_SETUP_STEPS,
      cta: { label: 'Create your account', url: appUrl('/register') },
      closing: ['You received this because you asked for PlayStake beta updates on playstake.org.'],
      unsubscribeUrl: betaUnsubscribeUrls(p.unsubscribeToken).page,
    }),
    oneClickUnsubscribe: (p) => betaUnsubscribeUrls(p.unsubscribeToken).oneClick,
  },
  // About finishing their own account setup, so it isn't treated as
  // marketing, but it is optional: it respects the email preference and is
  // never sent to anyone self-excluded, on a break or on GAMSTOP.
  'onboarding.finish-setup': {
    essential: false,
    subject: (p) =>
      p.reminder === 1 ? 'Connect Kick to play your first match' : 'Your PlayStake account is nearly ready',
    content: (p) => ({
      eyebrow: 'Next step',
      heading: p.reminder === 1 ? 'Connect your Kick channel' : 'Your account is nearly ready',
      name: p.name,
      paragraphs: [
        'Every PlayStake match is played live on Kick, so your Kick channel needs to be connected before you can send or take a challenge.',
        "Here's what's left:",
      ],
      steps: [
        ...(p.needsId ? ['Verify your ID.'] : []),
        'Connect your Kick channel.',
        'Go live on Kick with your game and take a challenge.',
      ],
      cta: { label: 'Finish setting up', url: appUrl('/dashboard') },
      closing: ['No Kick account yet? You can make one for free at kick.com, then connect it from your dashboard.'],
      optional: true,
    }),
  },
  'admin.alert': {
    essential: true,
    subject: (p) => `[PlayStake] ${p.title}`,
    content: (p) => ({
      eyebrow: 'Admin',
      heading: p.title,
      paragraphs: [p.detail, ...(p.lines ?? [])],
      ...(p.facts?.length ? { facts: p.facts } : {}),
      ...(p.url ? { cta: { label: 'Open admin', url: p.url } } : {}),
    }),
  },

  // ---------------------------------------------------- venue tournaments
  // Confirms something the person just asked for, and holds their only link
  // for giving up the place. No PlayStake promotion: it goes to people from 18.
  'venue.signed-up': {
    essential: true,
    subject: (p) => `You're in: ${p.tournament} at ${p.venue}`,
    content: (p) => ({
      eyebrow: p.venue,
      heading: "You're in",
      name: p.name,
      paragraphs: [
        `Your place in ${p.tournament} is confirmed. Tell the bar team you're there when you arrive, so you're in the draw.`,
        "The bracket is drawn at random when the tournament starts. Keep the page open on your phone to see who you play and when.",
      ],
      facts: [
        { label: 'Player name', value: p.playerName },
        { label: 'When', value: p.startsAt },
        { label: 'Where', value: p.address ? `${p.venue}, ${p.address}` : p.venue },
      ],
      cta: { label: 'View the tournament', url: appUrl(p.path) },
      closing: ["Can't make it? Open the link above and choose Give up my place, so someone else can play."],
    }),
  },

  // ---------------------------------------------------------- weekly draw
  'draw.entered': {
    essential: false,
    subject: () => "You're in this week's PlayStake draw",
    content: (p) => ({
      eyebrow: 'Weekly draw',
      heading: "You're in",
      name: p.name,
      paragraphs: [
        `Your free entry is confirmed. Entries close ${p.closesAt} (UK time), when the draw pairs players at random.`,
        `If you're drawn, you'll play ${p.games} games against your opponent, live on Kick with a PlayStake referee, for a ${p.prize} prize paid by PlayStake. We'll email you either way.`,
      ],
      facts: [
        { label: 'Game', value: p.game },
        { label: 'Prize', value: p.prize },
      ],
      cta: { label: 'View the draw', url: appUrl('/weekly-draw') },
      closing: ['Entry is free. You never need to stake, deposit or buy anything to enter.'],
      optional: true,
    }),
  },
  'draw.match-drawn': {
    essential: true,
    subject: (p) => (p.picked ? `Prize match: you vs ${p.opponent}` : `You've been drawn: you vs ${p.opponent}`),
    content: (p) => ({
      eyebrow: p.picked ? 'Prize match' : 'Weekly draw',
      heading: `You'll play ${p.opponent}`,
      name: p.name,
      paragraphs: [
        p.picked
          ? `PlayStake has set up a ${p.game} match between you and ${p.opponent} for a ${p.prize} prize paid by PlayStake. You don't stake anything.`
          : `You've been drawn to play ${p.opponent} at ${p.game} for a ${p.prize} prize paid by PlayStake. You don't stake anything.`,
        `Play ${p.games} games. Whoever wins more of them takes the prize; if you finish level, it's split equally.`,
        prizeWithdrawalNote(p.payoutsEnabled === true),
      ],
      steps: [
        `Agree a time with ${p.opponent} before the deadline.`,
        `Both go live on Kick with ${p.game} set as your game.`,
        'One of you presses Start on the weekly draw page or your dashboard, and the other accepts.',
        'A PlayStake referee joins, watches both streams and records the result.',
      ],
      facts: [
        { label: 'Opponent', value: p.opponent },
        { label: 'Game', value: `${p.game}, ${p.games} games` },
        { label: 'Prize', value: p.prize, accent: true },
      ],
      callout: `Play by ${p.playBy} (UK time). After that the match lapses and there's no prize.`,
      cta: { label: 'Open your match', url: appUrl('/weekly-draw') },
    }),
  },
  'draw.carried-over': {
    essential: false,
    subject: () => "You're in next week's draw",
    content: (p) => ({
      eyebrow: 'Weekly draw',
      heading: "You're through to next week",
      name: p.name,
      paragraphs: [
        p.reason === 'cancelled'
          ? "Fewer than two people entered this week, so the draw didn't run. Your entry moves to next week's draw."
          : "You were left without an opponent this week (an odd number of entries, or nobody else for your game), so you have a guaranteed place in next week's draw.",
        `You don't need to enter again. Next week's entries close ${p.closesAt} (UK time).`,
      ],
      cta: { label: 'View the draw', url: appUrl('/weekly-draw') },
      optional: true,
    }),
  },
  'draw.match-result': {
    essential: true,
    subject: (p) =>
      p.outcome === 'won'
        ? `You won the ${p.prize} prize — ${p.game}`
        : p.outcome === 'level'
          ? `Prize match level — ${p.game}`
          : `Prize match result — ${p.game}`,
    content: (p) => ({
      eyebrow: 'Prize match',
      heading:
        p.outcome === 'won'
          ? `You beat ${p.opponent}`
          : p.outcome === 'level'
            ? `You and ${p.opponent} finished level`
            : `${p.opponent} won this one`,
      name: p.name,
      paragraphs: [
        p.outcome === 'won'
          ? 'The prize is in your PlayStake balance.'
          : p.outcome === 'level'
            ? 'The prize was split equally, and your half is in your PlayStake balance.'
            : "You didn't stake anything, so your balance hasn't changed.",
        ...(p.outcome === 'lost'
          ? []
          : [p.payoutsEnabled === true ? 'You can withdraw it whenever you like.' : 'Withdrawals open once payments are approved.']),
      ],
      facts: [
        { label: 'Game', value: p.game },
        { label: 'Prize', value: p.prize },
        { label: 'You received', value: p.received, accent: p.outcome !== 'lost' },
        { label: 'Balance', value: p.balance },
      ],
      cta: { label: 'View match', url: bets(p.betId) },
    }),
  },
  'draw.match-voided': {
    essential: true,
    subject: (p) => `Prize match voided — ${p.game}`,
    content: (p) => ({
      eyebrow: 'Prize match',
      heading: 'Your match was voided',
      name: p.name,
      paragraphs: [
        `Your ${p.game} prize match was voided, so nobody won.`,
        `Reason: ${p.reason}`,
        p.playBy
          ? `Your pairing still stands: go live together and press Start again before ${p.playBy} (UK time).`
          : 'The deadline to play has passed, so the match has lapsed.',
      ],
      cta: { label: 'Open the draw', url: appUrl('/weekly-draw') },
    }),
  },
};

/** Whether a template always sends, regardless of the user's preference. */
export function isEssential(template: EmailTemplateName): boolean {
  return TEMPLATES[template].essential;
}

export function isMarketing(template: EmailTemplateName): boolean {
  return TEMPLATES[template].marketing === true;
}

export function isKnownTemplate(template: string): template is EmailTemplateName {
  return template in TEMPLATES;
}

/** Render a stored outbox row (template name + payload) into a sendable email. */
export function renderEmail<N extends EmailTemplateName>(
  template: N,
  payload: Payloads[N],
): RenderedEmail {
  const definition = TEMPLATES[template] as TemplateDefinition<Payloads[N]>;
  const content = definition.content(payload);
  const oneClick = definition.oneClickUnsubscribe?.(payload);
  return {
    subject: definition.subject(payload),
    html: renderHtml(content),
    text: renderText(content),
    ...(oneClick
      ? {
          headers: {
            'List-Unsubscribe': `<${oneClick}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }
      : {}),
  };
}

export const EMAIL_TEMPLATE_NAMES = Object.keys(TEMPLATES) as EmailTemplateName[];
