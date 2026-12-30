import {signal, type WritableSignal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {ActivatedRoute, convertToParamMap, NavigationSkipped, NavigationSkippedCode, Router, type Event as RouterEvent} from '@angular/router';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {BehaviorSubject, of, Subject} from 'rxjs';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {createAuthServiceStub, createQueryClientHarness} from '../../../../core/testing/query-testing';
import {LayoutService} from '../../../../shared/layout/layout.service';
import {AuthService} from '../../../../shared/service/auth.service';
import {BookDialogHelperService} from '../../../book/service/book-dialog-helper.service';
import {UserService} from '../../../settings/user-management/user.service';
import {BookMetadataCenterComponent} from './book-metadata-center.component';
import {TranslocoService} from '@jsverse/transloco';

describe('BookMetadataCenterComponent', () => {
  let currentUserSignal: WritableSignal<{permissions?: {admin?: boolean; canEditMetadata?: boolean}} | null>;
  let queryParamMapSubject: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let routerNavigate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    const queryClientHarness = createQueryClientHarness();

    currentUserSignal = signal({permissions: {admin: true, canEditMetadata: true}});
    queryParamMapSubject = new BehaviorSubject(convertToParamMap({}));
    routerNavigate = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        ...queryClientHarness.providers,
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: new BehaviorSubject(convertToParamMap({bookId: '1'})),
            queryParamMap: queryParamMapSubject.asObservable(),
            snapshot: {queryParamMap: convertToParamMap({})},
          }
        },
        {provide: Router, useValue: {navigate: routerNavigate}},
        {provide: AuthService, useValue: createAuthServiceStub()},
        {provide: UserService, useValue: {currentUser: currentUserSignal}},
        {provide: TranslocoService, useValue: {translate: (key: string) => key, selectTranslate: (key: string) => of(key)}},
        {provide: BookDialogHelperService, useValue: {}},
        {provide: LayoutService, useValue: {isDesktop: signal(true)}},
      ],
    });
  });

  it('falls back to the view tab when the query param is invalid', () => {
    queryParamMapSubject.next(convertToParamMap({tab: 'missing'}));
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());

    expect(component.activeTab()).toBe('view');
  });

  it('falls back to the view tab when the user cannot open the requested tab', () => {
    currentUserSignal.set({permissions: {admin: false, canEditMetadata: false}});
    queryParamMapSubject.next(convertToParamMap({tab: 'edit'}));
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());

    expect(component.activeTab()).toBe('view');
  });

  it('closes the dialog when a link inside it points at the page already open', () => {
    const events = new Subject<RouterEvent>();
    const close = vi.fn();
    TestBed.overrideProvider(Router, {useValue: {navigate: routerNavigate, events}});
    TestBed.overrideProvider(DynamicDialogRef, {useValue: {close}});
    TestBed.overrideProvider(DynamicDialogConfig, {useValue: {data: {bookId: 1}}});
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());
    component.ngOnInit();

    events.next(new NavigationSkipped(1, '/library/1/books', 'same url', NavigationSkippedCode.IgnoredSameUrlNavigation));

    expect(close).toHaveBeenCalledOnce();
  });

  it('opens a book\'s tab inside the dialog instead of navigating away', () => {
    TestBed.overrideProvider(DynamicDialogConfig, {useValue: {data: {bookId: 1}}});
    const component = TestBed.runInInjectionContext(() => new BookMetadataCenterComponent());

    component.open(2, 'edit');

    expect(component.activeTab()).toBe('edit');
    expect(routerNavigate).not.toHaveBeenCalled();
  });
});
