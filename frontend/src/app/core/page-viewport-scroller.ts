import {DOCUMENT, ViewportScroller} from '@angular/common';
import {inject, Service} from '@angular/core';
import {noop} from 'rxjs';

@Service()
export class PageViewportScroller implements ViewportScroller {
  private readonly document = inject(DOCUMENT);

  readonly setOffset = noop;
  readonly scrollToAnchor = noop;

  getScrollPosition(): [number, number] {
    return [window.scrollX, window.scrollY || (this.page()?.scrollTop ?? 0)];
  }

  scrollToPosition([left, top]: [number, number], options?: ScrollOptions): void {
    window.scrollTo({...options, left, top});
    this.page()?.scrollTo({...options, left, top});
  }

  setHistoryScrollRestoration(scrollRestoration: 'auto' | 'manual'): void {
    history.scrollRestoration = scrollRestoration;
  }

  private page(): HTMLElement | null {
    return this.document.querySelector<HTMLElement>('.layout-main');
  }
}
