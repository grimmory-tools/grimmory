import {computed, linkedSignal, untracked, type Signal} from '@angular/core';
import {injectQuery} from '@tanstack/angular-query';

import {type BrowseCollectionFilterParams} from '../../core/data/browse-query-params';
import {type BrowseQueryService} from '../../core/data/browse-query.service';
import {heldSignal} from '../util/held-signal';
import {normalizeRemoteSearchTerm} from '../util/search-terms';
import {debouncedBrowseSearch} from './search-draft';
import {
  browseFilterGroups,
  browseFilterChips,
  browseFacetPicks,
  browseFacetSectionKeys,
  browseFacetValues,
  noBrowseFacets,
  withBrowseFacetMatchAll,
  withBrowseFacetState,
  withBrowseFacetRange,
  type BrowseFacetDefinitions,
  type BrowseFacetSelection,
  type BrowseFilterChip,
  type BrowseFilterGroup,
  type BrowseFilterMatchAll,
  type BrowseFilterOpen,
  type BrowseFilterRangeCommit,
  type BrowseFilterSearch,
  type BrowseFilterToggle,
  type BrowseScope,
} from './facets';

export interface BrowseFacetQueriesOptions<FacetKey extends string> {
  readonly source: Pick<BrowseQueryService<{id: number}, FacetKey, string>, 'facetIndex' | 'facet'>;
  readonly fields: {readonly facetKeys: readonly FacetKey[]; readonly openRailFacets: ReadonlySet<FacetKey>};
  readonly definitions: Signal<BrowseFacetDefinitions<FacetKey>>;
  readonly selection: Signal<BrowseFacetSelection<FacetKey>>;
  readonly query: Signal<string>;
  readonly scope?: Signal<BrowseScope<FacetKey> | null>;
  readonly hiddenFacetKeys?: Signal<ReadonlySet<string>>;
  readonly enabled?: Signal<boolean>;
}

