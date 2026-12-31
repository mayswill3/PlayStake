import type { Column } from '@/lib/tournaments/live';
import type { MatchView } from '@/lib/tournaments/views';

interface Props {
  columns: Column[];
  names: Map<string, string>;
  /** Highlighted wherever they appear. */
  me?: string | null;
  onPick?: (match: MatchView) => void;
}

function Row({ match, side, names, me }: { match: MatchView; side: 'a' | 'b'; names: Props['names']; me?: string | null }) {
  const id = match[side];
  const score = side === 'a' ? match.scoreA : match.scoreB;
  const pens = side === 'a' ? match.pensA : match.pensB;
  const won = id !== null && match.winner === id;
  const lost = match.winner !== null && !won;
  return (
    <span className={`vt-row ${won ? 'is-won' : ''} ${lost ? 'is-lost' : ''} ${id && id === me ? 'is-me' : ''}`}>
      <span className="vt-row-name">{id ? names.get(id) : match.bye ? 'Bye' : <span className="vt-tbd">To be decided</span>}</span>
      {won && <span className="vt-sr"> (won)</span>}
      <span className="vt-row-score">
        {match.walkover ? (won ? 'W/O' : '') : score}
        {pens !== null && <small> ({pens})</small>}
      </span>
    </span>
  );
}

/** The knockout tree. One column a round, each match level with the pair feeding it. */
export function Bracket({ columns, names, me, onPick }: Props) {
  return (
    <div className="vt-tree" style={{ '--rows': columns[0]?.matches.length ?? 1 } as React.CSSProperties}>
      {columns.map((column, c) => (
        <section key={column.round} className="vt-col" aria-label={column.name}>
          <h3 className="vt-col-name">{column.name}</h3>
          <ol className="vt-slots">
            {column.matches.map((match, i) => {
              const live = Boolean(match.calledAt && !match.winner);
              const pickable = onPick && match.a && match.b && !match.bye;
              const body = (
                <>
                  <Row match={match} side="a" names={names} me={me} />
                  <Row match={match} side="b" names={names} me={me} />
                  {live && <span className="vt-live">{match.station ?? 'Playing'}</span>}
                </>
              );
              const className = `vt-match ${live ? 'is-live' : ''} ${match.bye ? 'is-bye' : ''}`;
              return (
                <li
                  key={match.id}
                  className={`vt-slot ${i % 2 ? 'is-odd' : 'is-even'} ${c === 0 ? 'is-first' : ''} ${c === columns.length - 1 ? 'is-last' : ''}`}
                  style={{ '--i': i + c * 4 } as React.CSSProperties}
                >
                  {pickable ? (
                    <button type="button" className={className} onClick={() => onPick(match)}>
                      {body}
                    </button>
                  ) : (
                    <div className={className}>{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
