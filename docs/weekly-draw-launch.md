# Weekly prize draw: launch runbook

Branch: `feature/weekly-prize-draw`. Last checked against the code on 17 December 2026.

> **Merging to `main` deploys to production.** The Railway services `PlayStake`, `worker` and `recorder` all build from `mayswill3/PlayStake` on `main`. Don't merge until the staging test below has passed and the legal review (`docs/weekly-draw-legal-review.md`) is back.


## 0. The on/off switch

The draw ships **switched off**: `WEEKLY_DRAW_ENABLED = false` in `src/lib/draws/enabled.ts`. While it's off, players can't see or enter it, no draws are created or run, no prize matches can be made, and the site doesn't mention prizes.

To switch it on, after the staging test, the legal review and the GAMSTOP decision:

1. Set `WEEKLY_DRAW_ENABLED` to `true`.
2. Remove the "Draft: not yet reviewed" box from `src/app/weekly-draw/page.tsx`, and make any changes to the terms the solicitor asked for.
3. Delete `tests/unit/draws/draw-off-wording.test.ts` and `tests/integration/weekly-draw-off.test.ts`, which check the off state.
4. Merge and deploy. Entries open straight away for the current week.

On staging, do steps 1 and 3 on the staging branch only. To stop the draw in an emergency, set the switch back to `false` and deploy: matches already being played still finish and pay out.

## 1. What ships

- A free weekly draw at `/weekly-draw`, a homepage card, prize-match cards on the dashboard and Challenges page.
- Admin pages `/admin/draws` and `/admin/draws/new-match`.
- A new BullMQ worker, `weekly-draw`, in the **worker** process (runs every minute).
- Prize matches funded by PlayStake: `PLATFORM_REVENUE` → the bet's escrow, £25 per side, 0% fee.

Settings that are code, not environment variables:

| Setting | Where | Value at launch |
|---|---|---|
| Prize per match | `src/lib/draws/config.ts` `prizeAmountPence` | £50 |
| Games per match | `gamesPerMatch` | 3 |
| Matches per draw (cost cap) | `maxMatchesPerDraw` | 3 (at most £150 a week) |
| Entries close | `entriesClose` | Sunday 20:00 Europe/London |
| Play-by window | `playByDays` | 7 days |
| Admin claim window | `refereeClaimWindowMs` | 30 minutes |
| Withdrawal wording | `src/lib/payouts.ts` `PAYOUTS_ENABLED` | `false`: "withdrawals open once payments are approved" |

Each draw copies the prize, games and cap onto its own row when it's created, so changing config affects the next draw, never one already open.

## 2. Migration

One migration: **`20261217210747_weekly_prize_draw`**.

It's additive: three new tables (`weekly_draws`, `draw_entries`, `draw_matches`), six new enum types, a new column `bets.funding_source` (default `PLAYERS`, so existing bets are unchanged) and a new value `PRIZE_FUNDING` on the `TransactionType` enum. Nothing existing is altered or dropped.

The `web` process runs `prisma migrate deploy` before `next start` (see `Procfile`), so deploying the web service applies it. Check it applied:

```bash
railway logs --service PlayStake --environment staging | grep -i migrat
```

You should see `20261217210747_weekly_prize_draw` applied (or "No pending migrations" on later deploys).

## 3. Environment variables

**No new variables.** The draw relies on these existing ones being right for the environment:

| Variable | Why the draw needs it | Staging note |
|---|---|---|
| `DATABASE_URL`, `REDIS_URL` | Data and the worker queue | Must point at staging's own Postgres and Redis |
| `NEXT_PUBLIC_APP_URL` | Links in every draw email | Set to the staging URL. Compiled in at build time, so **rebuild** after changing it |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | Sending the emails | Without a key, emails stay queued in `email_outbox` with an error |
| `EMAIL_ADMIN` | Fallback inbox if there are no admin users | Optional |
| `KICK_CLIENT_ID`, `KICK_CLIENT_SECRET`, `KICK_WEBHOOK_PUBLIC_KEY` | Connecting Kick, live status | The Kick app must allow the staging OAuth redirect and send webhooks to the staging URL |
| `GAMSTOP_API_KEY`, `GAMSTOP_API_URL`, `GAMSTOP_REQUIRED` | The eligibility check | **Production has neither the key nor `GAMSTOP_REQUIRED`, so GAMSTOP isn't checked there**, though the draw terms say GAMSTOP-registered people can't enter. Decide before launch (see the legal pack) |
| `DIDIT_*` | ID verification for the test accounts | Use Didit's sandbox, or approve test submissions by hand at `/admin/kyc` |

## 4. Deploying to staging

**There's no staging environment yet.** On 17 December 2026 the Railway project `celebrated-strength` had only `production`. Creating one is a decision for you (it costs money and copies production settings). Here's the outline.