export function createBrowseFacetQueries<FacetKey extends string>({
  source,
  fields,
  definitions,
  selection,
  query,
  scope,
  hiddenFacetKeys,
  enabled,
}: BrowseFacetQueriesOptions<FacetKey>) {
  const pageScope = computed(() => scope?.()?.facets);
  const noSearchTerms: Partial<Record<FacetKey, string>> = {};
  const collectionParams = computed<BrowseCollectionFilterParams<FacetKey>>(() => ({
    facets: selection(),
    scope: pageScope(),
    query: normalizeRemoteSearchTerm(query()) || undefined,
  }));
  const scopeParams = computed<BrowseCollectionFilterParams<FacetKey>>(() => ({
    facets: noBrowseFacets<FacetKey>(),
    scope: pageScope(),
  }));
  const isEnabled = () => enabled?.() ?? true;

  const indexQuery = injectQuery(() => source.facetIndex(scopeParams()));
  const available = computed<ReadonlySet<string>>(() => {
    const hidden = hiddenFacetKeys?.() ?? new Set();
    return new Set(indexQuery.data()?.facetKeys.filter(key => !hidden.has(key)));
  });

  const sectionKeys = (key: FacetKey) => browseFacetSectionKeys(definitions(), key);
  const openKeys = linkedSignal({
    source: pageScope,
    computation: () => untracked(() => {
      const selectedKeys = fields.facetKeys.filter(key => selection()[key] !== undefined);
      return new Set([...fields.openRailFacets, ...selectedKeys].flatMap(sectionKeys));
    }),
  });
  const searchTerms = linkedSignal({source: pageScope, computation: () => noSearchTerms});
  const debouncedSearchTerms = debouncedBrowseSearch(searchTerms, pageScope);

  function facetQueries(key: FacetKey) {
    const open = computed(() => isEnabled() && openKeys().has(key) && available().has(key));
    const searchTerm = computed(() => (debouncedSearchTerms()[key] ?? '').trim());

    const list = injectQuery(() => ({
      ...source.facet(key, collectionParams()),
      enabled: open(),
    }));

    const listData = heldSignal(list.data, list.isPending, pageScope);
    const searchOnServer = computed(() => searchTerm() !== '' && listData()?.complete === false);
    const search = injectQuery(() => ({
      ...source.facet(key, collectionParams(), searchTerm()),
      enabled: open() && searchOnServer(),
    }));

    return {
      key,
      loading: computed(() => open() && list.isPending() && !listData()),
      stale: computed(() => open() && ((list.isPending() && !!listData()) || (searchOnServer() && search.isPending()))),
      served: computed(() => {
        const results = searchOnServer() ? search.data() : undefined;
        return results ?? listData();
      }),
    };
  }

  const facets = fields.facetKeys.map(facetQueries);

  const served = computed(() => facets.flatMap(facet => facet.served() ?? []));
  const stale = computed(() => facets.some(facet => facet.stale()));
  const loadingKeys = computed(() => new Set(facets.filter(facet => facet.loading()).map(facet => facet.key)));
  const railReady = linkedSignal<{scope: unknown; loaded: boolean}, boolean>({
    source: () => ({scope: pageScope(), loaded: isEnabled() && !indexQuery.isPending() && loadingKeys().size === 0}),
    computation: ({scope, loaded}, previous) => loaded || (previous?.source.scope === scope && !!previous?.value),
  });

  const frame = heldSignal(
    () => browseFilterGroups(available(), served(), definitions(), selection()),
    stale,
    pageScope,
  );
  const matchAllKeys = linkedSignal({
    source: pageScope,
    computation: () => untracked(() =>
      new Set(fields.facetKeys.filter(key => selection()[key]?.matchAll))),
  });
  const isMatchAll = (key: FacetKey) => {
    const values = browseFacetValues(selection(), key);
    return values.include.length > 0 ? values.matchAll === true : matchAllKeys().has(key);
  };
  const railGroups = computed<BrowseFilterGroup<FacetKey>[]>(() =>
    frame().map(group => {
      const keys = sectionKeys(group.key);
      return {
        ...group,
        picks: new Map(keys.map(key => [key, browseFacetPicks(browseFacetValues(selection(), key))])),
        matchAll: isMatchAll(group.key),
        loading: keys.some(key => loadingKeys().has(key)),
      };
    }));
  const chips = computed<BrowseFilterChip<FacetKey>[]>(() =>
    browseFilterChips(served(), definitions(), selection()));

  return {
    collectionParams,
    sortTokens: computed<readonly string[]>(() => indexQuery.data()?.sortTokens ?? []),
    ready: railReady.asReadonly(),
    chips,
    railGroups,
    openKeys: openKeys.asReadonly(),
    searchTerms: searchTerms.asReadonly(),
    setOpen: ({key, open}: BrowseFilterOpen<FacetKey>) => openKeys.update(keys => {
      const section = sectionKeys(key);
      return open ? new Set([...keys, ...section]) : new Set([...keys].filter(openKey => !section.includes(openKey)));
    }),
    setSearch: ({key, term}: BrowseFilterSearch<FacetKey>) =>
      searchTerms.update(terms => ({...terms, [key]: term})),
    withState: ({key, value, state}: BrowseFilterToggle<FacetKey>) =>
      withBrowseFacetState(selection(), key, value, state, isMatchAll(key)),
    chooseMatchAll: ({key, matchAll}: BrowseFilterMatchAll<FacetKey>) => {
      matchAllKeys.update(keys =>
        matchAll ? new Set([...keys, key]) : new Set([...keys].filter(matchKey => matchKey !== key)));
      return withBrowseFacetMatchAll(selection(), key, matchAll);
    },
    withRange: ({key, min, max}: BrowseFilterRangeCommit<FacetKey>) => {
      const bands = served().find(group => group.key === key)?.values ?? [];
      return withBrowseFacetRange(selection(), key, min, max, new Set(bands.map(value => value.value)));
    },
  };
}
