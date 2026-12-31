'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { roundName } from '@/lib/tournaments/rounds';
import { formatLondonDateTime } from '@/lib/draws/london-time';
import { champion, matchQueue, scoreLine, screenPages, totalRounds } from '@/lib/tournaments/live';
import type { MatchView, TournamentSnapshot } from '@/lib/tournaments/views';
import { Bracket } from './Bracket';
import { VenueMark } from './VenueHeader';
import { usePolled } from './useTournament';

const PAGE_MS = 12_000;
const MOMENT_MS = 6_000;

export function BigScreen({ initial, qr, link }: { initial: TournamentSnapshot; qr: string; link: string }) {
  const { venue, tournament } = initial;
  const { data: s, offline } = usePolled(`/api/venues/${venue.slug}/tournaments/${tournament.slug}`, initial, 3000, true);
  const names = useMemo(() => new Map(s.players.map((p) => [p.id, p.name])), [s.players]);
  const t = s.tournament;
  const winner = champion(s);
  const moment = useResultMoments(s);
  useScreenAwake();

  return (
    <div className="vt-screen">
      <header className="vs-top">
        <VenueMark name={venue.name} />
        <p className="vs-top-title">{t.title}</p>
        <Clock />
      </header>

      {t.status === 'OPEN' && <Lobby s={s} qr={qr} link={link} />}
      {t.status === 'LIVE' && <Live s={s} names={names} qr={qr} />}
      {winner && <Champion s={s} name={names.get(winner.id)!} final={winner.final} names={names} />}
      {t.status === 'CANCELLED' && <div className="vs-center"><h1 className="vs-huge">Tournament cancelled</h1></div>}

      {moment && !winner && (
        <div className="vs-moment" role="status" key={moment.id}>
          <p className="vs-eyebrow">{roundName(moment.round, totalRounds(s))} result</p>
          <p className="vs-huge">{names.get(moment.winner!)}</p>
          <p className="vs-moment-score">{moment.walkover ? 'goes through by walkover' : `beats ${names.get((moment.winner === moment.a ? moment.b : moment.a)!)} ${scoreLine(moment)}`}</p>
        </div>
      )}
      <p className="vs-credit">{offline ? 'Reconnecting' : 'Powered by PlayStake'}</p>
      <FullscreenButton />
    </div>
  );
}

/** Each new result, shown full screen for a few seconds, one at a time. */
function useResultMoments(s: TournamentSnapshot): MatchView | null {
  const [queue, setQueue] = useState<MatchView[]>([]);
  const decided = useRef<Set<string> | null>(null);
  useEffect(() => {
    const done = s.matches.filter((m) => m.winner && !m.bye);
    const before = decided.current;
    decided.current = new Set(done.map((m) => m.id));
    if (!before) return;
    const fresh = done.filter((m) => !before.has(m.id));
    if (fresh.length > 0) setQueue((q) => [...q, ...fresh].slice(-3));
  }, [s]);
  const current = queue[0] ?? null;
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => setQueue((q) => q.slice(1)), MOMENT_MS);
    return () => clearTimeout(timer);
  }, [current]);
  return current;
}

function Lobby({ s, qr, link }: { s: TournamentSnapshot; qr: string; link: string }) {
  const t = s.tournament;
  const full = s.players.length >= t.maxPlayers;
  const latest = s.players.slice(-24);
  return (
    <div className="vs-lobby">
      <div className="vs-lobby-main">
        <p className="vs-eyebrow">{formatLondonDateTime(new Date(t.startsAt))}</p>
        <h1 className="vs-huge">{t.title}</h1>
        <p className="vs-lead">{t.game}. One-on-one knockout, free to enter.</p>
        {t.prize && <p className="vs-prize"><span>Winner gets</span> {t.prize}</p>}
        <p className="vs-count"><b>{s.players.length}</b> of {t.maxPlayers} signed up</p>
        <ul className="vs-names">
          {latest.map((p) => <li key={p.id}>{p.name}</li>)}
          {s.players.length > latest.length && <li className="is-more">+{s.players.length - latest.length} more</li>}
        </ul>
      </div>
      <aside className="vs-join">
        <p className="vs-join-title">{full ? 'Tournament full' : 'Scan to play'}</p>
        <div className="vs-qr" role="img" aria-label="QR code for the sign-up page" dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="vs-link">{link}</p>
      </aside>
    </div>
  );
}

