'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { londonParts } from '@/lib/draws/london-time';
import type { TournamentSnapshot } from '@/lib/tournaments/views';
import { send } from './useTournament';

const pad = (n: number) => String(n).padStart(2, '0');
function toLocalInput(iso: string) {
  const p = londonParts(new Date(iso));
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Create a tournament, or edit one whose sign-ups are still open. */
export function TournamentForm({ venue, editing, onSaved }: { venue: string; editing?: TournamentSnapshot['tournament']; onSaved?: (data: any) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const details = {
      title: form.get('title'),
      game: form.get('game'),
      prize: form.get('prize'),
      details: form.get('details'),
      startsAt: form.get('startsAt'),
      maxPlayers: Number(form.get('maxPlayers')),
    };
    setBusy(true);
    setError('');
    const res = editing
      ? await send('POST', `/api/venues/${venue}/manage/${editing.slug}`, { action: 'update', details })
      : await send('POST', `/api/venues/${venue}/manage`, details);
    setBusy(false);
    if (!res.ok) setError(res.error);
    else if (onSaved) onSaved(res.data);
    else router.push(`/venues/${venue}/manage/${res.data.slug}`);
  }

  const sizes = [...new Set([8, 16, 32, 64, editing?.maxPlayers ?? 16])].sort((a, b) => a - b);
  return (
    <form className="vt-card vt-form" onSubmit={submit}>
      <label>Title<input name="title" required minLength={3} maxLength={80} defaultValue={editing?.title} placeholder="Friday Night FC" /></label>
      <label>Game<input name="game" required minLength={2} maxLength={60} defaultValue={editing?.game ?? 'EA SPORTS FC 27'} /></label>
      <div className="vt-two">
        <label>Starts<input name="startsAt" type="datetime-local" required defaultValue={editing ? toLocalInput(editing.startsAt) : undefined} /></label>
        <label>
          Most players
          <select name="maxPlayers" defaultValue={editing?.maxPlayers ?? 16}>{sizes.map((n) => <option key={n}>{n}</option>)}</select>
        </label>
      </div>
      <label>
        Prize (optional)
        <input name="prize" maxLength={120} defaultValue={editing?.prize ?? ''} placeholder="£50 bar tab" aria-describedby="prize-help" />
        <small id="prize-help">The bar gives this out. Entry must be free.</small>
      </label>
      <label>Anything players should know (optional)<textarea name="details" rows={3} maxLength={600} defaultValue={editing?.details ?? ''} placeholder="Six-minute halves. Be here by 7pm to check in." /></label>
      {error && <p className="vt-error" role="alert">{error}</p>}
      <button className="vt-btn" disabled={busy}>{busy ? 'Saving' : editing ? 'Save changes' : 'Create tournament'}</button>
    </form>
  );
}
