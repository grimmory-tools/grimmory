import {TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {TranslocoService} from '@jsverse/transloco';
import {of} from 'rxjs';
import {MessageService} from '@openng/optimus-ui/api';
import {provideRouter} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {DialogService} from '@openng/optimus-ui/dynamicdialog';
import {afterEach, beforeEach, describe, expect, it, vi, type Mock} from 'vitest';

import {UserService} from '../../../settings/user-management/user.service';
import type {AuthorDetail} from '../../data/author-query.models';
import {UrlHelperService} from '../../../../shared/service/url-helper.service';
import {PageTitleService} from '../../../../shared/service/page-title.service';
import {AuthorDetailComponent} from './author-detail.component';
import {authorQueryKeys} from '../../data/author-query-keys';
import {createQueryClientHarness, flushQueryAsync} from '../../../../core/testing/query-testing';
import {API_CONFIG} from '../../../../core/config/api-config';
import {AuthorCommandService} from '../../data/author-command.service';
import {AuthorQueryService} from '../../data/author-query.service';

describe('AuthorDetailComponent', () => {
  let loadAuthor: Mock<(authorId: number) => Promise<AuthorDetail>>;
  let getAuthorPhotoUrl: ReturnType<typeof vi.fn>;
  let getCurrentUser: ReturnType<typeof vi.fn>;
  let setPageTitle: ReturnType<typeof vi.fn>;
  let translate: ReturnType<typeof vi.fn>;
  let messageService: Pick<MessageService, 'add'>;
  let router: RouterTestingHarness;

  const baseAuthor: AuthorDetail = {
    id: 9,
    name: 'Ada Lovelace',
    description: 'Analytical engine pioneer',
    asin: 'B00ADA',
    nameLocked: false,
    descriptionLocked: false,
    asinLocked: false,
    photoLocked: false,
  };

  const openAuthor = (url: string) => router.navigateByUrl(url, AuthorDetailComponent);

  beforeEach(async () => {
    loadAuthor = vi.fn<(authorId: number) => Promise<AuthorDetail>>();
    getAuthorPhotoUrl = vi.fn((authorId: number, version: number) => `/api/authors/${authorId}/photo?t=${version}`);
    getCurrentUser = vi.fn(() => null);
    setPageTitle = vi.fn();
    translate = vi.fn((key: string) => key);
    messageService = {
      add: vi.fn(),
    };

    const harness = createQueryClientHarness();

    TestBed.configureTestingModule({
      providers: [
        ...harness.providers,
        provideRouter([{path: 'author/:authorId', component: AuthorDetailComponent}]),
        {
          provide: UrlHelperService,
          useValue: {
            getAuthorPhotoUrl,
          },
        },
        {
          provide: AuthorQueryService,
          useValue: {
            detail: (authorId: number) => ({queryKey: authorQueryKeys.detail(authorId), queryFn: () => loadAuthor(authorId), retry: false}),
          },
        },
        {
          provide: AuthorCommandService,
          useValue: {
            quickMatch: () => ({mutationFn: vi.fn()}),
          },
        },
        {
          provide: MessageService,
          useValue: messageService,
        },
        {
          provide: UserService,
          useValue: {
            getCurrentUser,
          },
        },
        {
          provide: PageTitleService,
          useValue: {
            setPageTitle,
          },
        },
        {
          provide: TranslocoService,
          useValue: {
            translate,
            selectTranslate: (key: string) => of(key),
          },
        },
        {
          provide: DialogService,
          useValue: {
            open: vi.fn(),
          },
        },
      ],
    });
    TestBed.overrideComponent(AuthorDetailComponent, {set: {template: '', imports: []}});
    router = await RouterTestingHarness.create();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('follows the author and tab in the URL when reusing the page', async () => {
    getCurrentUser.mockReturnValue({permissions: {admin: true}});
    loadAuthor.mockResolvedValueOnce(baseAuthor).mockResolvedValueOnce({...baseAuthor, id: 42, name: 'Grace Hopper'});
    const component = await openAuthor('/author/9');
    await flushQueryAsync();
    expect(loadAuthor).toHaveBeenCalledWith(9);
    expect(setPageTitle).toHaveBeenCalledWith('Ada Lovelace');

    component.onPhotoError();
    component.isExpanded.set(true);
    expect(await openAuthor('/author/42?tab=edit')).toBe(component);
    await flushQueryAsync();

    expect(loadAuthor).toHaveBeenCalledWith(42);
    expect(component.tab.active()).toBe('edit');
    expect(setPageTitle).toHaveBeenLastCalledWith('Grace Hopper');
    expect(component.hasPhoto()).toBe(true);
    expect(component.isExpanded()).toBe(false);
  });

  it('requests the author\'s books only after the author has loaded', async () => {
    const pageUrl = `${API_CONFIG.BASE_URL}/api/v1/books/page`;
    let resolveAuthor: (author: AuthorDetail) => void = () => undefined;
    loadAuthor.mockReturnValue(new Promise<AuthorDetail>(resolve => {
      resolveAuthor = resolve;
    }));
    const http = TestBed.inject(HttpTestingController);

    const component = await openAuthor('/author/42');
    expect(component.photoUrl).toBe('');
    await flushQueryAsync();

    http.expectNone(request => request.url === pageUrl);

    resolveAuthor({...baseAuthor, id: 42, name: 'Grace Hopper'});
    await flushQueryAsync();

    const request = http.expectOne(request => request.url === pageUrl);
    expect(request.request.params.getAll('facet')).toEqual(['author:Grace Hopper']);
  });

  it('leaves the page title alone and builds no photo address when the author fails to load', async () => {
    loadAuthor.mockRejectedValue(new Error('load failed'));

    const component = await openAuthor('/author/9');
    await flushQueryAsync();

    expect(component.photoUrl).toBe('');
    expect(setPageTitle).not.toHaveBeenCalled();
  });

  it('derives photoUrl from the loaded author and gates canEditMetadata from user permissions', async () => {
    loadAuthor.mockResolvedValue(baseAuthor);
    vi.spyOn(Date, 'now').mockReturnValue(321);
    const component = await openAuthor('/author/9');

    expect(component.canEditMetadata).toBe(false);

    await flushQueryAsync();
    expect(component.photoUrl).toBe('/api/authors/9/photo?t=321');

    getCurrentUser.mockReturnValue({permissions: {admin: false, canEditMetadata: true}});
    expect(component.canEditMetadata).toBe(true);

    getCurrentUser.mockReturnValue({permissions: {admin: true, canEditMetadata: false}});
    expect(component.canEditMetadata).toBe(true);
  });
});
