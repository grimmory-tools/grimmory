import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LucideChevronDown } from '@lucide/angular';

import { LayoutService } from '../layout.service';
import { AppSidebarItemRowComponent } from './app.sidebar-item-row.component';
import { SidebarSection } from '../navigation/nav-item.model';

@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- SAFETY: attribute selector so the section renders into its host <li> inside a <ul>.
  selector: '[appSidebarSection]',
  host: {
    class: 'mt-2.5 block list-none first:mt-0 mobile-shell:mt-3.5 mobile-shell:first:mt-0',
  },
  templateUrl: './app.sidebar-section.component.html',
  imports: [LucideChevronDown, AppSidebarItemRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarSectionComponent {
  readonly layoutService = inject(LayoutService);
  readonly item = input.required<SidebarSection>();

  protected readonly sectionHeadingClass =
    'mt-2.5 mb-1 flex min-h-5 min-w-0 items-center justify-between pl-2 pr-2.5 ' +
    'text-app-xs font-medium text-text-secondary group-data-[collapsed]/sidebar:hidden ' +
    'mobile-shell:mt-3.5 mobile-shell:min-h-7 mobile-shell:px-3 ' +
    'mobile-shell:text-app-base mobile-shell:font-semibold';

  protected readonly sectionHeadingButtonClass =
    `${this.sectionHeadingClass} group/heading w-full cursor-pointer border-0 ` +
    'bg-transparent text-left focus-visible:bg-surface-hover focus-visible:inset-ring ' +
    'focus-visible:inset-ring-primary/50 focus-visible:outline-none ' +
    'mobile-shell:focus-visible:bg-transparent mobile-shell:focus-visible:inset-ring-0 ' +
    'mobile-shell:focus-visible:outline-2 mobile-shell:focus-visible:-outline-offset-2 ' +
    'mobile-shell:focus-visible:outline-primary';

  readonly key = computed(() => this.item().menuKey);

  readonly isExpandable = computed(() => {
    const item = this.item();
    return !!item.expandable && item.items.length > 0;
  });

  readonly expanded = computed(() => {
    if (!this.isExpandable()) return true;
    return this.layoutService.isSidebarExpanded(this.key(), true);
  });

  readonly submenuVisible = computed(
    () => this.layoutService.desktopSidebarCollapsed() || this.expanded(),
  );

  toggleExpand(): void {
    if (!this.isExpandable()) return;
    this.layoutService.setSidebarExpanded(this.key(), !this.expanded());
  }
}