1. **Create the environment** from a copy of production:
   ```bash
   railway environment new staging --duplicate production
   ```
2. **Before anything deploys, review every variable** in staging (`railway variables --service PlayStake --environment staging`, the same for `worker`). Replace anything that must not be shared with production:
   - Stripe: test keys.
   - Kick: the staging OAuth app or redirect.
   - `NEXT_PUBLIC_APP_URL`: the staging domain.
   - Didit: sandbox.
   - Sentry: set the environment name to staging.

   Make sure `DATABASE_URL` and `REDIS_URL` resolve to the **staging** Postgres and Redis, not production's. Dashboard edits are staged until you apply them: check with `railway variables` that they landed.
3. **Point the staging services at the branch.** In the Railway dashboard, for staging's `PlayStake` and `worker`, go to Settings → Source and set the branch to `feature/weekly-prize-draw`. Production stays on `main`.
4. **Deploy both services.** The web service applies the migration on start. The worker registers the `weekly-draw` schedule on boot.
   ```bash
   railway redeploy --service PlayStake --environment staging --yes
   railway redeploy --service worker --environment staging --yes
   ```
5. **Check the worker is running the draw.** Its logs should show `weekly_draw_worker_started`. Within a minute, `/admin/draws` shows this week's draw, with next week's created behind it.
6. **Game rows.** FC 27 and Tekken 8 come from migrations (`20261025152620_games_fc27_tekken8`), so a fresh staging database has them after `migrate deploy`. No seed is needed. Don't run `npm run db:seed` against staging: it creates test users.

## 5. Staging test, step by step