function Live({ s, names, qr }: { s: TournamentSnapshot; names: Map<string, string>; qr: string }) {
  const pages = useMemo(() => screenPages(s), [s]);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (pages.length < 2) return;
    const timer = setInterval(() => setTurn((n) => n + 1), PAGE_MS);
    return () => clearInterval(timer);
  }, [pages.length]);
  const page = turn % pages.length;
  const { playing, waiting } = matchQueue(s);
  const rounds = totalRounds(s);
  // As much as fits beside the bracket without running off the screen.
  const onNow = playing.slice(0, 3);
  const next = waiting.slice(0, 5 - onNow.length);

  return (
    <div className="vs-live">
      <div className="vs-bracket" key={`${s.startedAt}-${page}`}>
        <Bracket columns={pages[page]} names={names} />
        {pages.length > 1 && (
          <p className="vs-pages">
            Part {page + 1} of {pages.length}
            {pages.map((_, i) => <i key={i} className={i === page ? 'is-on' : ''} />)}
          </p>
        )}
      </div>
      <aside className="vs-rail">
        {onNow.length > 0 && (
          <section>
            <h2>Playing now</h2>
            {onNow.map((m) => (
              <div key={m.id} className="vs-now">
                <p className="vs-now-meta">{roundName(m.round, rounds)}{m.station && <b>{m.station}</b>}</p>
                <p>{names.get(m.a!)}</p>
                <p>{names.get(m.b!)}</p>
              </div>
            ))}
            {playing.length > onNow.length && <p className="vs-more">+{playing.length - onNow.length} more</p>}
          </section>
        )}
        {next.length > 0 && (
          <section>
            <h2>Up next</h2>
            {next.map((m) => (
              <p key={m.id} className="vs-next">{names.get(m.a!)} <i>v</i> {names.get(m.b!)}</p>
            ))}
          </section>
        )}
        <div className="vs-follow">
          <div className="vs-qr" role="img" aria-label="QR code for the bracket" dangerouslySetInnerHTML={{ __html: qr }} />
          <p>Follow the bracket on your phone</p>
        </div>
      </aside>
    </div>
  );
}

function Champion({ s, name, final, names }: { s: TournamentSnapshot; name: string; final: MatchView; names: Map<string, string> }) {
  const runnerUp = names.get((final.winner === final.a ? final.b : final.a)!);
  return (
    <div className="vs-center vs-champion">
      <div className="vs-confetti" aria-hidden="true">{Array.from({ length: 36 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</div>
      <p className="vs-eyebrow">Champion</p>
      <h1 className="vs-huge">{name}</h1>
      <p className="vs-moment-score">{final.walkover ? `Won the final by walkover against ${runnerUp}` : `Beat ${runnerUp} ${scoreLine(final)} in the final`}</p>
      {s.tournament.prize && <p className="vs-prize"><span>Wins</span> {s.tournament.prize}</p>}
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState('');
  useEffect(() => {
    const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
    const tick = () => setNow(format.format(new Date()));
    tick();
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
  }, []);
  return <time className="vs-clock">{now}</time>;
}

/** Stop the TV's computer dimming or sleeping while this page is up. */
function useScreenAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      if (document.hidden || !('wakeLock' in navigator)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        // Refused, e.g. on low battery. The page still works.
      }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, []);
}

/** Shows when the mouse moves, then gets out of the way. */
function FullscreenButton() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = () => {
      setVisible(!document.fullscreenElement);
      clearTimeout(timer);
      timer = setTimeout(() => setVisible(false), 3000);
    };
    show();
    window.addEventListener('pointermove', show);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', show);
    };
  }, []);
  return (
    <button type="button" className={`vs-full ${visible ? 'is-visible' : ''}`} onClick={() => { setVisible(false); void document.documentElement.requestFullscreen?.().catch(() => {}); }}>
      Full screen
    </button>
  );
}
