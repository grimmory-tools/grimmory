import { describe, expect, it } from 'vitest';

import { SidebarSection } from '../navigation/nav-item.model';
import {
  arrangeSidebarSections,
  orderShelvesBySidebarLayout,
  setSidebarGroupOrder,
  setSidebarGroupSort,
  toggleSidebarItemHidden,
} from './sidebar-layout';

describe('sidebar-layout', () => {
  const sections: SidebarSection[] = [
    {
      id: 'library',
      label: 'Libraries',
      items: [
        { id: 'library:1', label: 'Alpha' },
        { id: 'library:2', label: 'Bravo' },
        { id: 'library:3', label: 'Charlie' },
      ],
    },
    {
      id: 'main',
      items: [{ id: 'bookdrop', label: 'Bookdrop' }],
    },
  ];

  it('uses the saved order when a group has one, and its saved sort otherwise', () => {
    const sidebarLibrarySorting = { field: 'name', order: 'desc' };

    const manual = arrangeSidebarSections(sections, {
      sidebarLibrarySorting,
      sidebarLayout: { library: { order: ['library:2', 'library:999', 'library:1'], hidden: ['library:1'] } },
    }, true);
    expect(manual[0].sort).toBeNull();
    expect(manual[0].items.map((item) => [item.id, item.hidden])).toEqual([
      ['library:2', false],
      ['library:1', true],
      ['library:3', false],
    ]);

    const sorted = arrangeSidebarSections(sections, { sidebarLibrarySorting }, true);
    expect(sorted[0].sort).toEqual({ field: 'name', order: 'desc' });
    expect(sorted[0].items.map((item) => item.id)).toEqual(['library:3', 'library:2', 'library:1']);
  });

  it('sorts by name or creation order with pinned items first', () => {
    const shelves: SidebarSection[] = [{
      id: 'shelf',
      label: 'Shelves',
      items: [
        { id: 'shelfUnshelved', label: 'Unshelved', pinned: true },
        { id: 'shelf:1', label: 'Shelf 10' },
        { id: 'shelf:2', label: 'Kobo', pinned: true },
        { id: 'shelf:3', label: 'Shelf 9' },
      ],
    }];
    const ids = (field: string, order: string) =>
      arrangeSidebarSections(shelves, { sidebarShelfSorting: { field, order } }, false)[0].items.map((item) => item.id);

    expect(ids('name', 'asc')).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:3', 'shelf:1']);
    expect(ids('name', 'desc')).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:1', 'shelf:3']);
    expect(ids('id', 'asc')).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:1', 'shelf:3']);
    expect(ids('id', 'desc')).toEqual(['shelfUnshelved', 'shelf:2', 'shelf:3', 'shelf:1']);
  });

  it('changes only the settings an edit touches', () => {
    const sort = { field: 'id', order: 'desc' };
    const manual = { sidebarLayout: { library: { order: ['library:2', 'library:1'], hidden: ['library:1'] } } };

    expect(setSidebarGroupSort({}, 'library', sort)).toEqual({ sidebarLibrarySorting: sort });
    expect(setSidebarGroupSort(manual, 'library', sort)).toEqual({
      sidebarLibrarySorting: sort,
      sidebarLayout: { library: { order: [], hidden: ['library:1'] } },
    });
    expect(setSidebarGroupOrder({}, 'library', ['library:2', 'library:1'])).toEqual({
      sidebarLayout: { library: { order: ['library:2', 'library:1'], hidden: [] } },
    });
  });

  it('toggles item visibility', () => {
    const hiddenItem = toggleSidebarItemHidden({}, 'library', 'library:1');

    expect(hiddenItem).toEqual({ sidebarLayout: { library: { order: [], hidden: ['library:1'] } } });
    expect(toggleSidebarItemHidden(hiddenItem, 'library', 'library:1'))
      .toEqual({ sidebarLayout: { library: { order: [], hidden: [] } } });
  });

  it('moves hidden group items into More, drops hidden main pages, and keeps full lists while editing', () => {
    const settings = {
      sidebarLayout: { library: { order: [], hidden: ['library:2'] }, main: { order: [], hidden: ['bookdrop'] } },
    };

    const shown = arrangeSidebarSections(sections, settings, false);
    expect(shown.map((section) => [section.id, section.items.map((item) => item.id), section.more.map((item) => item.id)]))
      .toEqual([['library', ['library:1', 'library:3'], ['library:2']]]);

    const editing = arrangeSidebarSections(sections, settings, true);
    expect(editing.map((section) => [section.id, section.items.length, section.more.length]))
      .toEqual([['library', 3, 0], ['main', 1, 0]]);
  });

  it('keeps an empty section only for its create action, which edit mode does not show', () => {
    const empty = [{ id: 'magicShelf', label: 'Magic Shelves', create: { id: 'createMagicShelf', label: 'Create' }, items: [] }];

    expect(arrangeSidebarSections(empty, {}, false).map((section) => section.id)).toEqual(['magicShelf']);
    expect(arrangeSidebarSections(empty, {}, true)).toEqual([]);
  });

  it('orders shelves like the sidebar, pinning Kobo on automatic sorts and keeping hidden shelves', () => {
    const shelves = [
      { id: 3, name: 'Shelf 10' },
      { id: 1, name: 'Zulu' },
      { id: 4, name: 'Kobo' },
      { id: 2, name: 'Shelf 2' },
    ];

    expect(orderShelvesBySidebarLayout(shelves, {
      sidebarShelfSorting: { field: 'name', order: 'asc' },
      sidebarLayout: { shelf: { order: [], hidden: ['shelf:2'] } },
    }).map((shelf) => shelf.id)).toEqual([4, 2, 3, 1]);
    expect(orderShelvesBySidebarLayout(shelves, {
      sidebarLayout: { shelf: { order: ['shelfUnshelved', 'shelf:3', 'shelf:1', 'shelf:4'], hidden: ['shelf:1'] } },
    }).map((shelf) => shelf.id)).toEqual([3, 1, 4, 2]);
  });
});
