'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ESPORTS_GAMES } from '@/lib/esports/games';
import { slugify } from '@/lib/esports/slug';
import type { AdminEsportsEvent } from '@/lib/esports/admin';

const fieldClass =
  'w-full rounded-[var(--ps-radius-md)] border border-[var(--ps-border-light)] bg-ps-paper p-2.5 text-sm text-ps-text focus:outline-none focus:ring-2 focus:ring-ps-lime/60 dark:border-[var(--ps-border-dark)] dark:bg-ps-ink-2 dark:text-ps-text-on-dark';
const labelClass = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-fg-secondary';

let rowKey = 0;
const nextKey = () => `row-${(rowKey += 1)}`;

interface StandingRow {
  key: string;
  placing: string;
  name: string;
  team: string;
  country: string;
}

interface SourceRow {
  key: string;
  label: string;
  url: string;
}

interface FormState {
  gameSlug: string;
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  online: boolean;
  location: string;
  organiser: string;
  prizePool: string;
  status: 'UPCOMING' | 'COMPLETED';
  recap: string;
  published: boolean;
  standings: StandingRow[];
  sources: SourceRow[];
}

function initialState(event?: AdminEsportsEvent): FormState {
  if (!event) {
    return {
      gameSlug: ESPORTS_GAMES[0].slug,
      name: '',
      slug: '',
      startDate: '',
      endDate: '',
      online: false,
      location: '',
      organiser: '',
      prizePool: '',
      status: 'UPCOMING',
      recap: '',
      published: false,
      standings: [],
      sources: [{ key: nextKey(), label: '', url: '' }],
    };
  }
  return {
    gameSlug: event.gameSlug,
    name: event.name,
    slug: event.slug,
    startDate: event.startDate,
    endDate: event.endDate ?? '',
    online: event.online,
    location: event.location ?? '',
    organiser: event.organiser ?? '',
    prizePool: event.prizePool ?? '',
    status: event.status,
    recap: event.recap ?? '',
    published: event.published,
    standings: event.standings.map((row) => ({
      key: nextKey(),
      placing: row.placing,
      name: row.name,
      team: row.team ?? '',
      country: row.country ?? '',
    })),
    sources: event.sources.map((row) => ({ key: nextKey(), label: row.label, url: row.url })),
  };
}

/** Rows left completely empty are dropped rather than rejected. */
function payload(form: FormState) {
  return {
    gameSlug: form.gameSlug,
    name: form.name,
    slug: form.slug,
    startDate: form.startDate,
    endDate: form.endDate,
    online: form.online,
    location: form.location,
    organiser: form.organiser,
    prizePool: form.prizePool,
    status: form.status,
    recap: form.recap,
    published: form.published,
    standings: form.standings
      .filter((row) => row.placing || row.name || row.team || row.country)
      .map(({ placing, name, team, country }) => ({ placing, name, team, country })),
    sources: form.sources.filter((row) => row.label || row.url).map(({ label, url }) => ({ label, url })),
  };
}

const FIELD_NAMES: Record<string, string> = {
  gameSlug: 'Game',
  name: 'Name',
  slug: 'Slug',
  startDate: 'Start date',
  endDate: 'End date',
  location: 'Location',
  organiser: 'Organiser',
  prizePool: 'Prize pool',
  recap: 'Recap',
  standings: 'Standings',
  sources: 'Sources',
};

/** "Standings row 3, name: Add a name", from a Zod issue path. */
function describeIssue(issue: { path?: Array<string | number>; message?: string }): string {
  const [field, row, column] = issue.path ?? [];
  const name = FIELD_NAMES[String(field)] ?? String(field ?? 'Form');
  const where = typeof row === 'number' ? `${name} row ${row + 1}${column ? `, ${column}` : ''}` : name;
  return `${where}: ${issue.message ?? 'Invalid'}`;
}

