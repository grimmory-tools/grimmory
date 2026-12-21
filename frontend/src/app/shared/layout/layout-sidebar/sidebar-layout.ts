import { KOBO_SHELF_NAME } from '../../../features/book/model/shelf.model';
import type { SidebarGroupLayout, SidebarSort, UserSettings } from '../../../features/settings/user-management/user.service';
import { SidebarLeaf, SidebarSection } from '../navigation/nav-item.model';

type SidebarSortKey = 'sidebarLibrarySorting' | 'sidebarShelfSorting' | 'sidebarMagicShelfSorting';

export type SidebarSettings = Partial<Pick<UserSettings, SidebarSortKey | 'sidebarLayout'>>;

export interface SidebarNavLeaf extends SidebarLeaf {
  hidden: boolean;
}

export interface SidebarNavSection extends Omit<SidebarSection, 'items'> {
  items: SidebarNavLeaf[];
  more: SidebarNavLeaf[];
  sort: SidebarSort | null;
}

interface SortableSidebarItem {
  readonly id: string;
  readonly label: string;
  readonly pinned?: boolean;
}

const SORT_SETTING_KEYS: Partial<Record<string, SidebarSortKey>> = {
  library: 'sidebarLibrarySorting',
  shelf: 'sidebarShelfSorting',
  magicShelf: 'sidebarMagicShelfSorting',
};

const DEFAULT_SORT: SidebarSort = { field: 'id', order: 'asc' };

export const DEFAULT_SIDEBAR_SETTINGS: SidebarSettings = {
  sidebarLibrarySorting: DEFAULT_SORT,
  sidebarShelfSorting: DEFAULT_SORT,
  sidebarMagicShelfSorting: DEFAULT_SORT,
  sidebarLayout: {},
};

function groupLayout(settings: SidebarSettings, groupId: string): SidebarGroupLayout {
  return settings.sidebarLayout?.[groupId] ?? { order: [], hidden: [] };
}

function groupSort(settings: SidebarSettings, groupId: string): SidebarSort | null {
  const key = SORT_SETTING_KEYS[groupId];
  if (!key || groupLayout(settings, groupId).order.length > 0) return null;
  return settings[key] ?? null;
}

function orderSectionItems<T extends SortableSidebarItem>(items: readonly T[], savedOrder: readonly string[]): T[] {
  const remaining = new Map(items.map((item) => [item.id, item]));
  const ordered: T[] = [];
  for (const id of savedOrder) {
    const item = remaining.get(id);
    if (item) {
      ordered.push(item);
      remaining.delete(id);
    }
  }
  return [...ordered, ...remaining.values()];
}

function sortSectionItems<T extends SortableSidebarItem>(items: readonly T[], sort: SidebarSort): T[] {
  const rest = items.filter((item) => !item.pinned);
  if (sort.field === 'name') {
    rest.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }
  if (sort.order === 'desc') {
    rest.reverse();
  }
  return [...items.filter((item) => item.pinned), ...rest];
}

function arrangeGroupItems<T extends SortableSidebarItem>(
  items: readonly T[],
  settings: SidebarSettings,
  groupId: string,
): T[] {
  const sort = groupSort(settings, groupId);
  return sort ? sortSectionItems(items, sort) : orderSectionItems(items, groupLayout(settings, groupId).order);
}

export function orderShelvesBySidebarLayout<T extends { id?: number | null; name: string }>(
  shelves: readonly T[],
  settings: SidebarSettings,
): T[] {
  const wrapped = [...shelves]
    .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    .map((shelf) => ({
      id: `shelf:${shelf.id}`,
      label: shelf.name,
      pinned: shelf.name === KOBO_SHELF_NAME,
      shelf,
    }));
  return arrangeGroupItems(wrapped, settings, 'shelf').map((entry) => entry.shelf);
}

export function arrangeSidebarSections(
  sections: readonly SidebarSection[],
  settings: SidebarSettings,
  editing: boolean,
): SidebarNavSection[] {
  return sections
    .map((section): SidebarNavSection => {
      const hiddenIds = new Set(groupLayout(settings, section.id).hidden);
      const items = arrangeGroupItems(section.items, settings, section.id)
        .map((item) => ({ ...item, hidden: hiddenIds.has(item.id) }));
      return {
        ...section,
        sort: groupSort(settings, section.id),
        create: editing ? undefined : section.create,
        items: editing ? items : items.filter((item) => !item.hidden),
        more: editing || section.label === undefined ? [] : items.filter((item) => item.hidden),
      };
    })
    .filter((section) => section.items.length > 0 || section.more.length > 0 || section.create !== undefined);
}

export function setSidebarGroupOrder(settings: SidebarSettings, groupId: string, order: string[]): SidebarSettings {
  return { sidebarLayout: { ...settings.sidebarLayout, [groupId]: { ...groupLayout(settings, groupId), order } } };
}

export function setSidebarGroupSort(settings: SidebarSettings, groupId: string, sort: SidebarSort): SidebarSettings {
  const key = SORT_SETTING_KEYS[groupId];
  if (!key) return {};
  return {
    [key]: sort,
    ...(groupLayout(settings, groupId).order.length > 0 && setSidebarGroupOrder(settings, groupId, [])),
  };
}

export function toggleSidebarItemHidden(settings: SidebarSettings, groupId: string, itemId: string): SidebarSettings {
  const group = groupLayout(settings, groupId);
  const hidden = group.hidden.includes(itemId)
    ? group.hidden.filter((id) => id !== itemId)
    : [...group.hidden, itemId];
  return { sidebarLayout: { ...settings.sidebarLayout, [groupId]: { ...group, hidden } } };
}
