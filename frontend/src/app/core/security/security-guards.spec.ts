import {TestBed} from '@angular/core/testing';
import {ActivatedRouteSnapshot, convertToParamMap, type Params, Router, RouterStateSnapshot} from '@angular/router';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {UserService} from '../../features/settings/user-management/user.service';
import {BookdropGuard} from './guards/bookdrop.guard';
import {EditMetadataGuard} from './guards/edit-metdata.guard';
import {ManageLibraryGuard} from './guards/manage-library.guard';
import {StatsGuard} from './guards/stats.guard';

type PermissionFlag =
  | 'canAccessBookdrop'
  | 'canEditMetadata'
  | 'canAccessLibraryStats'
  | 'canManageLibrary'
  | 'canAccessUserStats';

function createUser(permissionFlag: PermissionFlag, value: boolean, admin = false) {
  return {
    permissions: {
      admin,
      canAccessBookdrop: permissionFlag === 'canAccessBookdrop' ? value : false,
      canEditMetadata: permissionFlag === 'canEditMetadata' ? value : false,
      canAccessLibraryStats: permissionFlag === 'canAccessLibraryStats' ? value : false,
      canManageLibrary: permissionFlag === 'canManageLibrary' ? value : false,
      canAccessUserStats: permissionFlag === 'canAccessUserStats' ? value : false,
    }
  };
}

describe('security guards', () => {
  const route = {
    queryParams: {},
    queryParamMap: convertToParamMap({}),
  } as ActivatedRouteSnapshot;
  const state = {} as RouterStateSnapshot;
  const router = {
    navigate: vi.fn(() => Promise.resolve(true)),
    createUrlTree: vi.fn((commands: unknown[], extras?: unknown) => ({commands, extras})),
  };
  const userService = {
    currentUser: vi.fn(),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    router.navigate.mockClear();
    router.createUrlTree.mockClear();
    userService.currentUser.mockReset();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {provide: Router, useValue: router},
        {provide: UserService, useValue: userService},
      ]
    });
  });

  function expectGuardAllows(
    permissionFlag: PermissionFlag,
    guard: (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => unknown
  ): void {
    userService.currentUser.mockReturnValue(createUser(permissionFlag, true));

    const result = TestBed.runInInjectionContext(() => guard(route, state));

    expect(result).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  }

  function expectGuardAllowsAdmin(
    permissionFlag: PermissionFlag,
    guard: (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => unknown
  ): void {
    userService.currentUser.mockReturnValue(createUser(permissionFlag, false, true));

    const result = TestBed.runInInjectionContext(() => guard(route, state));

    expect(result).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  }

  function expectGuardRedirects(
    permissionFlag: PermissionFlag,
    guard: (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => unknown
  ): void {
    userService.currentUser.mockReturnValue(createUser(permissionFlag, false));

    const result = TestBed.runInInjectionContext(() => guard(route, state));

    expect(result).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/dashboard']);
  }

  it('allows bookdrop access for admins and users with the explicit permission', () => {
    expectGuardAllows('canAccessBookdrop', BookdropGuard);
    expectGuardAllowsAdmin('canAccessBookdrop', BookdropGuard);
  });

  it('redirects bookdrop access when the user lacks permission', () => {
    expectGuardRedirects('canAccessBookdrop', BookdropGuard);
  });

  it('allows metadata editing for admins and users with the explicit permission', () => {
    expectGuardAllows('canEditMetadata', EditMetadataGuard);
    expectGuardAllowsAdmin('canEditMetadata', EditMetadataGuard);
  });

  it('redirects metadata editing when the user lacks permission', () => {
    expectGuardRedirects('canEditMetadata', EditMetadataGuard);
  });

  it('allows library management for admins and users with the explicit permission', () => {
    expectGuardAllows('canManageLibrary', ManageLibraryGuard);
    expectGuardAllowsAdmin('canManageLibrary', ManageLibraryGuard);
  });

  it('redirects library management when the user lacks permission', () => {
    expectGuardRedirects('canManageLibrary', ManageLibraryGuard);
  });

  it('allows stats for admins and users with either stats permission', () => {
    expectGuardAllows('canAccessLibraryStats', StatsGuard);
    expectGuardAllows('canAccessUserStats', StatsGuard);
    expectGuardAllowsAdmin('canAccessLibraryStats', StatsGuard);
  });

  it('redirects stats when the user lacks both permissions', () => {
    expectGuardRedirects('canAccessLibraryStats', StatsGuard);
  });

  it('strips an unpermitted or invalid stats tab query param while preserving other params', () => {
    userService.currentUser.mockReturnValue(createUser('canAccessLibraryStats', true));
    const queryParams: Params = {tab: 'reading', view: 'compact'};
    const tabRoute = {
      queryParams,
      queryParamMap: convertToParamMap(queryParams),
    } as ActivatedRouteSnapshot;

    const result = TestBed.runInInjectionContext(() => StatsGuard(tabRoute, state));

    expect(result).toEqual({
      commands: ['/stats'],
      extras: {queryParams: {tab: null, view: 'compact'}},
    });
  });
});
