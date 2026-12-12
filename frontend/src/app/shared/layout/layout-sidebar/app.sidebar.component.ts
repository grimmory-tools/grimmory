import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {injectQuery} from '@tanstack/angular-query';
import {lastValueFrom} from 'rxjs';
import {map} from 'rxjs/operators';
import {API_CONFIG} from '../../../core/config/api-config';
import {QUERY_DEFAULTS} from '../../../core/data/query-transport';
import {bookQueryKeys} from '../../../features/book/data/book-query-keys';
import {BookQueryService} from '../../../features/book/data/book-query.service';
import {AuthorQueryService} from '../../../features/author/data/author-query.service';
import type {AuthorQueryFacetKey, AuthorQuerySortKey} from '../../../features/author/data/author-query-params';
import type {BrowseCollectionFilterParams, BrowsePageParams} from '../../../core/data/browse-query-params';
import type {BookQueryFacetKey} from '../../../features/book/data/book-query-params';
import type {BookBrowseScope} from '../../../features/book/browse/book-browse-scope';
import {browseFacetEntries} from '../../browse/facets';
import { Router, RouterLink } from '@angular/router';
import { AppSidebarSectionComponent } from './app.sidebar-section.component';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { BookDialogHelperService } from '../../../features/book/service/book-dialog-helper.service';
import { UnifiedNotificationBoxComponent } from '../../components/unified-notification-popover/unified-notification-popover-component';
import { AppButtonDirective } from '../../components/button/app-button.directive';
import {
  LucideArrowUpRight,
  LucideBell,
  LucideChartColumn,
  LucideCheck,
  LucideChevronDown,
  LucideCircleQuestionMark,
  LucideDynamicIcon,
  LucideLogOut,
  LucidePalette,
  LucidePanelLeftClose,
  LucidePanelLeftOpen,
  LucidePlus,
  LucideSearch,
  LucideSettings,
  LucideUpload,
  LucideUserPen,
  LucideX,
} from '@lucide/angular';
import { LibraryService } from '../../../features/book/service/library.service';
import { LibraryHealthService } from '../../../features/book/service/library-health.service';
import { ShelfService } from '../../../features/book/service/shelf.service';
import { UserService } from '../../../features/settings/user-management/user.service';
import { MagicShelfService } from '../../../features/magic-shelf/service/magic-shelf.service';
import { DialogLauncherService } from '../../services/dialog-launcher.service';
import { CommandPaletteService } from '../../../features/command-palette/command-palette.service';
import { AuthService } from '../../service/auth.service';
import { LayoutService } from '../layout.service';
import { TranslocoDirective, TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { toSignal } from '@angular/core/rxjs-interop';
import { SidebarSection } from '../navigation/nav-item.model';
import {
  buildHomeSection,
  buildLibrarySection,
  buildMagicShelfSection,
  buildShelfSection,
  buildToolsSection,
} from './sidebar-sections';
import { VersionService } from '../../service/version.service';
import { MetadataProgressService } from '../../service/metadata-progress.service';
import { BookdropFileService } from '../../../features/bookdrop/service/bookdrop-file.service';
import { MetadataBatchStatus } from '../../model/metadata-batch-progress.model';
import { LibraryImportProgressService } from '../../service/library-import-progress.service';
import { AppThemeService } from '../../service/app-theme.service';
import type { AppearancePreference } from '../../model/app-state.model';
import { APPEARANCE_OPTIONS } from '../theme/appearance-options';
import {AppMenuComponent} from '../../ui/menu/app-menu.component';
import {AppMenuItemComponent} from '../../ui/menu/app-menu-item.component';
import {AppMenuTriggerDirective} from '../../ui/menu/app-menu-trigger.directive';
import {AppTooltipDirective} from '../../ui/tooltip/app-tooltip.directive';

const FOOTER_ACTION_BASE_CLASS =
  'group/footer-action relative flex h-9 min-h-9 min-w-0 flex-1 basis-0 cursor-pointer ' +
  'items-center justify-center gap-2 rounded-md border-0 bg-transparent px-0 py-2 ' +
  'text-left text-app-base no-underline transition-[background-color,padding] duration-200 ' +
  'ease-in-out hover:bg-surface-hover focus-visible:inset-ring focus-visible:inset-ring-primary/50 ' +
  'focus-visible:outline-none aria-[current=page]:bg-active-surface! aria-[current=page]:text-primary-text! ' +
  'group-data-[collapsed]/sidebar:flex-none group-data-[collapsed]/sidebar:justify-start ' +
  'group-data-[collapsed]/sidebar:py-2 group-data-[collapsed]/sidebar:pr-1.5 ' +
  'group-data-[collapsed]/sidebar:pl-2 motion-reduce:transition-none ' +
  'mobile-shell:h-auto mobile-shell:min-h-16 mobile-shell:flex-col mobile-shell:gap-1 ' +
  'mobile-shell:rounded-lg mobile-shell:bg-card mobile-shell:px-0.5 mobile-shell:py-2 ' +
  'mobile-shell:hover:bg-surface-hover';

const USER_MENU_ITEM_BASE_CLASS =
  'flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-sm border-0 ' +
  'bg-transparent px-2.5 py-1 text-left text-app-base no-underline ' +
  'focus-visible:inset-ring focus-visible:inset-ring-primary/50 focus-visible:outline-none ' +
  'aria-disabled:pointer-events-none aria-disabled:cursor-not-allowed aria-disabled:text-text-secondary ' +
  'mobile-shell:min-h-10 mobile-shell:gap-2.5 mobile-shell:px-3 mobile-shell:py-2';

const DOCUMENTATION_URL = 'https://grimmory.org/docs/getting-started';
// Keyed under book collections so every book change refreshes this count.
const SERIES_COUNT_QUERY_KEY = [...bookQueryKeys.collections(), 'series-count'] as const;
const UNFILTERED_BOOKS: BrowseCollectionFilterParams<BookQueryFacetKey> = {facets: {}};
const ALL_AUTHORS: BrowsePageParams<AuthorQueryFacetKey, AuthorQuerySortKey> = {facets: {}, sort: [], size: 1};
type SidebarCountFacet = 'library' | 'shelf' | 'shelf_status';
const isSidebarCountFacet = (key: string): key is SidebarCountFacet =>
  key === 'library' || key === 'shelf' || key === 'shelf_status';
const ABOVE_ALIGN_LEFT: ConnectedPosition[] = [
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -8 },
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 8 },
];
const RIGHT_ALIGN_TOP: ConnectedPosition[] = [
  { originX: 'end', originY: 'top', overlayX: 'start', overlayY: 'top', offsetX: 8 },
  { originX: 'end', originY: 'bottom', overlayX: 'start', overlayY: 'bottom', offsetX: 8 },
  { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'top', offsetX: -8 },
  { originX: 'start', originY: 'bottom', overlayX: 'end', overlayY: 'bottom', offsetX: -8 },
];
const ABOVE_ALIGN_CENTER: ConnectedPosition[] = [
  { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom', offsetY: -8 },
  { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: 8 },
];
const BELOW_ALIGN_CENTER: ConnectedPosition[] = [
  { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: 8 },
  { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom', offsetY: -8 },
];

function computeInitials(name: string | null | undefined, username: string | null | undefined): string {
  const source = (name?.trim() || username?.trim() || '').trim();
  if (!source) return '';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return parts[0][0].toUpperCase();
}

function detectSearchShortcut(userAgent: string): string {
  return /Mac|iPhone|iPad|iPod/i.test(userAgent) ? '⌘K' : 'Ctrl+K';
}

type SemanticVersion = readonly [number, number, number];

function parseSemanticVersion(version: string | undefined): SemanticVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version?.trim() ?? '');
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function formatVersionLabel(version: string): string {
  const value = version.trim();
  if (!value) return 'unknown';
  const semanticVersion = parseSemanticVersion(value);
  return semanticVersion ? `v${semanticVersion.join('.')}` : value;
}

function isSemanticVersion(version: string | undefined): boolean {
  return parseSemanticVersion(version) !== null;
}

function isNewerVersion(latest: string | undefined, current: string | undefined): boolean {
  const latestVersion = parseSemanticVersion(latest);
  const currentVersion = parseSemanticVersion(current);
  if (!latestVersion || !currentVersion) return false;

  if (latestVersion[0] !== currentVersion[0]) return latestVersion[0] > currentVersion[0];
  if (latestVersion[1] !== currentVersion[1]) return latestVersion[1] > currentVersion[1];
  return latestVersion[2] > currentVersion[2];
}

@Component({
  selector: 'app-sidebar',
  imports: [
    AppSidebarSectionComponent,
    AppButtonDirective,
    LucideArrowUpRight,
    LucideBell,
    LucideChartColumn,
    LucideCheck,
    LucideChevronDown,
    LucideCircleQuestionMark,
    LucideDynamicIcon,
    LucideLogOut,
    LucidePalette,
    LucidePanelLeftClose,
    LucidePanelLeftOpen,
    LucidePlus,
    LucideSearch,
    LucideSettings,
    LucideUpload,
    LucideUserPen,
    LucideX,
    AppMenuComponent,
    AppMenuItemComponent,
    AppMenuTriggerDirective,
    AppTooltipDirective,
    UnifiedNotificationBoxComponent,
    RouterLink,
    TranslocoDirective,
    TranslocoPipe,
    CdkTrapFocus,
    CdkConnectedOverlay,
    CdkOverlayOrigin,
  ],
  templateUrl: './app.sidebar.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarComponent {
  private readonly libraryService = inject(LibraryService);
  private readonly libraryHealthService = inject(LibraryHealthService);
  private readonly shelfService = inject(ShelfService);
  protected readonly dialogLauncherService = inject(DialogLauncherService);
  private readonly commandPaletteService = inject(CommandPaletteService);
  protected readonly bookDialogHelperService = inject(BookDialogHelperService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  readonly layoutService = inject(LayoutService);
  private readonly userService = inject(UserService);
  private readonly versionService = inject(VersionService);
  private readonly magicShelfService = inject(MagicShelfService);
  private readonly http = inject(HttpClient);
  private readonly bookQuery = inject(BookQueryService);
  private readonly authorQuery = inject(AuthorQueryService);
  private readonly t = inject(TranslocoService);
  private readonly metadataProgressService = inject(MetadataProgressService);
  private readonly bookdropFileService = inject(BookdropFileService);
  private readonly libraryImportProgressService = inject(LibraryImportProgressService);
  private readonly themeService = inject(AppThemeService);

  protected readonly mobileLandscapeActionClass =
    'hidden shrink-0 cursor-pointer items-center justify-center rounded-full border-0 ' +
    'bg-transparent p-0 text-text no-underline transition-colors duration-150 ' +
    'hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:inset-ring ' +
    'focus-visible:inset-ring-primary/50 focus-visible:outline-none ' +
    'aria-[current=page]:bg-active-surface aria-[current=page]:text-primary-text ' +
    'motion-reduce:transition-none mobile-shell:landscape:inline-flex mobile-shell:landscape:size-10';
  protected readonly notificationBadgeClass =
    'pointer-events-none absolute -top-1 -right-1 z-1 h-3.5 min-w-3.5 rounded-full ' +
    'bg-primary px-1 text-center text-app-xs leading-3.5 font-bold text-primary-contrast';
  protected readonly footerActionClass = `${FOOTER_ACTION_BASE_CLASS} text-text`;
  protected readonly footerPrimaryActionClass = `${FOOTER_ACTION_BASE_CLASS} text-primary hover:text-primary`;
  protected readonly footerActionIconClass = 'size-4 shrink-0';
  protected readonly footerActionLabelClass =
    'hidden mobile-shell:inline-flex mobile-shell:text-center mobile-shell:text-app-sm ' +
    'mobile-shell:leading-tight mobile-shell:wrap-anywhere mobile-shell:whitespace-normal ' +
    'mobile-shell:text-balance mobile-shell:text-text-secondary ' +
    'mobile-shell:group-aria-[current=page]/footer-action:text-inherit';
  protected readonly userMenuActionClass =
    `${USER_MENU_ITEM_BASE_CLASS} text-text hover:bg-surface-hover focus-visible:bg-surface-hover`;
  protected readonly userMenuAppearanceOptionClass =
    `${this.userMenuActionClass} aria-pressed:text-primary! aria-pressed:[&_svg]:text-primary!`;
  protected readonly userMenuLogoutClass =
    `${USER_MENU_ITEM_BASE_CLASS} text-red-400 hover:bg-danger/12 focus-visible:bg-danger/12`;

  readonly currentUser = this.userService.currentUser;
  protected readonly activeLang = toSignal(this.t.langChanges$, { initialValue: this.t.getActiveLang() });
  protected readonly versionInfo = toSignal(this.versionService.getVersion(), { initialValue: null });
  protected readonly appVersionLabel = computed(() => formatVersionLabel(this.versionInfo()?.current ?? '...'));
  protected readonly updateAvailable = computed(() => {
    const version = this.versionInfo();
    return isSemanticVersion(version?.current)
      && isSemanticVersion(version?.latest)
      && isNewerVersion(version?.latest, version?.current);
  });
  private readonly translate = (key: string): string => this.t.translate(key);
  protected readonly userPopoverOpen = signal(false);
  protected readonly userPopoverOrigin = signal<CdkOverlayOrigin | null>(null);
  protected readonly appearanceMenuOpen = signal(false);
  protected readonly appearanceOptions = APPEARANCE_OPTIONS;
  protected readonly selectedAppearancePreference = this.themeService.appearancePreference;
  protected readonly selectedAppearanceLabel = computed(() => {
    this.activeLang();
    const selectedOption = APPEARANCE_OPTIONS.find(option => option.value === this.selectedAppearancePreference());
    return selectedOption ? this.translate(selectedOption.labelKey) : '';
  });
  protected readonly canAccessReadingStats = computed(() => {
    const user = this.currentUser();
    return !!user && (user.permissions.admin || user.permissions.canAccessUserStats);
  });
  protected readonly canUploadBooks = computed(() => {
    const user = this.currentUser();
    return !!user && (user.permissions.admin || user.permissions.canUpload);
  });
  protected readonly isSettingsActive = computed(() => this.layoutService.currentPath() === '/settings');

  readonly searchShortcutLabel = detectSearchShortcut(
    typeof navigator !== 'undefined' ? navigator.userAgent : ''
  );

  private readonly homeCountsEnabled = computed(() =>
    this.authService.isAuthenticated() && this.layoutService.areSidebarCountsVisible('home'));
  // Temporary: Using the /app/ endpoint until the new one is ready. It works for now, easy enough to swap when ready.
  private readonly seriesCountQuery = injectQuery(() => ({
    queryKey: SERIES_COUNT_QUERY_KEY,
    queryFn: () => lastValueFrom(this.http
      .get<{totalElements: number}>(`${API_CONFIG.BASE_URL}/api/v1/app/series`, {params: {page: 0, size: 1}})
      .pipe(map(response => response.totalElements))),
    enabled: this.homeCountsEnabled(),
    ...QUERY_DEFAULTS,
  }));
  private readonly authorCountQuery = injectQuery(() => ({
    ...this.authorQuery.page(ALL_AUTHORS),
    select: page => page.page.totalElements,
    enabled: this.homeCountsEnabled(),
  }));

  private readonly facetCounts = {
    library: this.facetCountsQuery('library', ['library']),
    shelf: this.facetCountsQuery('shelf', ['shelf', 'magicShelf']),
    shelf_status: this.facetCountsQuery('shelf_status', ['home', 'shelf']),
  };

  private facetCountsQuery(facet: SidebarCountFacet, sections: readonly string[]) {
    return injectQuery(() => ({
      ...this.bookQuery.facet(facet, UNFILTERED_BOOKS),
      enabled: this.authService.isAuthenticated()
        && sections.some(section => this.layoutService.areSidebarCountsVisible(section)),
    }));
  }

  private bookCount(scope: BookBrowseScope | null): number | undefined {
    if (scope === null) {
      return this.facetTotal('shelf_status');
    }
    const countFacet = browseFacetEntries(scope.facets, isSidebarCountFacet).at(0);
    return countFacet === undefined ? undefined : this.facetTotal(countFacet[0], countFacet[1].include);
  }

  private facetTotal(facet: SidebarCountFacet, values?: readonly string[]): number | undefined {
    return this.facetCounts[facet].data()?.values
      .filter(value => values === undefined || values.includes(value.value))
      .reduce((total, value) => total + value.count, 0);
  }

  readonly sections = computed<SidebarSection[]>(() => {
    this.activeLang();
    return [
      ...buildHomeSection(this.translate, {
        series: this.seriesCountQuery.data() ?? 0,
        authors: this.authorCountQuery.data() ?? 0,
      }),
      ...buildLibrarySection(
        this.libraryService.libraries(),
        this.layoutService.librarySort(),
        this.translate,
        { health: this.libraryHealthService },
      ),
      ...buildShelfSection(
        this.shelfService.shelves(),
        this.layoutService.shelfSort(),
        this.translate,
      ),
      ...buildMagicShelfSection(
        this.magicShelfService.shelves(),
        this.layoutService.magicShelfSort(),
        this.translate,
      ),
      ...buildToolsSection(this.translate, this.currentUser()?.permissions ?? {}),
    ].map(section => ({
      ...section,
      items: section.items.map(item =>
        item.bookScope === undefined ? item : {...item, bookCount: this.bookCount(item.bookScope)}),
    }));
  });

  readonly userInitials = computed(() => {
    const user = this.currentUser();
    return user ? computeInitials(user.name, user.username) : '';
  });

  protected readonly notificationsOpen = signal(false);
  protected readonly notificationPopoverOrigin = signal<CdkOverlayOrigin | null>(null);
  private readonly notificationPopoverMobilePositions = signal<ConnectedPosition[]>(ABOVE_ALIGN_CENTER);
  protected readonly aboveMenuPositions = ABOVE_ALIGN_LEFT;
  protected readonly notificationPopoverPositions = computed(() =>
    this.layoutService.isDesktop() ? RIGHT_ALIGN_TOP : this.notificationPopoverMobilePositions()
  );
  private readonly activeMetadataTasks = toSignal(this.metadataProgressService.activeTasks$, { initialValue: {} });
  private readonly latestProgress = toSignal(this.metadataProgressService.progressUpdates$, { initialValue: null });
  private readonly progressHighlight = computed(() =>
    this.latestProgress()?.status === MetadataBatchStatus.IN_PROGRESS
  );
  private readonly hasPendingBookdropFiles = this.bookdropFileService.hasPendingFiles;
  private readonly hasActiveLibraryImport = this.libraryImportProgressService.hasActiveImport;
  protected readonly completedTaskCount = computed(() => {
    const metadataTaskCount = Object.keys(this.activeMetadataTasks()).length;
    const bookdropFileTaskCount = this.hasPendingBookdropFiles() ? 1 : 0;
    const libraryImportTaskCount = this.hasActiveLibraryImport() ? 1 : 0;
    return metadataTaskCount + bookdropFileTaskCount + libraryImportTaskCount;
  });
  protected readonly shouldShowNotificationBadge = computed(() =>
    this.completedTaskCount() > 0 && !this.progressHighlight()
  );

  openSearch(): void {
    this.commandPaletteService.open();
  }

  closeMobileSidebar(): void {
    this.layoutService.closeMobileSidebar();
  }

  protected toggleUserPopover(origin: CdkOverlayOrigin): void {
    if (this.userPopoverOpen() && this.userPopoverOrigin() === origin) {
      this.closeUserPopover();
      return;
    }

    this.userPopoverOrigin.set(origin);
    this.userPopoverOpen.set(true);
  }

  protected closeUserPopover(): void {
    this.userPopoverOpen.set(false);
    this.appearanceMenuOpen.set(false);
  }

  protected toggleAppearanceMenu(): void {
    this.appearanceMenuOpen.update(open => !open);
  }

  protected updateAppearancePreference(appearancePreference: AppearancePreference): void {
    this.themeService.setAppearancePreference(appearancePreference);
  }

  protected openDocumentation(): void {
    window.open(DOCUMENTATION_URL, '_blank', 'noopener,noreferrer');
    this.closeUserPopover();
  }

  protected openAccountSettings(): void {
    void this.dialogLauncherService.openUserProfileDialog().catch(() => undefined);
    this.closeUserPopover();
  }

  protected openChangelogDialog(): void {
    void this.dialogLauncherService.openVersionChangelogDialog().catch(() => undefined);
    this.closeUserPopover();
  }

  protected openReadingStats(): void {
    this.router.navigate(['/reading-stats']);
    this.closeUserPopover();
  }

  protected openUploadDialog(): void {
    void this.dialogLauncherService.openFileUploadDialog().catch(() => undefined);
  }

  protected logout(): void {
    this.authService.logout();
    this.closeUserPopover();
  }

  protected onUserPopoverKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeUserPopover();
    }
  }

  protected onNotificationsPopoverKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeNotificationsPopover();
    }
  }

  protected toggleHeaderNotificationsPopover(origin: CdkOverlayOrigin): void {
    this.toggleNotificationsPopover(origin, BELOW_ALIGN_CENTER);
  }

  protected toggleFooterNotificationsPopover(origin: CdkOverlayOrigin): void {
    this.toggleNotificationsPopover(origin, ABOVE_ALIGN_CENTER);
  }

  private toggleNotificationsPopover(origin: CdkOverlayOrigin, mobilePositions = ABOVE_ALIGN_CENTER): void {
    if (this.notificationsOpen() && this.notificationPopoverOrigin() === origin) {
      this.closeNotificationsPopover();
      return;
    }

    this.notificationPopoverMobilePositions.set(mobilePositions);
    this.notificationPopoverOrigin.set(origin);
    this.notificationsOpen.set(true);
  }

  protected closeNotificationsPopover(): void {
    this.notificationsOpen.set(false);
    this.notificationPopoverOrigin.set(null);
  }

}
