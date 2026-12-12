import { describe, expect, it } from 'vitest';

import { Library } from '../../../features/book/model/library.model';
import { Shelf } from '../../../features/book/model/shelf.model';
import { MagicShelf } from '../../../features/magic-shelf/service/magic-shelf.service';
import { normalizeSortPref } from '../sidebar-sort-preferences';
import {
  buildHomeSection,
  buildLibrarySection,
  buildMagicShelfSection,
  buildShelfSection,
  buildToolsSection,
} from './sidebar-sections';

const translate = (key: string): string => key;

function library(overrides: Partial<Library> & { name: string }): Library {
  return { paths: [], watch: false, ...overrides };
}

function shelf(overrides: Partial<Shelf> & { name: string }): Shelf {
  return { ...overrides };
}

function magicShelf(overrides: Partial<MagicShelf> & { name: string }): MagicShelf {
  return { filterJson: '{}', ...overrides };
}

const libraryDeps = {
  health: { isUnhealthy: (id: number) => id === 99 },
};

describe('normalizeSortPref', () => {
  it('defaults to name/asc and only honors known field/order values', () => {
    expect(normalizeSortPref({}, { field: 'name', order: 'asc' })).toEqual({ field: 'name', order: 'asc' });
    expect(normalizeSortPref({ field: 'id', order: 'desc' }, { field: 'name', order: 'asc' })).toEqual({ field: 'id', order: 'desc' });
    expect(normalizeSortPref({ field: 'bogus', order: 'sideways' }, { field: 'name', order: 'asc' })).toEqual({ field: 'name', order: 'asc' });
  });
});

describe('buildHomeSection', () => {
  it('emits the standard home items and attaches counts only to counted entries', () => {
    const [section] = buildHomeSection(translate, { series: 3, authors: 7 });

    expect(section.id).toBe('home');
    expect(section.expandable).toBe(true);
    expect(section.items?.map((item) => item.id)).toEqual([
      'dashboard', 'allBooks', 'allAudiobooks', 'series', 'authors', 'notebook',
    ]);

    const counts = Object.fromEntries(
      (section.items ?? []).map((item) => [item.id, item.bookCount]),
    );
    expect(counts).toEqual({
      dashboard: undefined,
      allBooks: undefined,
      allAudiobooks: undefined,
      series: 3,
      authors: 7,
      notebook: undefined,
    });
  });
});

describe('buildToolsSection', () => {
  it('returns no section when the user has no tool permissions', () => {
    expect(buildToolsSection(translate, {})).toEqual([]);
  });

  it('builds a permission-gated tools section', () => {
    const [section] = buildToolsSection(translate, {
      canAccessLibraryStats: true,
      canEditMetadata: true,
      canAccessBookdrop: true,
      canAccessUserStats: true,
    });

    expect(section.id).toBe('tools');
    expect(section.expandable).toBe(true);
    expect(section.items.map((item) => item.id)).toEqual([
      'stats',
      'metadataManager',
      'bookdrop',
    ]);
  });

  it('shows Stats for either library or reading stats permission', () => {
    const statsLink = (permissions: Parameters<typeof buildToolsSection>[1]) =>
      buildToolsSection(translate, permissions)[0]
        ?.items.find((item) => item.id === 'stats')?.routerLink;

    expect(statsLink({ canAccessLibraryStats: true })).toEqual(['/stats']);
    expect(statsLink({ canAccessUserStats: true })).toEqual(['/stats']);
    expect(statsLink({})).toBeUndefined();
  });
});

