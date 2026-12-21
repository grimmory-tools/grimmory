import { Component, computed, Signal, signal, WritableSignal } from '@angular/core';
import { CdkOverlayOrigin } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageService } from '@openng/optimus-ui/api';

import { getTranslocoModule } from '../../../core/testing/transloco-testing';
import {createQueryClientHarness, flushQueryAsync} from '../../../core/testing/query-testing';
import { BookDialogHelperService } from '../../../features/book/service/book-dialog-helper.service';
import { LibraryHealthService } from '../../../features/book/service/library-health.service';
import { LibraryService } from '../../../features/book/service/library.service';
import { ShelfService } from '../../../features/book/service/shelf.service';
import { MagicShelfService } from '../../../features/magic-shelf/service/magic-shelf.service';
import { type SaveUserSettingsVariables, UserService } from '../../../features/settings/user-management/user.service';
import { SAVE_USER_SETTINGS_KEY } from '../../../features/settings/user-management/user-query-keys';
import { CommandPaletteService } from '../../../features/command-palette/command-palette.service';
import { BookdropFileService } from '../../../features/bookdrop/service/bookdrop-file.service';
import { AuthService } from '../../service/auth.service';
import { MetadataBatchProgressNotification, MetadataBatchStatus } from '../../model/metadata-batch-progress.model';
import { MetadataProgressService } from '../../service/metadata-progress.service';
import { LibraryImportProgressService } from '../../service/library-import-progress.service';
import { AppVersion, VersionService } from '../../service/version.service';
import { DialogLauncherService } from '../../services/dialog-launcher.service';
import { LayoutService } from '../layout.service';
import { AppThemeService } from '../../service/app-theme.service';
import type { AppearancePreference } from '../../model/app-state.model';

import { AppSidebarComponent } from './app.sidebar.component';
import type { SidebarSettings } from './sidebar-layout';

@Component({ template: '' })
class BlankPageComponent {}

interface TestUser {
  id?: number;
  name: string;
  username: string;
  permissions: Record<string, boolean>;
  userSettings?: SidebarSettings;
}