export function EsportsEventForm({ event }: { event?: AdminEsportsEvent }) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => initialState(event));
  // On a new event the slug follows the name until someone edits it.
  const [slugEdited, setSlugEdited] = useState(Boolean(event));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState<AdminEsportsEvent | null>(event ?? null);
  const [notice, setNotice] = useState('');

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const updateStanding = (key: string, field: keyof Omit<StandingRow, 'key'>, value: string) =>
    set('standings', form.standings.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  const updateSource = (key: string, field: keyof Omit<SourceRow, 'key'>, value: string) =>
    set('sources', form.sources.map((row) => (row.key === key ? { ...row, [field]: value } : row)));

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    setSaving(true);
    setErrors([]);
    setNotice('');
    try {
      const response = await fetch(event ? `/api/admin/esports/events/${event.id}` : '/api/admin/esports/events', {
        method: event ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload(form)),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const issues = Array.isArray(body.details) ? body.details.map(describeIssue) : [];
        setErrors(issues.length > 0 ? issues : [body.error ?? 'Could not save the event.']);
        return;
      }
      const savedEvent = body.event as AdminEsportsEvent;
      if (!event) {
        router.push(`/admin/esports/${savedEvent.id}`);
        return;
      }
      setSaved(savedEvent);
      setForm(initialState(savedEvent));
      setNotice('Saved.');
    } catch {
      setErrors(['Could not reach the server. Try again.']);
    } finally {
      setSaving(false);
    }
  }

  const publicPath = saved?.published ? `/esports/${saved.gameSlug}/${saved.slug}` : null;
  const slugChangesUrl = Boolean(event?.published && form.slug !== event.slug);

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <div
        role="note"
        className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm leading-6 text-fg-secondary"
      >
        <p className="font-semibold text-fg">Before you publish</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>
            Standings are plain text only: placing, name, team and country. Don&apos;t add player photos,
            profile links or social handles, here or in the recap. UK gambling advertising rules restrict
            featuring people under 25.
          </li>
          <li>Every fact on the page must come from a source listed below. Leave the prize pool empty if it isn&apos;t published.</li>
          <li>Keep the recap factual and neutral: no betting language, odds or tips.</li>
        </ul>
      </div>

      {errors.length > 0 && (
        <div role="alert" className="rounded-lg border border-danger-500/30 bg-danger-500/10 p-4 text-sm text-danger-400">
          <p className="font-semibold">The event wasn&apos;t saved:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}
      {notice && (
        <p role="status" className="text-sm font-semibold text-brand-400">
          {notice}
        </p>
      )}

      <Card padding="md" className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-fg">Event</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="esports-game" className={labelClass}>
              Game
            </label>
            <select
              id="esports-game"
              className={fieldClass}
              value={form.gameSlug}
              onChange={(change) => set('gameSlug', change.target.value)}
            >
              {ESPORTS_GAMES.map((game) => (
                <option key={game.slug} value={game.slug}>
                  {game.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="esports-status" className={labelClass}>
              Status
            </label>
            <select
              id="esports-status"
              className={fieldClass}
              value={form.status}
              onChange={(change) => set('status', change.target.value as FormState['status'])}
            >
              <option value="UPCOMING">Upcoming</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </div>
        </div>

        <Input
          label="Name"
          value={form.name}
          maxLength={200}
          required
          onChange={(change) => {
            const name = change.target.value;
            setForm((current) => ({ ...current, name, ...(slugEdited ? {} : { slug: slugify(name) }) }));
          }}
        />
        <div>
          <Input
            label="Slug (the end of the page address)"
            value={form.slug}
            maxLength={80}
            onChange={(change) => {
              setSlugEdited(true);
              set('slug', change.target.value);
            }}
          />
          <p className="mt-1 text-xs text-fg-secondary">
            /esports/{form.gameSlug}/{form.slug || '…'}
            {slugChangesUrl && ' — changing the slug of a published event changes its address.'}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Start date" type="date" value={form.startDate} required onChange={(change) => set('startDate', change.target.value)} />
          <Input label="End date (if more than one day)" type="date" value={form.endDate} onChange={(change) => set('endDate', change.target.value)} />
        </div>

        <label className="flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" checked={form.online} onChange={(change) => set('online', change.target.checked)} />
          Played online
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={form.online ? 'Region (optional)' : 'Location (venue or city)'}
            value={form.location}
            maxLength={200}
            onChange={(change) => set('location', change.target.value)}
          />
          <Input label="Organiser (optional)" value={form.organiser} maxLength={200} onChange={(change) => set('organiser', change.target.value)} />
        </div>
        <Input
          label="Prize pool, as published (optional)"
          placeholder="e.g. US$100,000"
          value={form.prizePool}
          maxLength={100}
          onChange={(change) => set('prizePool', change.target.value)}
        />
      </Card>

      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-fg">Final standings</h2>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              set('standings', [...form.standings, { key: nextKey(), placing: String(form.standings.length + 1), name: '', team: '', country: '' }])
            }
          >
            <Plus size={14} /> Add row
          </Button>
        </div>
        {form.standings.length === 0 && (
          <p className="text-sm text-fg-secondary">No standings yet. Add them once the event has finished.</p>
        )}
        {form.standings.map((row, index) => (
          <div key={row.key} className="grid items-end gap-2 sm:grid-cols-[90px_1fr_1fr_140px_auto]">
            <Input label={index === 0 ? 'Placing' : undefined} aria-label={`Placing, row ${index + 1}`} value={row.placing} maxLength={20} onChange={(change) => updateStanding(row.key, 'placing', change.target.value)} />
            <Input label={index === 0 ? 'Player' : undefined} aria-label={`Player, row ${index + 1}`} value={row.name} maxLength={100} onChange={(change) => updateStanding(row.key, 'name', change.target.value)} />
            <Input label={index === 0 ? 'Team (optional)' : undefined} aria-label={`Team, row ${index + 1}`} value={row.team} maxLength={100} onChange={(change) => updateStanding(row.key, 'team', change.target.value)} />
            <Input label={index === 0 ? 'Country (optional)' : undefined} aria-label={`Country, row ${index + 1}`} value={row.country} maxLength={60} onChange={(change) => updateStanding(row.key, 'country', change.target.value)} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Remove row ${index + 1}`}
              onClick={() => set('standings', form.standings.filter((other) => other.key !== row.key))}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
      </Card>

      <Card padding="md" className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-fg">Recap</h2>
        <textarea
          aria-label="Recap"
          className={`${fieldClass} min-h-[140px]`}
          value={form.recap}
          maxLength={20000}
          placeholder="A short factual summary. Leave a blank line between paragraphs."
          onChange={(change) => set('recap', change.target.value)}
        />
      </Card>

      <Card padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-fg">Sources</h2>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => set('sources', [...form.sources, { key: nextKey(), label: '', url: '' }])}
          >
            <Plus size={14} /> Add source
          </Button>
        </div>
        <p className="text-sm text-fg-secondary">At least one is needed to publish: the organiser&apos;s results page or announcement first.</p>
        {form.sources.map((row, index) => (
          <div key={row.key} className="grid items-end gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
            <Input label={index === 0 ? 'Label' : undefined} aria-label={`Source label, row ${index + 1}`} placeholder="Official results" value={row.label} maxLength={200} onChange={(change) => updateSource(row.key, 'label', change.target.value)} />
            <Input label={index === 0 ? 'Link' : undefined} aria-label={`Source link, row ${index + 1}`} type="url" placeholder="https://" value={row.url} maxLength={500} onChange={(change) => updateSource(row.key, 'url', change.target.value)} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Remove source ${index + 1}`}
              onClick={() => set('sources', form.sources.filter((other) => other.key !== row.key))}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
      </Card>

      <Card padding="md" className="flex flex-wrap items-center justify-between gap-4">
        <label className="flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" checked={form.published} onChange={(change) => set('published', change.target.checked)} />
          Published (shown on the site and in the sitemap)
        </label>
        <div className="flex items-center gap-3">
          {publicPath && (
            <Link href={publicPath} target="_blank" className="text-sm font-semibold text-brand-400 hover:underline">
              View page ↗
            </Link>
          )}
          <Button type="submit" loading={saving}>
            {event ? 'Save changes' : 'Create event'}
          </Button>
        </div>
      </Card>
    </form>
  );
}
