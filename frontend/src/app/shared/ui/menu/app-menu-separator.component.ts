import { ChangeDetectionStrategy, Component } from '@angular/core';

import { cn } from '../cn';
import { appMenuSeparatorClass } from './menu.styles';

const hideWhenRedundantClass =
  'first:hidden [app-menu-separator+&]:hidden [&:not(:has(~:not(app-menu-separator)))]:hidden';

@Component({
  selector: 'app-menu-separator',
  standalone: true,
  host: { role: 'separator', '[class]': 'separatorClass' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
})
export class AppMenuSeparatorComponent {
  protected readonly separatorClass = cn(appMenuSeparatorClass, hideWhenRedundantClass);
}
