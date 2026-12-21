import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  LucideCircleCheck,
  LucideCircleExclamationPoint,
  LucideCircleX,
  LucideLibraryBig,
  LucideListChecks,
  LucideTags,
} from '@lucide/angular';
import { MetadataBatchStatus } from '../../model/metadata-batch-progress.model';
import { ActivityService, type ActivityTask } from '../../service/activity.service';
import { DialogLauncherService } from '../../services/dialog-launcher.service';
import { connectedOverlayPanelClass } from '../../ui/connected-overlay';
import { AppButtonComponent } from '../../ui/button/app-button.component';
import { cn } from '../../ui/cn';
import { AppSpinnerComponent } from '../../ui/spinner/app-spinner.component';
import { AppTooltipDirective } from '../../ui/tooltip/app-tooltip.directive';
import { LayoutService } from '../layout.service';
import { ABOVE_ALIGN_LEFT, BELOW_ALIGN_END, RIGHT_ALIGN_BOTTOM } from './sidebar-overlay-positions';
import { SIDEBAR_ICON_BUTTON_CLASS } from './sidebar-styles';

@Component({
  selector: 'app-sidebar-activity',
  templateUrl: './app.sidebar-activity.component.html',
  host: { class: 'contents' },
  imports: [
    AppButtonComponent,
    AppSpinnerComponent,
    AppTooltipDirective,
    CdkConnectedOverlay,
    CdkOverlayOrigin,
    CdkTrapFocus,
    DecimalPipe,
    LucideCircleExclamationPoint,
    LucideCircleCheck,
    LucideCircleX,
    LucideLibraryBig,
    LucideListChecks,
    LucideTags,
    NgTemplateOutlet,
    TranslocoDirective,
  ],
})
export class AppSidebarActivityComponent {
  private readonly activity = inject(ActivityService);
  protected readonly layoutService = inject(LayoutService);
  private readonly dialogLauncher = inject(DialogLauncherService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly placement = input.required<'footer' | 'header'>();

  protected readonly origin = viewChild(CdkOverlayOrigin);
  private readonly taskList = viewChild<ElementRef<HTMLElement>>('taskList');
  protected readonly tasks = this.activity.tasks;
  private readonly empty = computed(() => this.tasks().length === 0);
  protected readonly hasFailure = computed(() => this.tasks().some(task => task.status === MetadataBatchStatus.ERROR));
  protected readonly open = linkedSignal({
    source: this.empty,
    computation: () => false,
  });
  protected readonly popoverClass = cn(
    connectedOverlayPanelClass,
    'flex w-96 max-w-[calc(100vw-1.75rem)] flex-col overflow-hidden rounded-md',
    'border border-border bg-page text-text shadow-float',
  );
  protected readonly headerButtonClass = cn(SIDEBAR_ICON_BUTTON_CLASS, 'bg-surface-hover');
  protected readonly badgePlacementClass = computed(() =>
    this.placement() === 'footer' ? 'hidden group-data-[collapsed]/sidebar:block' : '',
  );

  protected readonly positions = computed(() => {
    if (this.placement() === 'header') return BELOW_ALIGN_END;
    return this.layoutService.desktopSidebarCollapsed() ? RIGHT_ALIGN_BOTTOM : ABOVE_ALIGN_LEFT;
  });

  constructor() {
    effect(() => {
      if (!this.empty()) return;
      const host = this.host.nativeElement;
      const focused = host.ownerDocument.activeElement;
      if (!host.contains(focused) && !this.taskList()?.nativeElement.contains(focused)) return;
      const next = host.nextElementSibling;
      const target = next?.querySelector<HTMLElement>('button, a[href]') ?? (next instanceof HTMLElement ? next : null);
      afterNextRender(() => target?.focus(), { injector: this.injector });
    });
  }

  protected taskPercent(task: ActivityTask): number | null {
    if (task.status !== MetadataBatchStatus.IN_PROGRESS || task.total <= 0) return null;
    return Math.min(99, Math.floor((task.completed * 100) / task.total));
  }

  protected toggle(): void {
    this.open.update(open => !open);
  }

  protected close(): void {
    this.open.set(false);
  }

  protected review(taskId: string): void {
    this.close();
    void this.dialogLauncher.openMetadataReviewDialog(taskId).catch(() => undefined);
  }

  protected openLibrary(task: ActivityTask): void {
    this.close();
    this.activity.dismiss(task);
    void this.router.navigate(['/library', task.libraryId, 'books']);
  }

  protected cancel(task: ActivityTask): void {
    this.taskList()?.nativeElement.focus();
    this.activity.cancelFetch(task.taskId);
  }

  protected dismiss(task: ActivityTask): void {
    this.taskList()?.nativeElement.focus();
    this.activity.dismiss(task);
  }
}