You need:
- **Player A** and **Player B**: real accounts with email verified, ID verified (21+, GB address), Match Rules accepted, and a Kick channel each that can go live.
- **Admin**: an account with role ADMIN (set at `/admin/users` by another admin; it's audit-logged). To referee, the admin also needs a Kick channel that can go live.
- **Player C**: a verified account for the refused cases.
- Access to the staging database (Railway → Postgres → Data, or `psql` with the public URL) for the checks below.

Note the starting point:

```sql
SELECT id, balance FROM ledger_accounts WHERE account_type = 'PLATFORM_REVENUE';
```

### 5.1 Refused: logged out

1. In a private window, open `/weekly-draw`. **Expect:** the countdown and the "Sign up" / "Log in" buttons, no entry form.
2. `curl -s -X POST https://<staging>/api/draws/current/enter -H 'content-type: application/json' -d '{"gameChoice":"EITHER"}'`. **Expect:** `401`, `"code":"UNAUTHORIZED"`.

### 5.2 Refused: no Kick

1. As Player C with Kick **not** connected, open `/weekly-draw`. **Expect:** the Kick requirement shows as not met, with a link to Settings, and entry is refused with "Connect your Kick channel in Settings first…" (403 `KICK_REQUIRED`).
2. `/admin/draws` entrants list: Player C is not there.

### 5.3 Refused: under 21

The site only lets 21+ accounts verify, so to test the refusal, change Player C's approved ID record in **staging only**:

```sql
-- STAGING ONLY. Keep the old value to restore afterwards.
SELECT id, date_of_birth FROM kyc_submissions
 WHERE user_id = (SELECT id FROM users WHERE email = '<player C email>') AND status = 'APPROVED';
UPDATE kyc_submissions SET date_of_birth = (CURRENT_DATE - INTERVAL '19 years')::date
 WHERE id = '<that submission id>';
```

Connect Player C's Kick, then try to enter. **Expect:** "PlayStake is only for people aged 21 or over. You can still withdraw your balance." (403 `OUTSIDE_LAUNCH_SCOPE`), and no entry recorded. Restore the date afterwards.

> An account marked verified without an approved ID submission is refused with `IDENTITY_RECORD_MISSING`. Staff can't create one at `/admin/users`, so use real ID submissions for this test.

### 5.4 Enter

1. Player A enters choosing **EA SPORTS FC 27**; Player B enters choosing **Either**.
   **Expect:**
   - Each gets "You're in this week's PlayStake draw" (an optional email: not sent if they've turned optional emails off).
   - `/weekly-draw` shows their entry.
   - Entering again is refused ("You've already entered this week's draw…").
2. `/admin/draws`: 2 entrants, likely cost £50, maximum cost £150 (3 matches).

### 5.5 Run the draw

1. As Admin, on `/admin/draws`, press **Run draw now**, type `RUN` and confirm.
   **Expect:**
   - The page shows 1 match, FC 27, Player A vs Player B, with a play-by date 7 days out.
   - Both players get "You've been drawn" (with the "withdrawals open once payments are approved" line).
   - Every admin gets "**Weekly draw run: 1 match (week of …)**": entries 2, matches 1, carried over 0.
   - The history entry shows a 64-character seed and "Shuffle verified".
2. Running it again: the button is gone, and the API returns 409.

### 5.6 Start, accept, and the void test (the £50 goes back to PlayStake)

1. Players A and B both go live on Kick with the category set to EA SPORTS FC 27.
2. Player A, on the dashboard or `/weekly-draw`, presses **Start** (accepting the Match Rules if asked). Player B presses **Accept** within 2 minutes.
   **Expect:**
   - Every admin gets "**Prize match started: A vs B**", with a 30-minute claim window.
   - Run this check:
     ```sql
     SELECT id, status, amount, funding_source, platform_fee_percent FROM bets
      WHERE funding_source = 'PLATFORM' ORDER BY created_at DESC LIMIT 1;   -- MATCHED, 25.00, PLATFORM, 0
     SELECT type, amount, status FROM transactions WHERE bet_id = '<bet id>';   -- two PRIZE_FUNDING of 25.00
     SELECT balance FROM ledger_accounts WHERE bet_id = '<bet id>' AND account_type = 'ESCROW';   -- 50.00
     SELECT id, balance FROM ledger_accounts WHERE account_type = 'PLATFORM_REVENUE';   -- 50.00 lower than at the start
     ```
   - Neither player's balance changed.
3. **Don't claim it.** Wait 30 minutes; the referee sweep voids it.
   **Expect:**
   - The bet is `VOIDED`.
   - The escrow balance is 0.00.
   - `PLATFORM_REVENUE` is back to its starting balance (two `BET_ESCROW_REFUND` transactions back to `PLATFORM_REVENUE`).
   - Players' balances are unchanged.
   - Both players are emailed that the match was voided and can be restarted before the play-by date.
   - Within a minute the match shows **Start** again (`draw_matches.status` back to `SCHEDULED`, `bet_id` cleared).

### 5.7 Claim, referee and pay the winner

1. Admin: on `/admin/draws`, press **Set up refereeing** (once per admin), then open `/referee` and accept the Referee Code.
2. Players start and accept again (5.6 step 2). Admin gets the start email.
3. In `/referee`, the admin **claims** the prize match within 30 minutes. An ordinary referee doesn't see it.
4. Admin marks **Ready**, goes live on Kick, presses **Start**, watches the 3 games, and records **Player A** as the winner.
5. **Expect:**
   - The bet goes to `RESULT_REPORTED` with a 15-minute dispute window.
   - The settlement worker then settles it: `SETTLED`, outcome player A.
   - Player A's balance goes up by £50.00, Player B's doesn't change, and the escrow ends at 0.00.
   - `PLATFORM_REVENUE` ends £50 lower than at the start: the fee is 0%, so no platform or referee fee is taken.
   - Both players get the result email. The winner's says "Withdrawals open once payments are approved".
   - The draw match is `PLAYED`, and `/weekly-draw` results show "Player A won".
   ```sql
   SELECT u.display_name, la.balance FROM ledger_accounts la JOIN users u ON u.id = la.user_id
    WHERE la.account_type = 'PLAYER_BALANCE' AND u.email IN ('<A email>', '<B email>');
   ```
6. The ledger-audit worker logs no violations for the bet.

### 5.8 Admin-made match

On `/admin/draws/new-match`, create a match between two eligible players. **Expect:**
- Both players are emailed that they've been picked.
- Every admin gets "**Prize match created: … vs …**".
- An audit entry `draw.prize_match_created` is recorded.

Cancel it from `/admin/draws` (audit `draw.match_cancelled`).

## 6. Running the draw by hand

- **Normally nothing to do:** the worker runs each draw within a minute of Sunday 20:00 London time, and every admin gets the summary.
- **Early or by hand:** `/admin/draws` → **Run draw now** → type `RUN`. This is audit-logged as `draw.run` with `early: true` if before close. The API equivalent, with an admin session cookie:
  ```bash
  curl -X POST https://<host>/api/admin/draws/<draw id>/run \
    -H 'content-type: application/json' -H 'cookie: playstake_session=<token>' \
    -d '{"confirm":"RUN"}'
  ```
- **A draw can only run once.** A second run returns 409, and the worker skips it.
- **Delayed:** if a check service (e.g. GAMSTOP) is down at run time, the draw doesn't run. Every admin is emailed "Weekly draw delayed" once, and the worker retries every minute.
- **Failed:** if the job fails on its last attempt, every admin is emailed "Weekly draw job failed" (at most hourly), and the error goes to Sentry. The draw stays open, so no entries are lost. Fix the cause, then run it from the admin page.
- **Fewer than two eligible entries:** the draw is cancelled. Everyone moves to next week with a guaranteed place, and admins get "Weekly draw cancelled".

## 7. What to check in the audit data

**Admin actions** (`/admin/audit-log`, filter action `draw.`):

| Action | When | Details |
|---|---|---|
| `draw.run` | Admin ran a draw | status, early, matches, carriedOver, excluded |
| `draw.prize_match_created` | Admin made a match | players, game, prize, games |
| `draw.match_extended` | Play-by extended | days, previousPlayBy, playBy, previousStatus |
| `draw.match_cancelled` | Match cancelled | previousStatus |
| `draw.staff_referee_profile_created` | Admin set up refereeing | |

Scheduled runs aren't admin actions; their record is the draw row itself.

**Each draw** (`/admin/draws` → History, or `weekly_draws`):
- `random_seed`: 64 hex characters.
- `entrant_order` and `shuffled_order`: entry ids.
- `draw_log`: pairs, leftovers, not drawn, excluded with reasons, whether the cap was hit.
- `run_by` and `run_by_user_id`.

"Shuffle verified" means the page re-ran the shuffle from the seed and got the same order.

**Money**, for each prize match:
```sql
SELECT t.type, t.amount, t.status, t.created_at
  FROM transactions t WHERE t.bet_id = '<bet id>' ORDER BY t.created_at;
SELECT SUM(e.amount) FROM ledger_entries e JOIN transactions t ON t.id = e.transaction_id
 WHERE t.bet_id = '<bet id>';   -- 0: every transfer balances
```
- Two `PRIZE_FUNDING` transactions in.
- Then either the settlement payout (`BET_ESCROW_RELEASE` to the winner, or to both if level) or two `BET_ESCROW_REFUND` back to `PLATFORM_REVENUE`.
- The escrow ends at 0.

**Refereeing:** `referee_audit_events` for the assignment shows the claim, ready, start and decision, by the admin's staff referee profile.

**Emails:**
```sql
SELECT template, to_email, status, dedupe_key, created_at FROM email_outbox
 WHERE template LIKE 'draw.%' OR dedupe_key LIKE 'draw-%' ORDER BY created_at DESC LIMIT 50;
```

## 8. Rolling back

### First choice: roll back the code, keep the schema

The migration only adds things, so the previous code runs fine against the new schema. Revert the merge commit on `main`, or redeploy the previous deployment of `PlayStake` **and** `worker` in Railway.

Before you do, make sure **no prize match has money in escrow**. This must return no rows:

```sql
SELECT id, status FROM bets
 WHERE funding_source = 'PLATFORM' AND status NOT IN ('SETTLED', 'CANCELLED', 'VOIDED');
```

Settle or void any it finds first. The old code doesn't know about PlayStake-funded bets: if it voided one, it would refund the "stakes" to the players, creating money.

If any prize match has ever run, the old code also doesn't know the `PRIZE_FUNDING` transaction type. Reading those transactions (the ledger-audit worker, admin ledger views) will throw until the code is restored. No money moves, but expect errors in those places.

### Full schema rollback

Only do this where **no prize match was ever started**, so no `PRIZE_FUNDING` transactions exist (for example staging, or production before the first match). Roll back the code first, then:

```sql
BEGIN;
-- Must be 0, or stop: the enum value is in use.
SELECT COUNT(*) FROM transactions WHERE type = 'PRIZE_FUNDING';

DROP TABLE "draw_matches";
DROP TABLE "draw_entries";
DROP TABLE "weekly_draws";
ALTER TABLE "bets" DROP COLUMN "funding_source";
DROP TYPE "DrawMatchStatus";
DROP TYPE "DrawMatchSource";
DROP TYPE "DrawGameChoice";
DROP TYPE "DrawEntryType";
DROP TYPE "WeeklyDrawStatus";
DROP TYPE "BetFundingSource";

-- Postgres can't drop one enum value, so rebuild the type without PRIZE_FUNDING.
ALTER TYPE "TransactionType" RENAME TO "TransactionType_old";
CREATE TYPE "TransactionType" AS ENUM ('DEPOSIT', 'WITHDRAWAL', 'BET_ESCROW', 'BET_ESCROW_RELEASE',
  'BET_ESCROW_REFUND', 'PLATFORM_FEE', 'DEVELOPER_SHARE', 'REFEREE_FEE', 'ADJUSTMENT');
ALTER TABLE "transactions" ALTER COLUMN "type" TYPE "TransactionType" USING ("type"::text::"TransactionType");
DROP TYPE "TransactionType_old";
COMMIT;
```

Then tell Prisma the migration is no longer applied, so the next deploy of this branch re-applies it cleanly:

```bash
DATABASE_URL=<that environment's public URL> npx prisma migrate resolve --rolled-back 20261217210747_weekly_prize_draw
```

Rehearse this on staging before you ever need it on production.
