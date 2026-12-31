'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { bracketSize, roundName } from '@/lib/tournaments/rounds';
import { formatLondonDateTime } from '@/lib/draws/london-time';
import { champion, columns, matchQueue, resultsIn, scoreLine, totalRounds } from '@/lib/tournaments/live';
import type { TournamentAction } from '@/lib/tournaments/schemas';
import type { MatchView, StaffPlayer, TournamentSnapshot } from '@/lib/tournaments/views';
import { Bracket } from './Bracket';
import { TournamentForm } from './TournamentForm';
import { send, usePolled } from './useTournament';

export interface DeskData {
  snapshot: TournamentSnapshot;
  staffPlayers: StaffPlayer[];
}
type Act = (action: TournamentAction) => Promise<string | null>;

export function ControlDesk({ initial }: { initial: DeskData }) {
  const { venue, tournament } = initial.snapshot;
  const api = `/api/venues/${venue.slug}/manage/${tournament.slug}`;
  const publicPath = `/venues/${venue.slug}/${tournament.slug}`;
  const { data, offline, replace } = usePolled(api, initial, 5000);
  const [picked, setPicked] = useState<string | null>(null);
  const [modal, setModal] = useState<'start' | 'edit' | 'cancel' | 'undo' | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const s = data.snapshot;
  const t = s.tournament;
  const names = useMemo(() => new Map(s.players.map((p) => [p.id, p.name])), [s.players]);

  /** Runs an action and shows the new state. Resolves to an error message, or null. */
  const act: Act = async (action) => {
    setError('');
    const res = await send('POST', api, action);
    if (!res.ok) return res.error;
    replace(res.data as DeskData);
    return null;
  };
  const quick = async (action: TournamentAction) => {
    const problem = await act(action);
    if (problem) setError(problem);
    return problem;
  };

  const pickedMatch = picked ? s.matches.find((m) => m.id === picked) : undefined;
  const winner = champion(s);
  const over = t.status === 'COMPLETED' || t.status === 'CANCELLED';

  return (
    <main className="vt-main" id="main-content">
      <div className="vt-desk-head">
        <div>
          <p className="vt-eyebrow">{{ OPEN: 'Sign-ups open', LIVE: 'In progress', COMPLETED: 'Finished', CANCELLED: 'Cancelled' }[t.status]}</p>
          <h1 className="vt-title is-small">{t.title}</h1>
          <p className="vt-muted">{t.game}, {formatLondonDateTime(new Date(t.startsAt))}{t.prize ? `. Winner gets ${t.prize}` : ''}</p>
        </div>
        <div className="vt-actions">
          <a className="vt-btn" href={`${publicPath}/screen`} target="_blank" rel="noopener">Open big screen</a>
          <button
            type="button"
            className="vt-btn is-quiet"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`${window.location.origin}${publicPath}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                setError(`Copy this link: ${window.location.origin}${publicPath}`);
              }
            }}
          >
            {copied ? 'Link copied' : 'Copy sign-up link'}
          </button>
        </div>
      </div>

      {offline && <p className="vt-note" role="status">Connection lost. Trying again. New results won&apos;t save until it&apos;s back.</p>}
      {error && <p className="vt-error" role="alert">{error}</p>}

      {t.status === 'OPEN' && <Players data={data} act={quick} onStart={() => setModal('start')} />}

      {winner && (
        <section className="vt-card vt-champion">
          <p className="vt-eyebrow">Champion</p>
          <p className="vt-champion-name">{names.get(winner.id)}</p>
          <p>Won the final {scoreLine(winner.final)}</p>
        </section>
      )}
      {t.status === 'LIVE' && <MatchList s={s} names={names} act={quick} onScore={(m) => setPicked(m.id)} />}

      {s.matches.length > 0 && (
        <section>
          <h2 className="vt-h2">Bracket</h2>
          <p className="vt-muted">Made a mistake? Choose a match to change its result.</p>
          <div className="vt-scroll">
            <Bracket columns={columns(s)} names={names} onPick={(m) => setPicked(m.id)} />
          </div>
        </section>
      )}

      {!over && (
        <div className="vt-actions vt-desk-foot">
          {t.status === 'OPEN' && <button type="button" className="vt-link" onClick={() => setModal('edit')}>Edit details</button>}
          {t.status === 'LIVE' && !resultsIn(s) && <button type="button" className="vt-link" onClick={() => setModal('undo')}>Undo the draw</button>}
          <button type="button" className="vt-link is-danger" onClick={() => setModal('cancel')}>Cancel tournament</button>
        </div>
      )}

      {pickedMatch && pickedMatch.a && pickedMatch.b && (
        <ScoreDialog key={pickedMatch.id} match={pickedMatch} names={names} round={roundName(pickedMatch.round, totalRounds(s))} act={act} onClose={() => setPicked(null)} />
      )}
      {modal === 'start' && <StartDialog data={data} act={act} onClose={() => setModal(null)} />}
      {modal === 'edit' && (
        <Modal title="Edit details" onClose={() => setModal(null)}>
          <TournamentForm venue={venue.slug} editing={t} onSaved={(next) => { replace(next as DeskData); setModal(null); }} />
        </Modal>
      )}
      {modal === 'undo' && (
        <Confirm title="Undo the draw?" text="The bracket is thrown away and sign-ups open again. Starting again makes a new random draw." yes="Undo the draw" onYes={() => act({ action: 'undo-draw' })} onClose={() => setModal(null)} />
      )}
      {modal === 'cancel' && (
        <Confirm title="Cancel this tournament?" text="This can't be undone. Players aren't emailed, so let them know yourself." yes="Cancel tournament" onYes={() => act({ action: 'cancel' })} onClose={() => setModal(null)} />
      )}
    </main>
  );
}

// ---------------------------------------------------------------------------

function Players({ data, act, onStart }: { data: DeskData; act: Act; onStart: () => void }) {
  const { snapshot: s, staffPlayers } = data;
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const staff = new Map(staffPlayers.map((p) => [p.id, p]));
  const here = staffPlayers.filter((p) => p.checkedIn).length;

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!(await act({ action: 'add-player', playerName: name }))) setName('');
  }

  return (
    <section className="vt-card">
      <div className="vt-desk-head">
        <h2>{s.players.length} of {s.tournament.maxPlayers} signed up, {here} here</h2>
        <button type="button" className="vt-btn" disabled={s.players.length < 2} onClick={onStart}>Start tournament</button>
      </div>
      <form className="vt-inline" onSubmit={add}>
        <input aria-label="Player name for a walk-in" placeholder="Add a walk-in" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={20} />
        <button className="vt-btn is-quiet">Add</button>
      </form>
      {s.players.length === 0 && <p className="vt-muted">Nobody yet. Put the big screen up or share the sign-up link.</p>}
      <ul className="vt-people">
        {s.players.map((p) => {
          const info = staff.get(p.id);
          if (renaming === p.id) {
            return (
              <li key={p.id}>
                <form
                  className="vt-inline"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const playerName = String(new FormData(event.currentTarget).get('playerName'));
                    if (!(await act({ action: 'rename-player', playerId: p.id, playerName }))) setRenaming(null);
                  }}
                >
                  <input name="playerName" aria-label={`New name for ${p.name}`} defaultValue={p.name} autoFocus required minLength={2} maxLength={20} />
                  <button className="vt-btn is-quiet">Save</button>
                  <button type="button" className="vt-link" onClick={() => setRenaming(null)}>Back</button>
                </form>
              </li>
            );
          }
          return (
            <li key={p.id}>
              <button type="button" className={`vt-here ${info?.checkedIn ? 'is-on' : ''}`} aria-pressed={info?.checkedIn ?? false} aria-label={`${p.name} is here`} onClick={() => act({ action: 'check-in', playerId: p.id, here: !info?.checkedIn })}>
                {info?.checkedIn ? 'Here' : 'Check in'}
              </button>
              <div className="vt-person">
                <b>{p.name}</b>
                <small>{[info?.fullName, info?.email].filter(Boolean).join(', ') || 'Walk-in'}</small>
              </div>
              {removing === p.id ? (
                <span className="vt-actions">
                  <button type="button" className="vt-link is-danger" onClick={() => { setRemoving(null); void act({ action: 'remove-player', playerId: p.id }); }}>Remove {p.name}</button>
                  <button type="button" className="vt-link" onClick={() => setRemoving(null)}>Keep</button>
                </span>
              ) : (
                <span className="vt-actions">
                  <button type="button" className="vt-link" aria-label={`Rename ${p.name}`} onClick={() => setRenaming(p.id)}>Rename</button>
                  <button type="button" className="vt-link" aria-label={`Remove ${p.name}`} onClick={() => setRemoving(p.id)}>Remove</button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MatchList({ s, names, act, onScore }: { s: TournamentSnapshot; names: Map<string, string>; act: Act; onScore: (m: MatchView) => void }) {
  const { playing, waiting } = matchQueue(s);
  const rounds = totalRounds(s);
  const [stations, setStations] = useState<Record<string, string>>({});
  const versus = (m: MatchView) => (
    <div className="vt-versus">
      <small>{roundName(m.round, rounds)}{m.station ? `, ${m.station}` : ''}</small>
      <b>{names.get(m.a!)} <i>v</i> {names.get(m.b!)}</b>
    </div>
  );
  return (
    <div className="vt-split">
      <section className="vt-card">
        <h2>Playing now</h2>
        {playing.length === 0 && <p className="vt-muted">Call a match and it shows here, on the big screen and on the players&apos; phones.</p>}
        <ul className="vt-games">
          {playing.map((m) => (
            <li key={m.id} className="is-live">
              {versus(m)}
              <div className="vt-actions">
                <button type="button" className="vt-btn" onClick={() => onScore(m)}>Enter score</button>
                <button type="button" className="vt-link" onClick={() => act({ action: 'call', matchId: m.id, called: false })}>Put back</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="vt-card">
        <h2>Up next</h2>
        {waiting.length === 0 && <p className="vt-muted">Nothing waiting. The next match appears once its players are known.</p>}
        <ul className="vt-games">
          {waiting.map((m) => (
            <li key={m.id}>
              {versus(m)}
              <form
                className="vt-inline"
                onSubmit={(event) => {
                  event.preventDefault();
                  void act({ action: 'call', matchId: m.id, called: true, station: stations[m.id] ?? '' });
                }}
              >
                <input aria-label={`Where ${names.get(m.a!)} and ${names.get(m.b!)} play`} placeholder="Booth 1" maxLength={20} value={stations[m.id] ?? ''} onChange={(e) => setStations({ ...stations, [m.id]: e.target.value })} />
                <button className="vt-btn is-quiet">Call</button>
                <button type="button" className="vt-link" onClick={() => onScore(m)}>Enter score</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="vt-dialog" onClose={onClose} aria-label={title}>
      <div className="vt-dialog-head">
        <h2>{title}</h2>
        <button type="button" className="vt-link" onClick={() => ref.current?.close()}>Close</button>
      </div>
      {children}
    </dialog>
  );
}

function Confirm({ title, text, yes, onYes, onClose }: { title: string; text: string; yes: string; onYes: () => Promise<string | null>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <p>{text}</p>
      {error && <p className="vt-error" role="alert">{error}</p>}
      <div className="vt-actions">
        <button type="button" className="vt-btn is-danger" disabled={busy} onClick={async () => {
          setBusy(true);
          const problem = await onYes();
          setBusy(false);
          if (problem) setError(problem);
          else onClose();
        }}>{yes}</button>
      </div>
    </Modal>
  );
}

function StartDialog({ data, act, onClose }: { data: DeskData; act: Act; onClose: () => void }) {
  const everyone = data.snapshot.players.length;
  const here = data.staffPlayers.filter((p) => p.checkedIn).length;
  const [who, setWho] = useState<'everyone' | 'checked-in'>(here >= 2 ? 'checked-in' : 'everyone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const count = who === 'everyone' ? everyone : here;
  const byes = count >= 2 ? bracketSize(count) - count : 0;
  return (
    <Modal title="Start tournament" onClose={onClose}>
      <fieldset className="vt-choices">
        <legend>Who&apos;s in the draw?</legend>
        <label><input type="radio" name="who" checked={who === 'checked-in'} disabled={here < 2} onChange={() => setWho('checked-in')} /><span>Only players who are here ({here})</span></label>
        <label><input type="radio" name="who" checked={who === 'everyone'} onChange={() => setWho('everyone')} /><span>Everyone signed up ({everyone})</span></label>
      </fieldset>
      <p className="vt-muted">
        {count} players, {count - 1} {count === 2 ? 'match' : 'matches'}, drawn at random.
        {byes > 0 && ` ${byes} ${byes === 1 ? 'player goes' : 'players go'} straight to the second round.`} Sign-ups close.
      </p>
      {error && <p className="vt-error" role="alert">{error}</p>}
      <button type="button" className="vt-btn is-wide" disabled={busy} onClick={async () => {
        setBusy(true);
        const problem = await act({ action: 'start', who });
        setBusy(false);
        if (problem) setError(problem);
        else onClose();
      }}>{busy ? 'Drawing' : 'Draw the bracket'}</button>
    </Modal>
  );
}

function Stepper({ label, value, onChange, small }: { label: string; value: number; onChange: (n: number) => void; small?: boolean }) {
  const set = (n: number) => onChange(Math.max(0, Math.min(99, Number.isFinite(n) ? n : 0)));
  return (
    <div className={`vt-stepper ${small ? 'is-small' : ''}`}>
      <button type="button" aria-label={`One fewer for ${label}`} onClick={() => set(value - 1)} disabled={value === 0}>−</button>
      <input aria-label={label} inputMode="numeric" value={value} onChange={(e) => set(parseInt(e.target.value.replace(/\D/g, ''), 10))} onFocus={(e) => e.target.select()} />
      <button type="button" aria-label={`One more for ${label}`} onClick={() => set(value + 1)}>+</button>
    </div>
  );
}

function ScoreDialog({ match, names, round, act, onClose }: { match: MatchView; names: Map<string, string>; round: string; act: Act; onClose: () => void }) {
  // As it was when opened, so a colleague's result can't be overwritten unseen.
  const [correcting] = useState(match.winner !== null);
  const [score, setScore] = useState([match.scoreA ?? 0, match.scoreB ?? 0]);
  const [pens, setPens] = useState([match.pensA ?? 0, match.pensB ?? 0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const a = names.get(match.a!)!;
  const b = names.get(match.b!)!;
  const level = score[0] === score[1];
  const undecided = level && pens[0] === pens[1];
  const winner = undecided ? null : (level ? pens[0] > pens[1] : score[0] > score[1]) ? a : b;

  async function run(action: TournamentAction) {
    setBusy(true);
    setError('');
    const problem = await act(action);
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  }

  return (
    <Modal title={correcting ? `Change ${round.toLowerCase()} result` : `${round} score`} onClose={onClose}>
      <div className="vt-score">
        {[a, b].map((name, i) => (
          <div key={i}>
            <p className="vt-score-name">{name}</p>
            <Stepper label={`${name} goals`} value={score[i]} onChange={(n) => setScore(i === 0 ? [n, score[1]] : [score[0], n])} />
          </div>
        ))}
      </div>
      {level && (
        <div className="vt-pens">
          <p>Level. Penalty shoot-out:</p>
          <div className="vt-score">
            {[a, b].map((name, i) => <Stepper key={i} small label={`${name} penalties`} value={pens[i]} onChange={(n) => setPens(i === 0 ? [n, pens[1]] : [pens[0], n])} />)}
          </div>
        </div>
      )}
      {error && <p className="vt-error" role="alert">{error}</p>}
      <button
        type="button"
        className="vt-btn is-wide"
        disabled={busy || !winner}
        onClick={() => run({ action: 'result', matchId: match.id, scoreA: score[0], scoreB: score[1], ...(level ? { pensA: pens[0], pensB: pens[1] } : {}), correcting })}
      >
        {winner ? `Save: ${winner} wins` : 'Enter the penalties to save'}
      </button>
      <details className="vt-more">
        <summary>Someone didn&apos;t play</summary>
        <div className="vt-actions">
          <button type="button" className="vt-btn is-quiet" disabled={busy} onClick={() => run({ action: 'walkover', matchId: match.id, winnerId: match.a!, correcting })}>{a} goes through</button>
          <button type="button" className="vt-btn is-quiet" disabled={busy} onClick={() => run({ action: 'walkover', matchId: match.id, winnerId: match.b!, correcting })}>{b} goes through</button>
        </div>
      </details>
      {correcting && <button type="button" className="vt-link is-danger" disabled={busy} onClick={() => run({ action: 'clear-result', matchId: match.id })}>Clear this result</button>}
    </Modal>
  );
}