describe('AppSidebarComponent', () => {
  let fixture: ComponentFixture<AppSidebarComponent>;
  let component: AppSidebarComponent;
  let commandPaletteService: { open: ReturnType<typeof vi.fn> };
  let currentUser: WritableSignal<TestUser | null>;
  let saveUserSettings: ReturnType<typeof vi.fn<(variables: SaveUserSettingsVariables) => Promise<void>>>;
  let versionInfo: BehaviorSubject<AppVersion>;
  let activeTasks$: BehaviorSubject<Record<string, MetadataBatchProgressNotification>>;
  let progressUpdates$: BehaviorSubject<MetadataBatchProgressNotification>;
  let pendingCount: WritableSignal<number>;
  let hasActiveImport: WritableSignal<boolean>;
  let setAppearancePreference: ReturnType<typeof vi.fn>;
  let appState: WritableSignal<{ appearancePreference: AppearancePreference }>;
  let dialogLauncher: Record<string, ReturnType<typeof vi.fn>>;
  let shelfCreator: { openShelfCreatorDialog: ReturnType<typeof vi.fn> };
  const sidebarCollapsed = signal(false);
  const isDesktop = signal(true);
  const currentPath = signal('/dashboard');
  const layoutService = {
    sidebarCollapsed,
    sidebarEditing: signal(false),
    isDesktop,
    currentPath,
    desktopSidebarCollapsed: computed(() => isDesktop() && sidebarCollapsed()),
    closeMobileSidebar: vi.fn(),
    areSidebarCountsVisible: () => false,
    isSidebarExpanded: () => true,
  };

  beforeEach(() => {
    commandPaletteService = { open: vi.fn() };
    currentUser = signal<TestUser | null>(null);
    saveUserSettings = vi.fn((_variables: SaveUserSettingsVariables) => Promise.resolve());
    versionInfo = new BehaviorSubject<AppVersion>({ current: '1.2.3', latest: '1.2.3' });
    activeTasks$ = new BehaviorSubject<Record<string, MetadataBatchProgressNotification>>({});
    progressUpdates$ = new BehaviorSubject<MetadataBatchProgressNotification>({
      taskId: 'initial',
      completed: 0,
      total: 1,
      message: 'idle',
      status: MetadataBatchStatus.COMPLETED,
      review: false,
    });
    pendingCount = signal(0);
    hasActiveImport = signal(false);
    appState = signal({ appearancePreference: 'system' });
    setAppearancePreference = vi.fn((appearancePreference: AppearancePreference) => {
      appState.update(state => ({...state, appearancePreference}));
    });
    dialogLauncher = {
      openLibraryCreateDialog: vi.fn(() => Promise.resolve(null)),
      openMagicShelfCreateDialog: vi.fn(() => Promise.resolve(null)),
      openFileUploadDialog: vi.fn(() => Promise.resolve(null)),
    };
    shelfCreator = { openShelfCreatorDialog: vi.fn(() => Promise.resolve(null)) };

    TestBed.configureTestingModule({
      imports: [AppSidebarComponent, getTranslocoModule({ preloadLangs: true })],
      providers: [
        ...createQueryClientHarness().providers,
        provideRouter([{ path: '**', component: BlankPageComponent }]),
        { provide: LibraryService, useValue: { libraries: signal([]) } },
        { provide: LibraryHealthService, useValue: { isUnhealthy: vi.fn(() => false) } },
        { provide: ShelfService, useValue: { shelves: signal([]) } },
        { provide: DialogLauncherService, useValue: dialogLauncher },
        { provide: CommandPaletteService, useValue: commandPaletteService },
        { provide: BookDialogHelperService, useValue: shelfCreator },
        { provide: AuthService, useValue: { logout: vi.fn(), isAuthenticated: () => false, token: signal(null) } },
        { provide: MetadataProgressService, useValue: { activeTasks$, progressUpdates$ } },
        { provide: BookdropFileService, useValue: { pendingCount, hasPendingFiles: computed(() => pendingCount() > 0) } },
        { provide: LibraryImportProgressService, useValue: { hasActiveImport } },
        { provide: VersionService, useValue: { getVersion: vi.fn(() => versionInfo) } },
        { provide: LayoutService, useValue: layoutService },
        { provide: UserService, useValue: {
          currentUser,
          saveUserSettings: () => ({ mutationKey: SAVE_USER_SETTINGS_KEY, mutationFn: saveUserSettings }),
        } },
        { provide: MagicShelfService, useValue: { shelves: signal([]) } },
        { provide: MessageService, useValue: { add: vi.fn() } },
        {
          provide: AppThemeService,
          useValue: {
            appState,
            appearancePreference: computed(() => appState().appearancePreference),
            setAppearancePreference,
          },
        },
      ],
    });

    layoutService.isDesktop.set(true);
    layoutService.currentPath.set('/dashboard');
    layoutService.closeMobileSidebar.mockReset();
    layoutService.sidebarEditing.set(false);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('rendered', () => {
    beforeEach(() => {
      fixture = TestBed.createComponent(AppSidebarComponent);
    });

    const sectionCreateButtons = (): HTMLButtonElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('[appSidebarSection] button[aria-label^="Create"]'));

    it('shows a create button on each section the user can add to, including an empty Libraries section', async () => {
      currentUser.set({ name: 'Admin', username: 'admin', permissions: { admin: true }, userSettings: {} });
      await fixture.whenStable();

      const buttons = sectionCreateButtons();
      expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
        'Create Library',
        'Create New Shelf',
        'Create Magic Shelf',
      ]);

      buttons[0].click();
      buttons[1].click();
      buttons[2].click();
      expect(dialogLauncher['openLibraryCreateDialog']).toHaveBeenCalled();
      expect(shelfCreator.openShelfCreatorDialog).toHaveBeenCalled();
      expect(dialogLauncher['openMagicShelfCreateDialog']).toHaveBeenCalled();
    });

    it('hides the empty Libraries section from users who cannot create libraries', async () => {
      currentUser.set({ name: 'Reader', username: 'reader', permissions: { canUpload: true }, userSettings: {} });
      await fixture.whenStable();

      expect(sectionCreateButtons().map(button => button.getAttribute('aria-label'))).toEqual([
        'Create New Shelf',
        'Create Magic Shelf',
      ]);
    });

    it('moves focus into the sidebar editor and back to the profile button when editing ends', async () => {
      currentUser.set({ name: 'Admin', username: 'admin', permissions: { admin: true }, userSettings: {} });
      await fixture.whenStable();
      const profile = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button[aria-label="Profile"]'),
      ).at(-1);
      const buttonNamed = (name: string) =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim() === name);

      profile?.click();
      await fixture.whenStable();
      buttonNamed('Edit sidebar')?.click();
      await fixture.whenStable();

      expect(document.activeElement).toBe(fixture.nativeElement.querySelector('app-checkbox input'));

      buttonNamed('Cancel')?.click();
      await fixture.whenStable();

      expect(document.activeElement).toBe(profile);
    });

    it('disables Edit sidebar until a save finishes, even after the sidebar was replaced', async () => {
      let finishSaving = (): void => undefined;
      saveUserSettings.mockReturnValue(new Promise(resolve => { finishSaving = resolve; }));
      currentUser.set({ id: 1, name: 'Admin', username: 'admin', permissions: { admin: true }, userSettings: {} });
      const buttonNamed = (name: string) =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim() === name);
      const openProfileMenu = async () => {
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="Profile"]')?.click();
        await fixture.whenStable();
      };
      await fixture.whenStable();
      await openProfileMenu();
      buttonNamed('Edit sidebar')?.click();
      await fixture.whenStable();
      (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('app-checkbox input')?.click();
      buttonNamed('Save')?.click();
      await flushQueryAsync();

      fixture.destroy();
      fixture = TestBed.createComponent(AppSidebarComponent);
      await fixture.whenStable();
      await openProfileMenu();
      expect(buttonNamed('Edit sidebar')?.disabled).toBe(true);

      finishSaving();
      await flushQueryAsync();
      expect(buttonNamed('Edit sidebar')?.disabled).toBe(false);
    });

    it('renders Settings as a single labelled link that marks the current page', async () => {
      await fixture.whenStable();
      const settingsLinks = (): HTMLAnchorElement[] =>
        Array.from(fixture.nativeElement.querySelectorAll('a[href="/settings"]'));

      expect(settingsLinks().length).toBeGreaterThan(0);
      for (const link of settingsLinks()) {
        expect(link.getAttribute('aria-label')).toBe('Settings');
        expect(link.querySelector('[tabindex]')).toBeNull();
        expect(link.getAttribute('aria-current')).toBeNull();
      }

      await TestBed.inject(Router).navigateByUrl('/settings');
      await fixture.whenStable();

      for (const link of settingsLinks()) {
        expect(link.getAttribute('aria-current')).toBe('page');
      }
    });
  });

  describe('state', () => {
    beforeEach(() => {
      TestBed.overrideComponent(AppSidebarComponent, { set: { template: '' } });

      fixture = TestBed.createComponent(AppSidebarComponent);
      component = fixture.componentInstance;
    });

    it('opens the command palette from the sidebar search trigger', () => {
      component.openSearch();

      expect(commandPaletteService.open).toHaveBeenCalled();
    });

    it('closes the mobile drawer from the sidebar header close action', () => {
      component.closeMobileSidebar();

      expect(layoutService.closeMobileSidebar).toHaveBeenCalled();
    });

    it('opens the notifications overlay from the selected origin', () => {
      const origin = {} as CdkOverlayOrigin;
      const sidebar = component as unknown as {
        notificationsOpen: () => boolean;
        notificationPopoverOrigin: () => CdkOverlayOrigin | null;
        toggleFooterNotificationsPopover(origin: CdkOverlayOrigin): void;
      };

      sidebar.toggleFooterNotificationsPopover(origin);

      expect(sidebar.notificationsOpen()).toBe(true);
      expect(sidebar.notificationPopoverOrigin()).toBe(origin);
    });

    it('closes the notifications overlay when the same origin is toggled again', () => {
      const origin = {} as CdkOverlayOrigin;
      const sidebar = component as unknown as {
        notificationsOpen: () => boolean;
        notificationPopoverOrigin: () => CdkOverlayOrigin | null;
        toggleFooterNotificationsPopover(origin: CdkOverlayOrigin): void;
      };

      sidebar.toggleFooterNotificationsPopover(origin);
      sidebar.toggleFooterNotificationsPopover(origin);

      expect(sidebar.notificationsOpen()).toBe(false);
      expect(sidebar.notificationPopoverOrigin()).toBeNull();
    });

    it('derives user initials from a multi-part display name', () => {
      currentUser.set({ name: 'Alex Bilbie', username: 'alex', permissions: {} });

      expect(component.userInitials()).toBe('AB');
    });

    it('falls back to the first initial when the display name is a single part', () => {
      currentUser.set({ name: '  Cher ', username: 'cher', permissions: {} });

      expect(component.userInitials()).toBe('C');
    });

    it('uses the username when the display name is empty', () => {
      currentUser.set({ name: '', username: 'alex', permissions: {} });

      expect(component.userInitials()).toBe('A');
    });

    it('returns an empty string when no user is signed in', () => {
      currentUser.set(null);

      expect(component.userInitials()).toBe('');
    });

    it('updates the appearance preference without closing the appearance menu', () => {
      const sidebar = component as unknown as {
        appearanceMenuOpen: Signal<boolean>;
        toggleAppearanceMenu(): void;
        updateAppearancePreference(appearancePreference: AppearancePreference): void;
      };

      sidebar.toggleAppearanceMenu();
      sidebar.updateAppearancePreference('dark');

      expect(setAppearancePreference).toHaveBeenCalledWith('dark');
      expect(appState().appearancePreference).toBe('dark');
      expect(sidebar.appearanceMenuOpen()).toBe(true);
    });

    it('normalizes semantic version labels with or without a leading v', () => {
      const sidebar = component as unknown as { appVersionLabel: () => string };

      versionInfo.next({ current: '1.2.3', latest: '1.2.3' });
      expect(sidebar.appVersionLabel()).toBe('v1.2.3');

      versionInfo.next({ current: 'v1.2.3', latest: '1.2.3' });
      expect(sidebar.appVersionLabel()).toBe('v1.2.3');

      versionInfo.next({ current: 'development', latest: 'v1.2.3' });
      expect(sidebar.appVersionLabel()).toBe('development');
    });

    it('compares update versions numerically after normalizing a leading v', () => {
      const sidebar = component as unknown as { updateAvailable: () => boolean };

      versionInfo.next({ current: '1.2.3', latest: 'v1.2.3' });
      expect(sidebar.updateAvailable()).toBe(false);

      versionInfo.next({ current: 'v1.10.0', latest: 'v1.2.0' });
      expect(sidebar.updateAvailable()).toBe(false);

      versionInfo.next({ current: '1.2.3', latest: 'v1.2.4' });
      expect(sidebar.updateAvailable()).toBe(true);
    });

    it('moves the notifications overlay when another origin is selected', () => {
      const firstOrigin = {} as CdkOverlayOrigin;
      const secondOrigin = {} as CdkOverlayOrigin;
      const sidebar = component as unknown as {
        notificationsOpen: () => boolean;
        notificationPopoverOrigin: () => CdkOverlayOrigin | null;
        toggleFooterNotificationsPopover(origin: CdkOverlayOrigin): void;
        toggleHeaderNotificationsPopover(origin: CdkOverlayOrigin): void;
      };

      sidebar.toggleFooterNotificationsPopover(firstOrigin);
      sidebar.toggleHeaderNotificationsPopover(secondOrigin);

      expect(sidebar.notificationsOpen()).toBe(true);
      expect(sidebar.notificationPopoverOrigin()).toBe(secondOrigin);
    });

    it('closes the notifications overlay when Escape is pressed inside the dialog', () => {
      const origin = {} as CdkOverlayOrigin;
      const event = new KeyboardEvent('keydown', { key: 'Escape' });
      const preventDefault = vi.spyOn(event, 'preventDefault');
      const sidebar = component as unknown as {
        notificationsOpen: () => boolean;
        notificationPopoverOrigin: () => CdkOverlayOrigin | null;
        toggleFooterNotificationsPopover(origin: CdkOverlayOrigin): void;
        onNotificationsPopoverKeydown(event: KeyboardEvent): void;
      };

      sidebar.toggleFooterNotificationsPopover(origin);
      sidebar.onNotificationsPopoverKeydown(event);

      expect(preventDefault).toHaveBeenCalled();
      expect(sidebar.notificationsOpen()).toBe(false);
      expect(sidebar.notificationPopoverOrigin()).toBeNull();
    });

    it('aggregates metadata tasks, library imports, and pending bookdrop files into the sidebar badge count', () => {
      const sidebar = component as unknown as {
        completedTaskCount: Signal<number>;
        shouldShowNotificationBadge: Signal<boolean>;
      };

      activeTasks$.next({
        taskA: {
          taskId: 'taskA',
          completed: 1,
          total: 2,
          message: 'Scanning',
          status: MetadataBatchStatus.COMPLETED,
          review: false,
        },
        taskB: {
          taskId: 'taskB',
          completed: 2,
          total: 2,
          message: 'Importing',
          status: MetadataBatchStatus.ERROR,
          review: true,
        },
      });
      pendingCount.set(1);
      hasActiveImport.set(true);

      expect(sidebar.completedTaskCount()).toBe(4);
      expect(sidebar.shouldShowNotificationBadge()).toBe(true);
    });

    it('hides the badge while metadata progress is actively running', () => {
      const sidebar = component as unknown as {
        shouldShowNotificationBadge: Signal<boolean>;
      };

      activeTasks$.next({
        taskA: {
          taskId: 'taskA',
          completed: 1,
          total: 3,
          message: 'Updating metadata',
          status: MetadataBatchStatus.IN_PROGRESS,
          review: false,
        },
      });
      progressUpdates$.next({
        taskId: 'taskA',
        completed: 1,
        total: 3,
        message: 'Updating metadata',
        status: MetadataBatchStatus.IN_PROGRESS,
        review: false,
      });

      expect(sidebar.shouldShowNotificationBadge()).toBe(false);
    });

    it('shows hidden items while editing, discards edits on cancel, and ends editing once saved', async () => {
      currentUser.set({
        id: 1,
        name: 'Admin',
        username: 'admin',
        permissions: {},
        userSettings: {
          sidebarLayout: { main: { order: [], hidden: ['notebook'] } },
        },
      });
      const sidebar = component as unknown as {
        startEditingSidebar(): void;
        onToggleSectionItemHidden(sectionId: string, itemId: string): void;
        endSidebarEdit(): void;
        saveSidebar(): void;
      };
      const homeIds = () =>
        component.sections().find(section => section.id === 'main')?.items.map(item => item.id) ?? [];

      expect(homeIds()).not.toContain('notebook');

      sidebar.startEditingSidebar();
      expect(homeIds()).toContain('notebook');

      sidebar.onToggleSectionItemHidden('main', 'notebook');
      sidebar.endSidebarEdit();
      expect(homeIds()).not.toContain('notebook');
      expect(saveUserSettings).not.toHaveBeenCalled();

      sidebar.startEditingSidebar();
      sidebar.onToggleSectionItemHidden('main', 'notebook');

      sidebar.saveSidebar();
      expect(component.layoutService.sidebarEditing()).toBe(true);
      await flushQueryAsync();

      expect(saveUserSettings.mock.calls.map(([variables]) => variables)).toEqual([
        { userId: 1, settings: { sidebarLayout: { main: { order: [], hidden: [] } } } },
      ]);
      expect(component.layoutService.sidebarEditing()).toBe(false);
    });

    it('resets the draft to the default layout and ends editing when the sidebar is destroyed', async () => {
      currentUser.set({
        id: 1,
        name: 'Admin',
        username: 'admin',
        permissions: {},
        userSettings: {
          sidebarLayout: { main: { order: [], hidden: ['notebook'] } },
        },
      });
      const sidebar = component as unknown as {
        startEditingSidebar(): void;
        resetSidebarDraft(): void;
        saveSidebar(): void;
      };

      sidebar.startEditingSidebar();
      sidebar.resetSidebarDraft();
      sidebar.saveSidebar();
      await flushQueryAsync();
      const oldestFirst = { field: 'id', order: 'asc' };
      expect(saveUserSettings.mock.calls[0][0].settings).toEqual({
        sidebarLibrarySorting: oldestFirst,
        sidebarShelfSorting: oldestFirst,
        sidebarMagicShelfSorting: oldestFirst,
        sidebarLayout: {},
      });

      sidebar.startEditingSidebar();
      fixture.destroy();
      expect(layoutService.sidebarEditing()).toBe(false);
    });

    it('keeps the edits for a retry when saving fails', async () => {
      currentUser.set({ id: 1, name: 'Admin', username: 'admin', permissions: {}, userSettings: {} });
      const sidebar = component as unknown as {
        startEditingSidebar(): void;
        onToggleSectionItemHidden(sectionId: string, itemId: string): void;
        saveSidebar(): void;
      };
      saveUserSettings.mockRejectedValueOnce(new Error('offline'));

      sidebar.startEditingSidebar();
      sidebar.onToggleSectionItemHidden('main', 'notebook');
      sidebar.saveSidebar();
      await flushQueryAsync();
      expect(layoutService.sidebarEditing()).toBe(true);

      sidebar.saveSidebar();
      await flushQueryAsync();
      expect(saveUserSettings.mock.calls[1][0]).toEqual(saveUserSettings.mock.calls[0][0]);
      expect(layoutService.sidebarEditing()).toBe(false);
    });
  });
});
