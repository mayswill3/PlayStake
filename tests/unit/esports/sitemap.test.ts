import { afterEach, describe, expect, it, vi } from 'vitest';
import { esportsSitemapEntries, type SitemapEvent } from '../../../src/lib/esports/sitemap.js';

// The app sitemap reads events through this module; mock it so no database is needed.
vi.mock('@/lib/esports/queries', () => ({ listSitemapEvents: vi.fn() }));

const event = (overrides: Partial<SitemapEvent> = {}): SitemapEvent => ({
  gameSlug: 'tekken-8',
  slug: 'evo-2026',
  published: true,
  updatedAt: new Date('2026-08-05T10:00:00Z'),
  ...overrides,
});

describe('esportsSitemapEntries', () => {
  it('always lists the index and both hubs, even with no events', () => {
    expect(esportsSitemapEntries([]).map((entry) => entry.url)).toEqual([
      'https://playstake.org/esports',
      'https://playstake.org/esports/eafc',
      'https://playstake.org/esports/tekken-8',
    ]);
  });

  it('lists each published event at /esports/<game>/<slug> with its last edit time', () => {
    const entries = esportsSitemapEntries([
      event(),
      event({ gameSlug: 'eafc', slug: 'fc-pro-open-final', updatedAt: new Date('2026-09-01T00:00:00Z') }),
    ]);
    expect(entries).toContainEqual(
      expect.objectContaining({
        url: 'https://playstake.org/esports/tekken-8/evo-2026',
        lastModified: new Date('2026-08-05T10:00:00Z'),
      }),
    );
    expect(entries).toContainEqual(
      expect.objectContaining({ url: 'https://playstake.org/esports/eafc/fc-pro-open-final' }),
    );
    expect(entries).toHaveLength(5);
  });

  it('leaves out unpublished events and events for games without a hub', () => {
    const urls = esportsSitemapEntries([
      event({ slug: 'draft-event', published: false }),
      event({ gameSlug: 'tic-tac-toe', slug: 'old-event' }),
    ]).map((entry) => entry.url);
    expect(urls.some((url) => url.includes('draft-event'))).toBe(false);
    expect(urls.some((url) => url.includes('old-event'))).toBe(false);
    expect(urls).toHaveLength(3);
  });

  it("dates each hub by its newest event, and the index by the newest overall", () => {
    const entries = esportsSitemapEntries([
      event({ updatedAt: new Date('2026-08-05T10:00:00Z') }),
      event({ slug: 'twt-finals', updatedAt: new Date('2026-11-20T10:00:00Z') }),
      event({ gameSlug: 'eafc', slug: 'fc-open', updatedAt: new Date('2026-10-01T10:00:00Z') }),
      event({ gameSlug: 'eafc', slug: 'fc-draft', published: false, updatedAt: new Date('2026-12-01T00:00:00Z') }),
    ]);
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));
    expect(byUrl.get('https://playstake.org/esports')?.lastModified).toEqual(new Date('2026-11-20T10:00:00Z'));
    expect(byUrl.get('https://playstake.org/esports/tekken-8')?.lastModified).toEqual(new Date('2026-11-20T10:00:00Z'));
    // The unpublished draft doesn't count.
    expect(byUrl.get('https://playstake.org/esports/eafc')?.lastModified).toEqual(new Date('2026-10-01T10:00:00Z'));
  });
});

describe('sitemap.xml', () => {
  afterEach(() => vi.restoreAllMocks());

  it('includes the existing pages and the esports pages from the database', async () => {
    const queries = await import('@/lib/esports/queries');
    vi.mocked(queries.listSitemapEvents).mockResolvedValue([event()]);
    const { default: sitemap } = await import('../../../src/app/sitemap.js');

    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain('https://playstake.org/');
    expect(urls).toContain('https://playstake.org/games/tekken-8');
    expect(urls).toContain('https://playstake.org/esports');
    expect(urls).toContain('https://playstake.org/esports/tekken-8/evo-2026');
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('still lists every static page and both hubs when the database is unreachable', async () => {
    const queries = await import('@/lib/esports/queries');
    vi.mocked(queries.listSitemapEvents).mockRejectedValue(new Error('connection refused'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { default: sitemap } = await import('../../../src/app/sitemap.js');

    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain('https://playstake.org/games');
    expect(urls).toContain('https://playstake.org/esports/eafc');
    expect(urls).toContain('https://playstake.org/esports/tekken-8');
    expect(urls.some((url) => url.startsWith('https://playstake.org/esports/tekken-8/'))).toBe(false);
  });
});
