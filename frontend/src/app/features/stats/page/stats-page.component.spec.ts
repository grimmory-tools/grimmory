import {LiveAnnouncer} from '@angular/cdk/a11y';
import {HttpTestingController} from '@angular/common/http/testing';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {API_CONFIG} from '../../../core/config/api-config';
import {StatsGuard} from '../../../core/security/guards/stats.guard';
import {
  createAuthServiceStub,
  createQueryClientHarness,
  flushQueryAsync,
} from '../../../core/testing/query-testing';
import {getTranslocoModule} from '../../../core/testing/transloco-testing';
import {AuthService} from '../../../shared/service/auth.service';
import {LibraryService} from '../../book/service/library.service';
import {UserService} from '../../settings/user-management/user.service';
import {LIBRARY_STATS_CHARTS} from '../registry/library-stats.registry';
import {READING_STATS_CHARTS} from '../registry/reading-stats.registry';
import {StatsPageComponent} from './stats-page.component';

const STATS_URL = `${API_CONFIG.BASE_URL}/api/v1/stats/`;

interface StatsTestPermissions {
  admin?: boolean;
  canAccessLibraryStats?: boolean;
  canAccessUserStats?: boolean;
}

describe('StatsPageComponent', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone).replace(/%2F/g, '/');

  async function render(
    url: string,
    permissions: StatsTestPermissions = {canAccessLibraryStats: true, canAccessUserStats: true},
  ): Promise<RouterTestingHarness> {
    const queryHarness = createQueryClientHarness();
    queryHarness.queryClient.setDefaultOptions({queries: {retry: false}});

    TestBed.configureTestingModule({
      imports: [getTranslocoModule({preloadLangs: true})],
      providers: [
        provideRouter([{
          path: 'stats',
          component: StatsPageComponent,
          canActivate: [StatsGuard],
          runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        }]),
        ...queryHarness.providers,
        {provide: AuthService, useValue: createAuthServiceStub()},
        {provide: UserService, useValue: {currentUser: signal({name: 'Ada', username: 'ada', permissions})}},
        {provide: LibraryService, useValue: {libraries: signal([{id: 2, name: 'Comics'}, {id: 1, name: 'Fiction'}])}},
        {provide: LiveAnnouncer, useValue: {announce: vi.fn()}},
      ],
    });
    http = TestBed.inject(HttpTestingController);

    harness = await RouterTestingHarness.create(url);
    await flushQueryAsync();
    return harness;
  }

  function statsRequests() {
    return http.match(request => request.url.startsWith(STATS_URL)).map(({request}) => request);
  }

  function host(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function moveButton(chartName: string, direction: 'up' | 'down'): HTMLButtonElement {
    return host().querySelector(`button[aria-label="Move ${chartName} ${direction}"]`) as HTMLButtonElement;
  }

  async function startEditing(): Promise<void> {
    (host().querySelector('#stats-page-config-trigger') as HTMLButtonElement).click();
    await flushQueryAsync();
    const editItem = [...document.querySelectorAll<HTMLElement>('app-menu-item')]
      .find(item => item.textContent?.trim() === 'Edit');
    if (!editItem) throw new Error('Expected edit menu item');
    editItem.click();
    await flushQueryAsync();
  }

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    harness?.fixture.destroy();
    localStorage.clear();
  });

  it('narrows every request to the library picked from the app library list', async () => {
    await render('/stats?tab=library');
    const initialUrls = statsRequests().map(request => request.urlWithParams);
    expect(initialUrls).toHaveLength(LIBRARY_STATS_CHARTS.length);
    for (const url of initialUrls) {
      expect(url).toContain(`?tz=${tz}`);
      expect(url).not.toContain('facet=');
    }

    (host().querySelector('#stats-page-library') as HTMLElement).click();
    await flushQueryAsync();
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map(option => option.textContent?.trim())).toEqual(['All Libraries', 'Comics', 'Fiction']);
    options[1].click();
    await flushQueryAsync();
    const urls = statsRequests().map(request => request.urlWithParams);
    expect(urls).toHaveLength(LIBRARY_STATS_CHARTS.length);
    expect(urls.every(url => url.includes('?facet=library:2&'))).toBe(true);

    const tabs = [...host().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    tabs[0].click();
    await flushQueryAsync();

    expect(host().querySelector('#stats-page-library')).not.toBeNull();
    expect(host().querySelectorAll('app-stats-card')).toHaveLength(READING_STATS_CHARTS.length);
    const readingUrls = statsRequests().map(request => request.urlWithParams);
    expect(readingUrls.length).toBeGreaterThan(0);
    expect(readingUrls.every(url => url.includes('?facet=library:2&'))).toBe(true);
  });

  it('restores move button focus after reordering and removal, and remembers the layout', async () => {
    await render('/stats?tab=reading');
    statsRequests();
    await startEditing();

    moveButton('Personal Ratings', 'up').click();
    await flushQueryAsync();

    expect([...host().querySelectorAll('app-stats-card h2')].slice(0, 2).map(title => title.textContent?.trim()))
      .toEqual(['Personal Ratings', 'Reading Session Activity']);
    expect(TestBed.inject(LiveAnnouncer).announce).toHaveBeenCalledWith(`Personal Ratings, 1 of ${READING_STATS_CHARTS.length}`);
    expect(document.activeElement).toBe(moveButton('Personal Ratings', 'down'));

    (host().querySelector('button[aria-label="Remove Personal Ratings"]') as HTMLButtonElement).click();
    await flushQueryAsync();

    expect(host().querySelector('app-stats-card h2')?.textContent?.trim()).toBe('Reading Session Activity');
    expect(document.activeElement).toBe(moveButton('Reading Session Activity', 'down'));
    expect(JSON.parse(localStorage.getItem('readingStatsPreferences') ?? '{}').hidden).toEqual(['reading.personalRating']);
  });

  it('shows the tab named in the address, switches tabs via query params, and keeps edit mode across tab changes', async () => {
    await render('/stats?tab=reading&view=compact');
    const instance = harness.routeDebugElement?.componentInstance;

    expect(host().querySelector('h1')?.textContent?.trim()).toBe('Stats');
    const tabs = () => [...host().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs().map(tab => tab.textContent?.trim())).toEqual(['Reading', 'Library']);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    expect(host().querySelectorAll('app-stats-card')).toHaveLength(READING_STATS_CHARTS.length);
    statsRequests();

    await startEditing();
    expect([...host().querySelectorAll('app-button')].some(btn => btn.textContent?.trim() === 'Done')).toBe(true);

    tabs()[1].click();
    await flushQueryAsync();

    expect(TestBed.inject(Router).url).toBe('/stats?tab=library&view=compact');
    expect(harness.routeDebugElement?.componentInstance).toBe(instance);
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(host().querySelectorAll('app-stats-card')).toHaveLength(LIBRARY_STATS_CHARTS.length);
    expect(statsRequests()).toHaveLength(LIBRARY_STATS_CHARTS.length);
    expect([...host().querySelectorAll('app-button')].some(btn => btn.textContent?.trim() === 'Done')).toBe(true);
    expect(host().querySelector('#stats-page-library')).toBeNull();
  });

  it('opens the Reading tab when the address names no tab', async () => {
    await render('/stats');

    const tabs = [...host().querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs[0].textContent?.trim()).toBe('Reading');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(host().querySelectorAll('app-stats-card')).toHaveLength(READING_STATS_CHARTS.length);
  });

  it('falls back to the permitted tab, cleans the URL, and hides the tab strip when only one tab is permitted', async () => {
    await render('/stats?tab=reading', {canAccessLibraryStats: true, canAccessUserStats: false});

    expect(TestBed.inject(Router).url).toBe('/stats');
    expect(host().querySelector('h1')?.textContent?.trim()).toBe('Library Statistics');
    expect(host().querySelector('[role="tablist"]')).toBeNull();
    expect(host().querySelector('[role="tabpanel"]')).toBeNull();
    expect(host().querySelectorAll('app-stats-card')).toHaveLength(LIBRARY_STATS_CHARTS.length);
  });
});