describe('buildLibrarySection', () => {
  it('returns no section when no libraries are persisted', () => {
    expect(buildLibrarySection([], { field: 'name', order: 'asc' }, translate, libraryDeps)).toEqual([]);
    expect(buildLibrarySection(
      [library({ name: 'pending' })],
      { field: 'name', order: 'asc' },
      translate,
      libraryDeps,
    )).toEqual([]);
  });

  it('sorts ascending and descending by name', () => {
    const libs = [
      library({ id: 1, name: 'Charlie' }),
      library({ id: 2, name: 'Alpha' }),
      library({ id: 3, name: 'Bravo' }),
    ];

    const asc = buildLibrarySection(libs, { field: 'name', order: 'asc' }, translate, libraryDeps);
    expect(asc[0].items?.map((item) => item.label)).toEqual(['Alpha', 'Bravo', 'Charlie']);

    const desc = buildLibrarySection(libs, { field: 'name', order: 'desc' }, translate, libraryDeps);
    expect(desc[0].items?.map((item) => item.label)).toEqual(['Charlie', 'Bravo', 'Alpha']);
  });

  it('sorts by id when requested', () => {
    const libs = [
      library({ id: 3, name: 'Gamma' }),
      library({ id: 1, name: 'Alpha' }),
      library({ id: 2, name: 'Beta' }),
    ];

    const result = buildLibrarySection(libs, { field: 'id', order: 'asc' }, translate, libraryDeps);
    expect(result[0].items?.map((item) => item.id)).toEqual(['library:1', 'library:2', 'library:3']);
  });

  it('renders each library with route, health, and icon metadata', () => {
    const libs = [library({ id: 5, name: 'Fiction', icon: 'book', iconType: 'LUCIDE' })];

    const [section] = buildLibrarySection(libs, { field: 'name', order: 'asc' }, translate, libraryDeps);
    expect(section.items?.[0]).toMatchObject({
      id: 'library:5',
      label: 'Fiction',
      type: 'library',
      menuTarget: {type: 'library', entity: libs[0]},
      icon: 'book',
      iconType: 'LUCIDE',
      routerLink: ['/library/5/books'],
      unhealthy: false,
    });
  });

  it('flags unhealthy libraries via the injected health service', () => {
    const libs = [library({ id: 99, name: 'Broken' })];

    const [section] = buildLibrarySection(libs, { field: 'name', order: 'asc' }, translate, libraryDeps);
    expect(section.items?.[0].unhealthy).toBe(true);
  });
});

describe('buildShelfSection', () => {
  const sort = { field: 'name', order: 'asc' } as const;

  it('renders Unshelved even when no shelves are persisted', () => {
    const [section] = buildShelfSection([], sort, translate);

    expect(section.items).toEqual([
      expect.objectContaining({
        id: 'shelfUnshelved',
        routerLink: ['/unshelved-books'],
      }),
    ]);
  });

  it('always renders Unshelved as the first item when shelves exist', () => {
    const shelves = [shelf({ id: 1, name: 'Reading' })];
    const [section] = buildShelfSection(shelves, sort, translate);

    expect(section.items?.[0]).toMatchObject({
      id: 'shelfUnshelved',
      routerLink: ['/unshelved-books'],
    });
  });

  it('pins the Kobo shelf directly after Unshelved when marked as the system shelf', () => {
    const shelves = [
      shelf({ id: 1, name: 'Reading' }),
      shelf({ id: 2, name: 'Kobo', systemKey: 'kobo' }),
      shelf({ id: 3, name: 'Archive' }),
    ];
    const [section] = buildShelfSection(shelves, sort, translate);

    expect(section.items?.map((item) => item.label))
      .toEqual(['layout.menu.unshelved', 'Kobo', 'Archive', 'Reading']);
    expect(section.items?.find((item) => item.label === 'Kobo')?.menuTarget)
      .toEqual({type: 'shelf', entity: shelves[1]});
  });

  it('keeps the standard ordering when no shelf is marked for pinning', () => {
    const shelves = [
      shelf({ id: 1, name: 'Reading' }),
      shelf({ id: 2, name: 'Kobo' }),
      shelf({ id: 3, name: 'Archive' }),
    ];
    const [section] = buildShelfSection(shelves, sort, translate);

    expect(section.items?.map((item) => item.label))
      .toEqual(['layout.menu.unshelved', 'Archive', 'Kobo', 'Reading']);
  });

});

describe('buildMagicShelfSection', () => {
  const sort = { field: 'name', order: 'asc' } as const;

  it('returns no section when no magic shelves are persisted', () => {
    expect(buildMagicShelfSection([], sort, translate)).toEqual([]);
  });

  it('renders sorted magic shelves with route and icon metadata', () => {
    const shelves = [
      magicShelf({ id: 2, name: 'Beta', icon: 'sparkles', iconType: 'LUCIDE' }),
      magicShelf({ id: 1, name: 'Alpha' }),
    ];

    const [section] = buildMagicShelfSection(shelves, sort, translate);
    expect(section.items).toEqual([
      expect.objectContaining({
        id: 'magicShelf:1', label: 'Alpha', routerLink: ['/magic-shelf/1/books'],
        menuTarget: {type: 'magicShelf', entity: shelves[1]},
      }),
      expect.objectContaining({
        id: 'magicShelf:2', label: 'Beta', icon: 'sparkles', iconType: 'LUCIDE',
        menuTarget: {type: 'magicShelf', entity: shelves[0]},
        routerLink: ['/magic-shelf/2/books'],
      }),
    ]);
  });
});
