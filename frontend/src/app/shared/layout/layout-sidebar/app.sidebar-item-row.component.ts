import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { LucideEllipsisVertical } from '@lucide/angular';
import { IconSelection, toIconSelection } from '../../icons/icon-selection';

import { IconDisplayComponent } from '../../components/icon-display/icon-display.component';
import { LayoutService } from '../layout.service';
import { SidebarLeaf } from '../navigation/nav-item.model';
import { LibraryShelfMenuComponent } from '../../../features/book/components/library-shelf-menu/library-shelf-menu.component';
import { AppMenuTriggerDirective } from '../../ui/menu/app-menu-trigger.directive';
import { AppTooltipDirective } from '../../ui/tooltip/app-tooltip.directive';

@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- SAFETY: attribute selector so the row renders into its host <li> inside a <ul>.
  selector: '[appSidebarItemRow]',
  host: {
    class: 'block w-full list-none',
  },
  templateUrl: './app.sidebar-item-row.component.html',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    LibraryShelfMenuComponent,
    AppMenuTriggerDirective,
    AppTooltipDirective,
    IconDisplayComponent,
    TranslocoPipe,
    LucideEllipsisVertical,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppSidebarItemRowComponent {
  readonly layoutService = inject(LayoutService);
  readonly item = input.required<SidebarLeaf>();

  protected readonly rowLinkClass =
    'flex min-h-8 w-full min-w-0 cursor-pointer items-center border-0 bg-transparent p-0 ' +
    'text-left whitespace-nowrap text-inherit no-underline focus-visible:outline-none ' +
    'aria-[current=page]:text-primary-text mobile-shell:min-h-11';

  protected readonly endCountClass =
    'm-0 pr-2.5 text-app-sm tabular-nums text-text-secondary mobile-shell:hidden';

  readonly menuOpen = signal(false);

  readonly isRouteActive = computed(() => {
    const route = this.item().routerLink?.[0];
    if (!route) return false;
    return this.layoutService.currentPath() === route;
  });

  readonly iconSelection = computed<IconSelection | null>(() => {
    const item = this.item();
    if (!item.icon) return null;
    return toIconSelection(item.icon, item.iconType);
  });

  readonly formattedCount = computed(() => {
    const count = this.item().bookCount;
    if (!count) return '';
    if (count >= 1000) return `${Math.floor(count / 100) / 10}K`;
    return count.toString();
  });

  runAction(event: Event): void {
    event.preventDefault();
    this.item().action?.();
  }

  markContextMenuOpen(): void {
    this.menuOpen.set(true);
  }

  closeContextMenu(): void {
    this.menuOpen.set(false);
  }
}
