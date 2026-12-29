import {Menu} from '@angular/aria/menu';
import {ChangeDetectionStrategy, Component, input, linkedSignal, output, viewChild} from '@angular/core';
import {TranslocoPipe} from '@jsverse/transloco';

import {AppMenuComponent} from '../../../../shared/ui/menu/app-menu.component';
import {AppMenuItemComponent} from '../../../../shared/ui/menu/app-menu-item.component';
import {AppMenuRadioGroupComponent} from '../../../../shared/ui/menu/app-menu-radio-group.component';
import {AppMenuRadioComponent} from '../../../../shared/ui/menu/app-menu-radio.component';
import {AppMenuSeparatorComponent} from '../../../../shared/ui/menu/app-menu-separator.component';
import {type BookReadStatus} from '../../data/book-response.models';
import {BOOK_READ_STATUS_LABEL_KEYS, BOOK_READ_STATUS_TARGETS, CLEAR_BOOK_READ_STATUS} from '../../data/book-values';

@Component({
  selector: 'app-book-read-status-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {class: 'contents'},
  imports: [
    TranslocoPipe,
    AppMenuComponent,
    AppMenuItemComponent,
    AppMenuRadioGroupComponent,
    AppMenuRadioComponent,
    AppMenuSeparatorComponent,
  ],
  template: `
    <app-menu [ariaLabel]="'book.menu.markAs' | transloco" (opened)="checked.set(status())">
      <app-menu-radio-group [(value)]="checked">
        @for (target of targets; track target) {
          <app-menu-radio [value]="target" (selected)="statusSelected.emit(target)">{{ labelKeys[target] | transloco }}</app-menu-radio>
        }
      </app-menu-radio-group>
      <app-menu-separator />
      <app-menu-item value="clear-read-status" (selected)="statusSelected.emit(clear)">{{ labelKeys[clear] | transloco }}</app-menu-item>
    </app-menu>
  `,
})
export class BookReadStatusMenuComponent {
  readonly status = input<BookReadStatus | null>(null);
  readonly statusSelected = output<BookReadStatus>();

  readonly menu = viewChild.required(AppMenuComponent);
  readonly ariaMenu = viewChild.required(AppMenuComponent, {read: Menu});

  protected readonly checked = linkedSignal(() => this.status());
  protected readonly targets = BOOK_READ_STATUS_TARGETS;
  protected readonly clear = CLEAR_BOOK_READ_STATUS;
  protected readonly labelKeys = BOOK_READ_STATUS_LABEL_KEYS;
}
