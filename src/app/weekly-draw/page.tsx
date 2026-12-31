import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LegalCallout, LegalPage, LegalSection } from '@/components/legal/LegalPage';
import { DrawPanel } from '@/components/draws/DrawPanel';
import { DRAW_CONFIG, maxWeeklyCostPence } from '@/lib/draws/config';
import { WEEKLY_DRAW_ENABLED } from '@/lib/draws/enabled';
import { createPublicMetadata } from '@/lib/seo';
import { prizeArrivalSentence, prizeTermsClause } from '@/lib/payouts';

const prize = `£${DRAW_CONFIG.prizeAmountPence / 100}`;
const half = `£${DRAW_CONFIG.prizeAmountPence / 200}`;
const games = DRAW_CONFIG.gamesPerMatch;

export const metadata: Metadata = !WEEKLY_DRAW_ENABLED ? {} : createPublicMetadata({
  title: 'Free Weekly Prize Draw',
  description: `Enter free each week. We draw pairs of players to play ${games} games of EA SPORTS FC 27 or Tekken 8, live on Kick with a referee, for a ${prize} prize paid by PlayStake.`,
  path: '/weekly-draw',
});

const toc = [
  { id: 'enter', label: 'Enter' },
  { id: 'results', label: 'Results' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'terms', label: 'Terms' },
];

export default function WeeklyDrawPage() {
  if (!WEEKLY_DRAW_ENABLED) notFound();
  return (
    <LegalPage
      eyebrow="Weekly draw"
      title="Free weekly prize draw"
      summary={`Enter free. Every Sunday evening we draw pairs of players at random to play ${games} games of EA SPORTS FC 27 or Tekken 8 against each other, live on Kick with a PlayStake referee. Whoever wins more of the games takes a ${prize} prize, paid by PlayStake.`}
      lastUpdated="17 December 2026"
      lastUpdatedIso="2026-12-17"
      toc={toc}
      showPolicyLinks={false}
    >
      <DrawPanel />

      <LegalSection id="how-it-works" number="01" title="How it works">
        <ol>
          <li>
            <strong>Enter free during the week.</strong> Pick EA SPORTS FC 27, Tekken 8, or Either if you&apos;re happy
            to play whichever. Entries close every Sunday at 20:00 UK time.
          </li>
          <li>
            <strong>The draw runs automatically when entries close.</strong> Entrants are shuffled at random and paired
            with someone who chose the same game. Players who chose Either fill any gaps. Up to{' '}
            {DRAW_CONFIG.maxMatchesPerDraw} pairs are drawn each week.
          </li>
          <li>
            <strong>Both players are emailed.</strong> You&apos;ll see your opponent on this page and on your dashboard.
            You have {DRAW_CONFIG.playByDays} days to play.
          </li>
          <li>
            <strong>Go live and start.</strong> Agree a time, both go live on Kick with the game set, then one of you
            presses Start and the other accepts. A PlayStake referee watches both streams and records the result.
          </li>
          <li>
            <strong>Win more of the {games} games to take the {prize}.</strong> {prizeArrivalSentence()} If you finish
            level, you each get {half}.
          </li>
        </ol>
      </LegalSection>

      <LegalSection id="terms" number="02" title="Terms">
        <LegalCallout title="Draft: not yet reviewed" tone="warning">
          {/* TODO(legal): have these terms reviewed before launch, including
              whether showing players' display names in the results is
              acceptable under the advertising rules for under-25s. */}
          TODO: these terms need legal review before launch.
        </LegalCallout>
        <ul>
          <li>
            <strong>Who can enter:</strong> you must be 21 or over, live in Great Britain, have verified your ID with
            PlayStake, and have a Kick channel connected. You can&apos;t enter while self-excluded, on GAMSTOP or on a
            break you&apos;ve set.
          </li>
          <li>
            <strong>One entry per person per week.</strong> Duplicate or shared accounts are removed from the draw.
          </li>
          <li>
            <strong>No purchase or stake necessary.</strong> Entry is free. You never need to stake, deposit or buy
            anything to enter or to play your match. PlayStake pays the prize.
          </li>
          <li>
            <strong>Eligibility is checked again</strong> when the draw runs and when your match starts. If you&apos;re
            no longer eligible, your entry or match doesn&apos;t go ahead.
          </li>
          <li>
            <strong>Odd numbers:</strong> if you&apos;re left without an opponent (an odd number of entries, or nobody
            else chose your game), you go into next week&apos;s draw automatically with a guaranteed place.
          </li>
          <li>
            <strong>Not enough entries:</strong> if fewer than two people enter, that week&apos;s draw is cancelled and
            every entry moves to the next week. The prize doesn&apos;t roll over or grow.
          </li>
          <li>
            <strong>Playing:</strong> matches are played under the <Link href="/match-rules">Match Rules</Link> and
            refereed by PlayStake staff. A match not played within {DRAW_CONFIG.playByDays} days of the draw lapses with
            no prize. A voided match can be restarted before the deadline.
          </li>
          <li>
            <strong>The draw is random and auditable.</strong> Each draw uses a fresh 32-byte random seed, recorded with
            the order of entrants, so the result can be checked afterwards.
          </li>
          <li>
            <strong>Prize:</strong> {prize} per match ({half} each if level), {prizeTermsClause()}. PlayStake pays out at
            most £{maxWeeklyCostPence() / 100} a week.
          </li>
        </ul>
        <p>
          Gambling can be harmful. You can set limits or take a break at any time: see our{' '}
          <Link href="/faq#tools">safer gambling tools</Link>. For free, confidential support, contact{' '}
          <a href="https://www.gamcare.org.uk" target="_blank" rel="noreferrer">
            GamCare
          </a>{' '}
          on 0808 8020 133 or visit{' '}
          <a href="https://www.begambleaware.org" target="_blank" rel="noreferrer">
            BeGambleAware
          </a>
          . To block yourself from all UK gambling sites, register with{' '}
          <a href="https://www.gamstop.co.uk" target="_blank" rel="noreferrer">
            GAMSTOP
          </a>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
