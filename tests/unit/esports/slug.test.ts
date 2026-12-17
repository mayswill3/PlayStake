import { describe, expect, it } from 'vitest';
import {
  MAX_SLUG_LENGTH,
  isValidSlug,
  slugify,
  uniqueSlug,
} from '../../../src/lib/esports/slug.js';

describe('slugify', () => {
  it('lower-cases and hyphenates an event name', () => {
    expect(slugify('EVO Japan 2026: Tekken 8')).toBe('evo-japan-2026-tekken-8');
    expect(slugify('EA SPORTS FC Pro World Championship 2026')).toBe('ea-sports-fc-pro-world-championship-2026');
  });

  it('drops accents and handles letters that have no accent to drop', () => {
    expect(slugify('Copa América Clásica')).toBe('copa-america-clasica');
    expect(slugify('Straße Øresund Cup')).toBe('strasse-oresund-cup');
  });

  it('turns "&" into "and" and removes apostrophes instead of splitting on them', () => {
    expect(slugify("King's Cup & Friends")).toBe('kings-cup-and-friends');
    expect(slugify('Players’ Invitational')).toBe('players-invitational');
  });

  it('collapses runs of punctuation and trims hyphens from both ends', () => {
    expect(slugify('  --Tekken!!  World   Tour -- Finals--  ')).toBe('tekken-world-tour-finals');
    expect(slugify('Round #1 (Online) / EU')).toBe('round-1-online-eu');
  });

  it('returns "" when nothing usable is left', () => {
    expect(slugify('!!!')).toBe('');
    expect(slugify('   ')).toBe('');
  });

  it('cuts long names at a word boundary within the limit', () => {
    const slug = slugify('The Extremely Long Annual International Invitational Championship Series Grand Finals Weekend 2026');
    expect(slug.length).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
    expect(slug.endsWith('-')).toBe(false);
    expect(slug).toBe('the-extremely-long-annual-international-invitational-championship-series-grand');
  });

  it('always produces a valid slug when it produces anything', () => {
    for (const name of ['Évo 2026', 'FC Pro — Open #3', 'Ⅻ Cup', 'Tekken 8 @ Evo', 'a'.repeat(200)]) {
      const slug = slugify(name);
      if (slug) expect(isValidSlug(slug)).toBe(true);
    }
  });
});

describe('isValidSlug', () => {
  it('accepts lower-case words joined by single hyphens', () => {
    expect(isValidSlug('evo-2026')).toBe(true);
  });

  it('rejects capitals, spaces, double or edge hyphens, and empty or overlong slugs', () => {
    for (const slug of ['Evo-2026', 'evo 2026', 'evo--2026', '-evo', 'evo-', '', 'a'.repeat(MAX_SLUG_LENGTH + 1)]) {
      expect(isValidSlug(slug)).toBe(false);
    }
  });
});

describe('uniqueSlug', () => {
  it('keeps the slug when it is free', () => {
    expect(uniqueSlug('evo-2026', ['evo-2025'])).toBe('evo-2026');
  });

  it('adds the first free number when it is taken', () => {
    expect(uniqueSlug('evo-2026', ['evo-2026'])).toBe('evo-2026-2');
    expect(uniqueSlug('evo-2026', ['evo-2026', 'evo-2026-2', 'evo-2026-3'])).toBe('evo-2026-4');
  });

  it('stays within the length limit when adding a number', () => {
    const base = slugify('x'.repeat(MAX_SLUG_LENGTH));
    const slug = uniqueSlug(base, [base]);
    expect(slug.length).toBeLessThanOrEqual(MAX_SLUG_LENGTH);
    expect(slug.endsWith('-2')).toBe(true);
    expect(isValidSlug(slug)).toBe(true);
  });
});
