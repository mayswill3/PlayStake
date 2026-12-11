import { describe, expect, it } from 'vitest';
import {
  eventMetaDescription,
  eventMetaTitle,
  formatEventDates,
  formatLocation,
} from '../../../src/lib/esports/format.js';
import { sportsEventJsonLd } from '../../../src/lib/esports/structured-data.js';
import { parseSources, parseStandings, type EsportsEventView } from '../../../src/lib/esports/types.js';
import { esportsEventInputSchema } from '../../../src/lib/validation/schemas.js';
import { ESPORTS_HUBS } from '../../../src/lib/esports/hubs.js';

const day = (value: string) => new Date(`${value}T00:00:00Z`);

const event = (overrides: Partial<EsportsEventView> = {}): EsportsEventView => ({
  id: '00000000-0000-0000-0000-000000000001',
  slug: 'example-open',
  name: 'Example Open',
  gameSlug: 'tekken-8',
  gameName: 'Tekken 8',
  startDate: day('2026-03-08'),
  endDate: day('2026-03-10'),
  online: false,
  location: 'Example Arena, London',
  organiser: null,
  prizePool: null,
  status: 'COMPLETED',
  standings: [],
  recap: null,
  sources: [{ label: 'Official results', url: 'https://example.com/results' }],
  published: true,
  updatedAt: new Date('2026-03-11T09:00:00Z'),
  ...overrides,
});

describe('formatEventDates', () => {
  it('shows one day, a range within a month, across months and across years', () => {
    expect(formatEventDates(day('2026-03-08'), null)).toBe('8 March 2026');
    expect(formatEventDates(day('2026-03-08'), day('2026-03-08'))).toBe('8 March 2026');
    expect(formatEventDates(day('2026-03-08'), day('2026-03-10'))).toBe('8–10 March 2026');
    expect(formatEventDates(day('2026-02-28'), day('2026-03-02'))).toBe('28 February – 2 March 2026');
    expect(formatEventDates(day('2026-12-30'), day('2027-01-02'))).toBe('30 December 2026 – 2 January 2027');
  });
});

describe('formatLocation', () => {
  it('reads online, online with a region, a venue, or not yet known', () => {
    expect(formatLocation({ online: true, location: null })).toBe('Online');
    expect(formatLocation({ online: true, location: 'Europe' })).toBe('Online · Europe');
    expect(formatLocation({ online: false, location: 'London' })).toBe('London');
    expect(formatLocation({ online: false, location: null })).toBe('To be confirmed');
  });
});

describe('event metadata', () => {
  it('gives each event its own title and a description of at most 160 characters', () => {
    expect(eventMetaTitle(event())).toBe('Example Open: Results and Final Standings');
    expect(eventMetaTitle(event({ status: 'UPCOMING' }))).toBe('Example Open: Dates and Event Details');
    expect(eventMetaDescription(event())).toBe(
      'Example Open (Tekken 8): final standings, dates, location and sources. 8–10 March 2026, Example Arena, London.',
    );
    const long = eventMetaDescription(event({ name: 'A Very Long Event Name '.repeat(8).trim() }));
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('SportsEvent JSON-LD', () => {
  it('describes an in-person event at its venue, with dates and organiser', () => {
    const data = sportsEventJsonLd(event({ organiser: 'Example Esports Ltd' }), {
      path: '/esports/tekken-8/example-open',
      description: 'd',
    });
    expect(data).toMatchObject({
      '@type': 'SportsEvent',
      name: 'Example Open',
      url: 'https://playstake.org/esports/tekken-8/example-open',
      startDate: '2026-03-08',
      endDate: '2026-03-10',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Example Arena, London' },
      organizer: { '@type': 'Organization', name: 'Example Esports Ltd' },
    });
  });

  it('gives an online event a virtual location and leaves out what is unknown', () => {
    const data = sportsEventJsonLd(event({ online: true, location: null, endDate: null }), {
      path: '/esports/tekken-8/example-open',
      description: 'd',
    });
    expect(data.location).toEqual({ '@type': 'VirtualLocation', url: 'https://example.com/results' });
    expect(data.eventAttendanceMode).toBe('https://schema.org/OnlineEventAttendanceMode');
    expect('endDate' in data).toBe(false);
    expect('organizer' in data).toBe(false);
  });
});

describe('stored standings and sources', () => {
  it('keeps valid rows and skips malformed ones instead of failing the page', () => {
    expect(parseStandings([{ placing: '1', name: 'Player A' }, { placing: '', name: 'x' }, 'junk', null])).toEqual([
      { placing: '1', name: 'Player A' },
    ]);
    expect(parseSources([{ label: 'Results', url: 'javascript:alert(1)' }, { label: 'Results', url: 'https://example.com' }])).toEqual([
      { label: 'Results', url: 'https://example.com' },
    ]);
    expect(parseStandings('not a list')).toEqual([]);
  });
});

describe('esportsEventInputSchema', () => {
  const valid = {
    gameSlug: 'tekken-8',
    name: 'Example Open',
    slug: '',
    startDate: '2026-03-08',
    endDate: '',
    online: true,
    location: '',
    organiser: '',
    prizePool: '',
    status: 'UPCOMING',
    standings: [],
    recap: '',
    sources: [],
    published: false,
  };

  it('accepts a minimal draft, storing empty text as null', () => {
    const parsed = esportsEventInputSchema.parse(valid);
    expect(parsed).toMatchObject({ slug: null, endDate: null, location: null, prizePool: null, recap: null });
  });

  it('needs a source to publish, a location when not online, and an end date on or after the start', () => {
    const issues = (input: object) =>
      esportsEventInputSchema.safeParse({ ...valid, ...input }).error?.issues.map((issue) => issue.path[0]) ?? [];
    expect(issues({ published: true })).toEqual(['sources']);
    expect(issues({ online: false })).toEqual(['location']);
    expect(issues({ endDate: '2026-03-07' })).toEqual(['endDate']);
    expect(issues({ slug: 'Not A Slug' })).toEqual(['slug']);
    expect(issues({ gameSlug: 'tic-tac-toe' })).toEqual(['gameSlug']);
  });

  it('only accepts http(s) source links', () => {
    const result = esportsEventInputSchema.safeParse({
      ...valid,
      sources: [{ label: 'Bad', url: 'javascript:alert(1)' }],
    });
    expect(result.success).toBe(false);
  });
});

describe('hub copy', () => {
  it('has a hub for each game, with unique FAQ anchors and a link to the game guide', () => {
    expect(ESPORTS_HUBS.map((hub) => hub.slug)).toEqual(['eafc', 'tekken-8']);
    const ids = ESPORTS_HUBS.flatMap((hub) => hub.faqs.map((faq) => faq.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const hub of ESPORTS_HUBS) expect(hub.playGuideSlug).toMatch(/^[a-z0-9-]+$/);
  });

  it('makes no claims about odds, winnings or guaranteed outcomes', () => {
    const text = JSON.stringify(ESPORTS_HUBS).toLowerCase();
    for (const phrase of ['odds', 'winnings', 'guarantee', 'bet now', 'free bet', 'bonus', 'tips']) {
      expect(text).not.toContain(phrase);
    }
  });
});
