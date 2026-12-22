import { CdkDrag, type CdkDragDrop, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  LucideChevronDown,
  LucideDynamicIcon,
  LucideEllipsis,
  LucideListOrdered,
  LucidePlus,
  type LucideIconData,
} from '@lucide/angular';

import { browseSortDirectionIcon } from '../../browse/sort';
import { AppButtonComponent } from '../../ui/button/app-button.component';
import { AppMenuComponent } from '../../ui/menu/app-menu.component';
import { AppMenuContentDirective } from '../../ui/menu/app-menu-content.directive';
import { AppMenuRadioComponent } from '../../ui/menu/app-menu-radio.component';
import { AppMenuRadioGroupComponent } from '../../ui/menu/app-menu-radio-group.component';
import { AppMenuSectionComponent } from '../../ui/menu/app-menu-section.component';
import { AppMenuTriggerDirective } from '../../ui/menu/app-menu-trigger.directive';
import type { SidebarSort } from '../../../features/settings/user-management/user.service';
import { LayoutService } from '../layout.service';
import { AppSidebarItemRowComponent } from './app.sidebar-item-row.component';
import type { SidebarNavSection } from './sidebar-layout';
import { SIDEBAR_SMALL_ICON_BUTTON_CLASS } from './sidebar-styles';

interface SortOption {
  sort: SidebarSort | null;
  labelKey: string;
  icon: LucideIconData;
}

const MANUAL_SORT_OPTION: SortOption = { sort: null, labelKey: 'layout.menu.sortManual', icon: LucideListOrdered.icon };

const SORT_OPTIONS: SortOption[] = [
  { sort: { field: 'name', order: 'asc' }, labelKey: 'layout.menu.sortNameAsc', icon: browseSortDirectionIcon('alphabetical', 'asc') },
  { sort: { field: 'name', order: 'desc' }, labelKey: 'layout.menu.sortNameDesc', icon: browseSortDirectionIcon('alphabetical', 'desc') },
  { sort: { field: 'id', order: 'asc' }, labelKey: 'layout.menu.sortCreationAsc', icon: browseSortDirectionIcon('calendar', 'asc') },
  { sort: { field: 'id', order: 'desc' }, labelKey: 'layout.menu.sortCreationDesc', icon: browseSortDirectionIcon('calendar', 'desc') },
  MANUAL_SORT_OPTION,
];

@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- SAFETY: attribute selector so the section renders into its host <li> inside a <ul>.
  selector: '[appSidebarSection]',
  host: {
    class:
      'group/section mb-5 block transition-[margin] duration-200 ease-out last:mb-0 ' +
      'data-[minimised]:not-last:mb-2 group-data-[collapsed]/sidebar:mb-0 ' +
      'motion-reduce:transition-none group-data-[collapsed]/sidebar:not-data-[has-items]:hidden mobile-shell:mb-3.5',
    '[attr.data-minimised]': 'submenuVisible() ? null : ""',
    '[attr.data-has-items]': 'hasItems() ? "" : null',
  },
  templateUrl: './app.sidebar-section.component.html',
  imports: [
    AppButtonComponent,
    AppMenuComponent,
    AppMenuContentDirective,
    AppMenuRadioComponent,
    AppMenuRadioGroupComponent,
    AppMenuSectionComponent,
    AppMenuTriggerDirective,
    AppSidebarItemRowComponent,
    CdkDrag,
    CdkDropList,
    LucideChevronDown,
    LucideDynamicIcon,
    LucideEllipsis,
    LucidePlus,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarSectionComponent {
  readonly layoutService = inject(LayoutService);

  readonly item = input.required<SidebarNavSection>();
  readonly toggleItemHidden = output<string>();
  readonly sortChange = output<SidebarSort>();
  readonly orderChange = output<string[]>();

  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly iconButtonClass = SIDEBAR_SMALL_ICON_BUTTON_CLASS;

  protected readonly selectedSort = computed(() => {
    const current = this.item().sort;
    return SORT_OPTIONS.find(({ sort }) => sort?.field === current?.field && sort?.order === current?.order)
      ?? MANUAL_SORT_OPTION;
  });

  protected readonly hasItems = computed(() => this.item().items.length > 0);
  protected readonly collapsible = computed(() => this.hasItems() || this.item().more.length > 0);

  readonly expanded = computed(() => this.layoutService.isSidebarExpanded(this.item().id, true));

  readonly submenuVisible = computed(
    () => this.layoutService.sidebarEditing() || this.layoutService.desktopSidebarCollapsed() || this.expanded(),
  );

  protected readonly moreExpanded = computed(() =>
    this.layoutService.isSidebarExpanded(`${this.item().id}:more`, false),
  );

  toggleExpand(): void {
    this.layoutService.setSidebarExpanded(this.item().id, !this.expanded());
  }

  protected toggleMore(): void {
    this.layoutService.setSidebarExpanded(`${this.item().id}:more`, !this.moreExpanded());
  }

  protected changeSort({ sort }: SortOption): void {
    if (sort) {
      this.sortChange.emit(sort);
    } else {
      this.orderChange.emit(this.item().items.map((child) => child.id));
    }
  }

  protected onDrop(event: CdkDragDrop<unknown>): void {
    if (event.isPointerOverContainer) {
      this.moveItem(event.previousIndex, event.currentIndex);
    }
  }

  protected moveItem(from: number, to: number): void {
    if (from === to) {
      return;
    }
    const order = this.item().items.map((child) => child.id);
    moveItemInArray(order, from, to);
    this.orderChange.emit(order);
  }
}
