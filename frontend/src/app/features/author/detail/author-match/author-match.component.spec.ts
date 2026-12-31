import {TestBed} from '@angular/core/testing';
import {TranslocoService} from '@jsverse/transloco';
import {MessageService} from '@openng/optimus-ui/api';
import {afterEach, beforeEach, describe, expect, it, vi, type Mock} from 'vitest';

import {createQueryClientHarness, flushQueryAsync} from '../../../../core/testing/query-testing';
import {AuthorCommandService} from '../../data/author-command.service';
import {type MatchAuthorVariables} from '../../data/author-command.models';
import {type AuthorMetadataSearchParams} from '../../data/author-query-params';
import {AuthorQueryService} from '../../data/author-query.service';
import {type AuthorDetail, type AuthorSearchResult} from '../../data/author-query.models';
import {AuthorMatchComponent} from './author-match.component';

describe('AuthorMatchComponent', () => {
  let searchMetadata: Mock<(params: AuthorMetadataSearchParams) => Promise<AuthorSearchResult[]>>;
  let matchAuthor: Mock<(variables: MatchAuthorVariables) => Promise<AuthorDetail>>;
  let messageService: Pick<MessageService, 'add'>;

  const createComponent = () => {
    const fixture = TestBed.createComponent(AuthorMatchComponent);
    fixture.componentRef.setInput('authorId', 9);
    fixture.componentRef.setInput('authorName', 'Ada Lovelace');
    return {fixture, component: fixture.componentInstance};
  };

  beforeEach(() => {
    searchMetadata = vi.fn<(params: AuthorMetadataSearchParams) => Promise<AuthorSearchResult[]>>();
    matchAuthor = vi.fn<(variables: MatchAuthorVariables) => Promise<AuthorDetail>>();
    messageService = {add: vi.fn()};

    TestBed.configureTestingModule({
      providers: [
        ...createQueryClientHarness().providers,
        {
          provide: AuthorQueryService,
          useValue: {
            metadataSearch: (authorId: number, params: AuthorMetadataSearchParams) => ({
              queryKey: ['metadata-search', authorId, params],
              queryFn: () => searchMetadata(params),
              retry: false,
            }),
          },
        },
        {provide: AuthorCommandService, useValue: {match: () => ({mutationFn: matchAuthor})}},
        {provide: MessageService, useValue: messageService},
        {provide: TranslocoService, useValue: {translate: (key: string) => key}},
      ],
    });
    TestBed.overrideComponent(AuthorMatchComponent, {set: {template: '', imports: []}});
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('gates canSearch on the trimmed query inputs', () => {
    const {component} = createComponent();
    expect(component.canSearch()).toBe(true);

    component.searchQuery.set('   ');
    component.asinQuery.set('   ');
    expect(component.canSearch()).toBe(false);

    component.asinQuery.set(' B00TEST ');
    expect(component.canSearch()).toBe(true);
  });

  it('searches by ASIN and clears the search when switching authors', async () => {
    const results: AuthorSearchResult[] = [{source: 'AUDNEXUS', asin: 'B1', name: 'Ada Lovelace', description: null, imageUrl: null}];
    searchMetadata.mockResolvedValue(results);
    const {fixture, component} = createComponent();
    component.searchQuery.set('  Ada  ');
    component.asinQuery.set(' B1 ');

    component.search();
    await flushQueryAsync();

    expect(searchMetadata).toHaveBeenCalledWith({region: 'us', asin: ' B1 '});
    expect(component.hasSearched()).toBe(true);
    expect(component.results()).toEqual(results);

    fixture.componentRef.setInput('authorId', 42);
    fixture.componentRef.setInput('authorName', 'Grace Hopper');
    expect(component.searchQuery()).toBe('Grace Hopper');
    expect(component.asinQuery()).toBe('');
    expect(component.hasSearched()).toBe(false);
    expect(component.results()).toEqual([]);
  });

  it('applies the chosen match, reports success and tells the page', async () => {
    matchAuthor.mockResolvedValue({id: 9, name: 'Ada Lovelace', nameLocked: false, descriptionLocked: false, asinLocked: false, photoLocked: false});
    const {component} = createComponent();
    const matched = vi.fn();
    component.authorMatched.subscribe(matched);
    component.selectedRegion.set('uk');

    component.matchAuthor({source: 'AUDNEXUS', asin: 'B1', name: 'Ada Lovelace', description: null, imageUrl: null});
    await flushQueryAsync();

    expect(matchAuthor.mock.calls[0][0]).toEqual({authorId: 9, request: {source: 'AUDNEXUS', asin: 'B1', region: 'uk'}});
    expect(matched).toHaveBeenCalled();
    expect(messageService.add).toHaveBeenCalledWith(expect.objectContaining({severity: 'success'}));
  });
});
