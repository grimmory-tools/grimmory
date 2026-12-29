import { Directive } from '@angular/core';

@Directive({
  selector: '[appFieldAction]',
  standalone: true,
  host: { class: 'shrink-0' },
})
export class AppFieldActionDirective {}
