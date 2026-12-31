# Free weekly prize draw: pack for legal review

Prepared 17 December 2026 from the code on branch `feature/weekly-prize-draw`. **The feature is not live.** This pack describes what the product does, as built, so a gambling solicitor can advise before launch. It states facts about the product and asks questions; it doesn't reach legal conclusions. The open questions are in section 11.

## 1. Context

- PlayStake is a peer-to-peer platform where players of EA SPORTS FC 27 and Tekken 8 play refereed matches, live on Kick.
- It is in a closed beta. **PlayStake does not hold a gambling licence.** An application to the Gambling Commission is being prepared.
- In the beta, stakes between players use test money; no real-money wagering takes place.
- The weekly draw would be the **first thing on PlayStake that pays out real money**. Prizes are paid by PlayStake from its own funds and added to the winner's PlayStake account balance.
- Withdrawals of real money are not yet open: PlayStake's payment provider hasn't approved it. Until it does, the draw says prizes are "added to your PlayStake balance; withdrawals open once payments are approved". One setting switches this to "withdrawable" when payouts open (section 7).

## 2. The promotion in brief

- Once a week, eligible people enter free, choosing EA SPORTS FC 27, Tekken 8 or Either.
- Entries close every Sunday at 20:00 UK time. The entrants are then shuffled at random and paired, up to 3 pairs a week.
- Each pair has 7 days to play 3 games against each other, live on Kick, with a PlayStake staff member refereeing.
- Whoever wins more games receives £50. If they finish level, each receives £25.
- PlayStake pays at most £150 a week.

**Separately, staff can create a prize match by hand** between two eligible players they choose, outside the random draw, with a prize of £1 to £500 and 1 to 9 games. The same entry-free, PlayStake-funded rules apply, and it's played and refereed the same way. It is audit-logged. See question 6 in section 11.

## 3. How entry works

1. The person needs a PlayStake account, which is free to create, and must be logged in.
2. They must meet the eligibility conditions in section 4. These include identity verification (free to the user) and a connected Kick account (free).
3. On `/weekly-draw`, they choose a game and press **Enter free**. That is the whole entry process: one step, no questions, no payment page.
4. They get a confirmation email, unless they've turned off optional emails. One entry per person per week.

**What entry never requires.** No purchase, stake, deposit or payment of any kind, and no existing balance. This holds both for entering and for playing the match.

