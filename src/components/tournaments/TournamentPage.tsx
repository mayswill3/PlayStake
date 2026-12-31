'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { formatLondonDateTime } from '@/lib/draws/london-time';
import { champion, columns, matchQueue, scoreLine } from '@/lib/tournaments/live';
import type { TournamentSnapshot } from '@/lib/tournaments/views';
import { Bracket } from './Bracket';
import { send, usePolled } from './useTournament';

interface Me {
  playerId: string;
  token: string;
}

/** Your place, remembered on this phone. The confirmation email's link carries it too. */
function useMe(key: string) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    try {
      const fromLink = window.location.hash.match(/^#me=([0-9a-f-]{36})\.([0-9a-f]{48})$/);
      if (fromLink) {
        const found = { playerId: fromLink[1], token: fromLink[2] };
        localStorage.setItem(key, JSON.stringify(found));
        window.history.replaceState(null, '', window.location.pathname);
        setMe(found);
        return;
      }
      const saved = localStorage.getItem(key);
      if (saved) setMe(JSON.parse(saved) as Me);
    } catch {
      // Private browsing: they just won't be recognised after a reload.
    }
  }, [key]);
  const save = (next: Me | null) => {
    setMe(next);
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch {}
  };
  return [me, save] as const;
}

export function TournamentPage({ initial, account }: { initial: TournamentSnapshot; account: string | null }) {
  const { venue, tournament } = initial;
  const api = `/api/venues/${venue.slug}/tournaments/${tournament.slug}`;
  const { data: s, offline, refresh } = usePolled(api, initial, 8000);
  const [me, saveMe] = useMe(`vt:${tournament.slug}`);
  const names = useMemo(() => new Map(s.players.map((p) => [p.id, p.name])), [s.players]);
  const t = s.tournament;
  const mine = me && names.has(me.playerId) ? me : null;
  const winner = champion(s);
  const places = t.maxPlayers - s.players.length;

  return (
    <main className="vt-main" id="main-content">
      <div className="vt-hero">
        <p className="vt-eyebrow">{t.status === 'LIVE' ? 'On now' : t.status === 'COMPLETED' ? 'Finished' : t.status === 'CANCELLED' ? 'Cancelled' : formatLondonDateTime(new Date(t.startsAt))}</p>
        <h1 className="vt-title">{t.title}</h1>
        <p className="vt-lead">
          {t.game}. One-on-one knockout, free to enter.
        </p>
        {t.prize && (
          <p className="vt-prize">
            <span>Winner gets</span> {t.prize}
          </p>
        )}
      </div>

      {offline && <p className="vt-note" role="status">Reconnecting. This might be a little behind.</p>}

      {t.status === 'CANCELLED' && <section className="vt-card"><h2>This tournament has been cancelled</h2><p>See what else is on at {venue.name}.</p><Link className="vt-btn" href={`/venues/${venue.slug}`}>Other tournaments</Link></section>}

      {t.status === 'OPEN' && (
        <div className="vt-split">
          {mine ? (
            <InCard name={names.get(mine.playerId)!} api={api} token={mine.token} onLeft={() => { saveMe(null); void refresh(); }} />
          ) : places > 0 ? (
            <SignupForm api={api} account={account} returnTo={`/venues/${venue.slug}/${t.slug}`} onJoined={(next) => { saveMe(next); void refresh(); }} />
          ) : (
            <section className="vt-card"><h2>All {t.maxPlayers} places are taken</h2><p>People do drop out. Ask at the bar on the night.</p></section>
          )}
          <section className="vt-card">
            <h2>
              {s.players.length} of {t.maxPlayers} signed up
            </h2>
            <div className="vt-meter" aria-hidden="true"><span style={{ width: `${(s.players.length / t.maxPlayers) * 100}%` }} /></div>
            {s.players.length > 0 ? (
              <ul className="vt-chips">{s.players.map((p) => <li key={p.id} className={p.id === mine?.playerId ? 'is-me' : ''}>{p.name}</li>)}</ul>
            ) : (
              <p>Be the first name on the board.</p>
            )}
            {t.details && <p className="vt-details">{t.details}</p>}
            {venue.address && <p className="vt-muted">{venue.name}, {venue.address}</p>}
          </section>
        </div>
      )}

      {(t.status === 'LIVE' || t.status === 'COMPLETED') && (
        <>
          {winner && (
            <section className="vt-card vt-champion">
              <p className="vt-eyebrow">Champion</p>
              <p className="vt-champion-name">{names.get(winner.id)}</p>
              <p>Won the final {scoreLine(winner.final)}</p>
            </section>
          )}
          {!winner && mine && <MyMatch s={s} me={mine.playerId} names={names} />}
          {!winner && <OnNow s={s} names={names} />}
          <section>
            <h2 className="vt-h2">Bracket</h2>
            <div className="vt-scroll" tabIndex={0} role="region" aria-label="Bracket, scrolls sideways">
              <Bracket columns={columns(s)} names={names} me={mine?.playerId} />
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function MyMatch({ s, me, names }: { s: TournamentSnapshot; me: string; names: Map<string, string> }) {
  const mine = s.matches.filter((m) => m.a === me || m.b === me);
  const current = mine.find((m) => !m.winner);
  const out = mine.find((m) => m.winner && m.winner !== me);
  if (mine.length === 0) {
    return <section className="vt-card vt-mine"><p className="vt-eyebrow">You</p><h2>You weren&apos;t in the draw</h2><p>Only players who&apos;d checked in were drawn. Speak to the bar team.</p></section>;
  }
  if (out) {
    const other = out.a === me ? out.b : out.a;
    return <section className="vt-card vt-mine"><p className="vt-eyebrow">You&apos;re out</p><h2>{names.get(other!)} won {scoreLine(out)}</h2><p>Good game. Stick around for the final.</p></section>;
  }
  if (!current) return null;
  const opponent = current.a === me ? current.b : current.a;
  return (
    <section className="vt-card vt-mine" aria-live="polite">
      <p className="vt-eyebrow">{current.calledAt ? "You're up now" : 'Your next match'}</p>
      <h2>{opponent ? `You play ${names.get(opponent)}` : 'Waiting for your opponent'}</h2>
      <p>
        {current.calledAt
          ? `Head to ${current.station ?? 'the bar team, who will show you where'}.`
          : opponent
            ? "Stay close. We'll call you here and on the big screen."
            : "You're through. Your opponent is still playing."}
      </p>
    </section>
  );
}

function OnNow({ s, names }: { s: TournamentSnapshot; names: Map<string, string> }) {
  const { playing, waiting } = matchQueue(s);
  const groups = [
    { title: 'Playing now', list: playing },
    { title: 'Up next', list: waiting.slice(0, 4) },
  ].filter((g) => g.list.length > 0);
  return (
    <div className="vt-split">
      {groups.map((g) => (
        <section key={g.title} className="vt-card">
          <h2>{g.title}</h2>
          <ul className="vt-list">
            {g.list.map((m) => (
              <li key={m.id}>
                <span>{names.get(m.a!)} <i>v</i> {names.get(m.b!)}</span>
                {m.station && <b>{m.station}</b>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function InCard({ name, api, token, onLeft }: { name: string; api: string; token: string; onLeft: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="vt-card vt-mine">
      <p className="vt-eyebrow">You&apos;re in</p>
      <h2>See you there, {name}</h2>
      <p>Tell the bar team when you arrive so you&apos;re in the draw. Keep this page open on the night: it shows who you play and when.</p>
      {error && <p className="vt-error" role="alert">{error}</p>}
      {asking ? (
        <div className="vt-actions">
          <button
            type="button"
            className="vt-btn is-danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await send('DELETE', api, { token });
              setBusy(false);
              if (res.ok) onLeft();
              else setError(res.error);
            }}
          >
            Yes, give up my place
          </button>
          <button type="button" className="vt-btn is-quiet" onClick={() => setAsking(false)}>Keep my place</button>
        </div>
      ) : (
        <button type="button" className="vt-link" onClick={() => setAsking(true)}>Can&apos;t make it? Give up my place</button>
      )}
    </section>
  );
}

function SignupForm({ api, account, returnTo, onJoined }: { api: string; account: string | null; returnTo: string; onJoined: (me: Me) => void }) {
  const [useAccount, setUseAccount] = useState(account !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    const common = { playerName: form.get('playerName'), confirmAdult: form.get('adult') === 'on' };
    const res = await send('POST', api, useAccount ? { useAccount: true, ...common } : { ...common, fullName: form.get('fullName'), email: form.get('email') });
    setBusy(false);
    if (res.ok) onJoined({ playerId: res.data.playerId, token: res.data.token });
    else setError(res.error);
  }

  return (
    <form className="vt-card vt-form" onSubmit={submit}>
      <h2>Sign up</h2>
      <label>
        Player name
        <input name="playerName" required minLength={2} maxLength={20} autoComplete="nickname" defaultValue={useAccount ? (account ?? '').slice(0, 20) : ''} aria-describedby="player-name-help" />
        <small id="player-name-help">Everyone in the bar will see this on the big screen.</small>
      </label>
      {!useAccount && (
        <>
          <label>
            Your name
            <input name="fullName" required minLength={2} maxLength={80} autoComplete="name" />
          </label>
          <label>
            Email
            <input name="email" type="email" required maxLength={255} autoComplete="email" inputMode="email" />
          </label>
        </>
      )}
      <label className="vt-check">
        <input name="adult" type="checkbox" required />
        <span>I&apos;m 18 or over</span>
      </label>
      {error && <p className="vt-error" role="alert">{error}</p>}
      <button className="vt-btn" disabled={busy}>{busy ? 'Signing you up' : 'Sign me up'}</button>
      <p className="vt-muted">
        Only the bar team and PlayStake see your name and email. We use them for this tournament and delete them 30 days after.
      </p>
      {account ? (
        <button type="button" className="vt-link" onClick={() => setUseAccount(!useAccount)}>
          {useAccount ? 'Sign up without my PlayStake account' : 'Use my PlayStake account'}
        </button>
      ) : (
        <Link className="vt-link" href={`/login?next=${encodeURIComponent(returnTo)}`}>Have a PlayStake account? Log in to join faster</Link>
      )}
    </form>
  );
}