**How "free" is enforced in the system, not just stated:**
- The entry record has an entry type that the database only accepts as `FREE`; a database constraint refuses any other value. (The data model names a `PAID` type for possible future use. It can't be stored, and there is no payment step anywhere in the entry flow.)
- When a prize match starts, its prize money is moved from PlayStake's own revenue account into a holding (escrow) account for the match. The system refuses to take a player's money for a PlayStake-funded match, and refuses to fund an ordinary player match from PlayStake's money.
- If a prize match is voided, the money goes back to PlayStake's account, never to the players.

**Future placeholders, not active.** The entry code has comments marking where a skill test, or a payment step, could be added later. Neither exists. Any such change would come back for advice first.

## 4. Eligibility checks

Entry runs PlayStake's standard gate, the same one that sits in front of every deposit and stake, plus one draw-specific condition. In order:

1. **Account status.** Suspended or closed accounts are refused.
2. **Identity verified.** The account's ID verification must be complete (provider: Didit).
3. **21 or over, living in Great Britain.** Taken from the approved ID record: date of birth and an address in England, Scotland or Wales.
4. **GAMSTOP.** Anyone registered with the national self-exclusion scheme is refused. A stale result is re-checked first. *See the gap below.*
5. **Breaks.** No active cool-off, no self-exclusion, and no lapsed self-exclusion the customer hasn't formally returned from.
6. **Kick connected** (draw only). Every match is played live on Kick.

These checks run again **when the draw runs** for every entrant, and **when a match starts** for both players. Anyone who fails isn't drawn, or the match doesn't start. If a check service is unavailable when the draw runs, the draw waits and retries rather than skipping the check.

**An approved ID record is always needed.** Staff can't mark an account verified unless an approved ID record shows the person is 21 or over and lives in Great Britain. If an account is ever marked verified without such a record, it is refused entry, stakes and deposits.

**A gap the solicitor should know about:**
- **GAMSTOP is not checked in production today.** The check only runs when a GAMSTOP API key is configured, and the production environment has none. The draw's terms say people on GAMSTOP can't enter, so before launch either GAMSTOP checking must be switched on, or the terms changed.

## 5. How winners are chosen

There are two stages: a random draw decides **who plays whom**, then the match decides **who wins**.

### 5.1 The draw (chance)

1. When entries close, the entries are put in a fixed order (time of entry, then entry id).
2. Each entrant is checked against section 4. Anyone who fails is excluded, and the reason is recorded.
3. A fresh **32-byte random seed** is created at that moment from the operating system's secure random source.
4. The entrants are shuffled with a standard Fisher–Yates shuffle. Its random numbers come from HMAC-SHA256 keyed by the seed, without modulo bias. Anyone holding the seed and the starting order can re-run the shuffle and get the same result.
5. People carried over from an earlier week go to the front, keeping their shuffled order (see point 8).
6. Going down the list, each person is paired with the earliest person waiting for the same game. "Either" players fill gaps. If two "Either" players are paired, the game is picked with the same seeded generator.
7. Pairing stops at 3 matches.
8. **Odd numbers:** someone reached but left without an opponent goes into next week's draw with a guaranteed place. People not reached because the 3 matches were filled are simply not drawn that week, and get no guarantee.
9. **Fewer than two eligible entries:** the week is cancelled and everyone carries over with a guarantee. The prize doesn't roll over or grow.

### 5.2 The match (skill)

1. Both players go live on Kick with the right game. One presses Start and the other accepts.
2. A PlayStake staff member (an admin with a staff referee profile; ordinary referees can't take these matches) claims the match and watches both streams. The referee must also be live on Kick to start officiating.
3. The players play the set number of games (3 in the draw). The referee records the result.
4. After a 15-minute dispute window the prize is paid: the winner gets the full prize; if it's level, each gets half. PlayStake takes no fee, and pays no referee fee, on prize matches.
5. If no referee claims the match within 30 minutes, or it's otherwise voided, it can be started again before the play-by date. A match not played within 7 days lapses with no prize.

### 5.3 Audit trail

- **Each draw:** seed, starting order, shuffled order, and a log of pairs, carry-overs, people not drawn, exclusions with reasons, and whether the cap was hit. Plus who ran it, when, and whether by schedule or by an admin. The admin page re-runs the shuffle from the seed and shows "Shuffle verified".
- **Admin actions:** running a draw early, creating, extending or cancelling a prize match, and setting up a staff referee profile are each written to an append-only audit log.
- **Refereeing:** every referee step (claim, ready, start, decision) is in an append-only referee audit log.
- **Money:** each movement is a double-entry ledger transaction: PlayStake's revenue account to escrow, then escrow to the winner (or back to PlayStake).
- **Emails:** entry confirmations, draw results, carry-overs and match results are recorded in an outbox.

## 6. Prize funding

| | |
|---|---|
| Prize per match | £50 (£25 each if level). Staff-made matches: £1 to £500 |
| Most prize money per week from the draw | £150 (3 matches) |
| Paid by | PlayStake, from its own revenue account. Nothing from entrants |
| Rollover | None. A cancelled week doesn't increase the next prize |
| Paid to | The winner's PlayStake account balance |
| Withdrawable | Not yet: withdrawals open once the payment provider approves PlayStake (section 7) |

Internally, a prize match uses the same records and escrow as a match between players, marked as **funded by PlayStake**. Each "side" of £25 is put up by PlayStake, and the fee is 0%. Players never put money in.

## 7. Terms as they appear on the page

This is the text of `/weekly-draw`, as built, with withdrawals not yet open. The page shows a warning banner above the terms: **"Draft: not yet reviewed. TODO: these terms need legal review before launch."**

> **Free weekly prize draw**
>
> Enter free. Every Sunday evening we draw pairs of players at random to play 3 games of EA SPORTS FC 27 or Tekken 8 against each other, live on Kick with a PlayStake referee. Whoever wins more of the games takes a £50 prize, paid by PlayStake.
>
> **01 How it works**
> 1. **Enter free during the week.** Pick EA SPORTS FC 27, Tekken 8, or Either if you're happy to play whichever. Entries close every Sunday at 20:00 UK time.
> 2. **The draw runs automatically when entries close.** Entrants are shuffled at random and paired with someone who chose the same game. Players who chose Either fill any gaps. Up to 3 pairs are drawn each week.
> 3. **Both players are emailed.** You'll see your opponent on this page and on your dashboard. You have 7 days to play.
> 4. **Go live and start.** Agree a time, both go live on Kick with the game set, then one of you presses Start and the other accepts. A PlayStake referee watches both streams and records the result.
> 5. **Win more of the 3 games to take the £50.** It's added to your PlayStake balance. Withdrawals open once payments are approved. If you finish level, you each get £25.
>
> **02 Terms**
> - **Who can enter:** you must be 21 or over, live in Great Britain, have verified your ID with PlayStake, and have a Kick channel connected. You can't enter while self-excluded, on GAMSTOP or on a break you've set.
> - **One entry per person per week.** Duplicate or shared accounts are removed from the draw.
> - **No purchase or stake necessary.** Entry is free. You never need to stake, deposit or buy anything to enter or to play your match. PlayStake pays the prize.
> - **Eligibility is checked again** when the draw runs and when your match starts. If you're no longer eligible, your entry or match doesn't go ahead.
> - **Odd numbers:** if you're left without an opponent (an odd number of entries, or nobody else chose your game), you go into next week's draw automatically with a guaranteed place.
> - **Not enough entries:** if fewer than two people enter, that week's draw is cancelled and every entry moves to the next week. The prize doesn't roll over or grow.
> - **Playing:** matches are played under the Match Rules and refereed by PlayStake staff. A match not played within 7 days of the draw lapses with no prize. A voided match can be restarted before the deadline.
> - **The draw is random and auditable.** Each draw uses a fresh 32-byte random seed, recorded with the order of entrants, so the result can be checked afterwards.
> - **Prize:** £50 per match (£25 each if level), added to your PlayStake balance; withdrawals open once payments are approved. PlayStake pays out at most £150 a week.
>
> Gambling can be harmful. You can set limits or take a break at any time: see our safer gambling tools. For free, confidential support, contact GamCare on 0808 8020 133 or visit BeGambleAware. To block yourself from all UK gambling sites, register with GAMSTOP.

When withdrawals open, two sentences change:
- "How it works" point 5 becomes "It goes into your PlayStake balance as real money you can withdraw."
- The Prize term becomes "paid into your PlayStake balance and withdrawable".

The same switch changes the homepage card, the beta notice and the draw emails.

Things the terms don't currently cover, for the solicitor to consider: the promoter's name and address, start date and closing date of the promotion as a whole, how and when winners are notified (it's by email and on the page), what happens to unclaimed or lapsed prizes beyond "no prize", data use, disputes about results, and the staff-made matches in section 2.

## 8. The free entry basis

Our understanding of the position, for the solicitor to test:

- **Nothing is paid to take part.** No purchase, stake, deposit or fee, and no balance is needed, either to enter or to play.
- **PlayStake alone funds the prizes**, from its own money, with a fixed weekly maximum.
- **Taking part does involve things that aren't money paid to PlayStake.** Creating a PlayStake account and verifying ID (free). Having a Kick account (free). To actually play: owning EA SPORTS FC 27 or Tekken 8, a console or PC, and the internet connection and set-up to stream live.
- **The draw only decides who plays whom.** Who wins the prize is decided by playing the match, under rules and a referee.
- **The prize lands in a PlayStake account balance.** Once PlayStake is licensed, that same balance could be used to stake on real-money matches.

## 9. Display names in public results

- **Where:** the "Latest results" section on `/weekly-draw` and on the homepage card. Both are public: anyone can see them without logging in.
- **What:** for each match, the two players' **display names** (chosen by the player), the game, and the outcome ("[name] won", "level", or waiting to be played).
- **What's not shown:** no photos, ages, real names, Kick channel names or links, or amounts per person.
- **Also:**
  - Drawn players see their opponent's display name on their own page and in emails.
  - Every match is streamed live on the two players' own Kick channels, which are public, with a PlayStake staff referee also live on Kick.
  - Entrants can be 21 to 24, so some names shown will belong to people under 25.

## 10. Footer and site-wide wording

**The footer on every page, including `/weekly-draw`** (`src/components/layout/Footer.tsx`):

> Peer-to-peer skill wagering for competitive gamers. Play your game, stake your skill, earn your winnings.
>
> © 2026 PlayStake. All rights reserved. PlayStake does not currently hold a gambling licence. 21+ only.

**The beta notice**, shown across the site and in beta emails, while withdrawals aren't open:

> PlayStake is in a test beta. Stakes use test money, so no real-money wagering takes place yet. The free weekly prize draw is the exception: its prizes are real money, paid by PlayStake into your balance, and withdrawals open once payments are approved.

**Related notices not changed for the draw:**
- The Terms of Service callout says: "During beta testing, balances, deposits and stakes may use test funds and may not be withdrawable."
- The withdraw page says: "Test mode only. No real money is charged or paid out while payment-provider approval is outstanding."

## 11. Open questions

The three we most need answered:

1. **Display names and the under-25 rule.** Public results on `/weekly-draw` and the homepage show the display names of winners and players, and entrants can be 21 to 24. Does showing them breach the advertising rule against featuring people who are, or seem, under 25 in gambling marketing? This covers the results, the homepage card, and the live Kick streams of prize matches. If it does, what would be acceptable: hiding names, initials, showing only 25+ players, or none at all?
2. **Does requiring ID verification and a Kick connection affect the free entry analysis?** And does the practical need to own the game and stream live, or the prize being paid into an account balance usable for future wagering, change whether this counts as a free draw or prize competition rather than a lottery, betting or gaming? Does the random-pairing stage followed by a skill match change the analysis?
3. **Footer licence wording.** Is "PlayStake does not currently hold a gambling licence. 21+ only." adequate while PlayStake runs a real-money prize promotion? Should the tagline "stake your skill, earn your winnings" stay while no real-money wagering is offered?

Also worth asking:

4. **GAMSTOP.** Must GAMSTOP checking be live before launch, given the terms promise it and production doesn't check it today (section 4)?
5. **Prize to balance.** Is crediting the prize to a wagering-account balance, rather than paying it directly, acceptable? Does it make the prize a bonus or incentive to gamble under the advertising or social-responsibility rules? Are the "withdrawals open once payments are approved" wording and the delay acceptable for a real-money prize?
6. **Staff-made prize matches.** Staff can pick two players and set a prize of up to £500 outside the random draw. Does that need its own terms, limits or a different basis?
7. **Terms content.** What's missing (promoter details, dates, notification, data, complaints and disputes, lapsed prizes)? Can PlayStake run this before it's licensed?
8. **Advertising the draw.** Can the homepage card and any marketing of the draw sit alongside messaging about future real-money wagering?

## Appendix: where it lives

| | |
|---|---|
| Rules and limits | `src/lib/draws/config.ts` |
| Withdrawal wording switch | `src/lib/payouts.ts` (`PAYOUTS_ENABLED`) |
| Page and terms | `src/app/weekly-draw/page.tsx` |
| Eligibility | `src/lib/compliance/eligibility.ts`, `src/lib/draws/eligibility.ts` |
| Draw run and audit record | `src/lib/draws/service.ts`, `random.ts`, `pairing.ts` |
| Prize funding | `src/lib/ledger/escrow.ts` (`fundEscrowFromPlatform`) |
| Launch and test runbook | `docs/weekly-draw-launch.md` |
