import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, RouteReuseStrategy} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {expect, it} from 'vitest';

import {routes} from '../app.routes';
import {AppRouteReuseStrategy} from './route-reuse.strategy';

@Component({selector: 'app-test-route', template: ''})
class Page {}

it.each(['pdf-reader', 'ebook-reader', 'cbx-reader', 'audiobook-player'])(
  'reuses book details but recreates %s only when the book changes', async reader => {
    const url = `/${reader}/book`;
    const path = `${reader}/book/:bookId`;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {path: 'book/:bookId', component: Page},
          {path, component: Page, data: routes.find(route => route.path === path)?.data},
        ]),
        {provide: RouteReuseStrategy, useClass: AppRouteReuseStrategy},
      ],
    });
    const router = await RouterTestingHarness.create();
    const details = await router.navigateByUrl('/book/1', Page);
    expect(await router.navigateByUrl('/book/2', Page)).toBe(details);

    const first = await router.navigateByUrl(`${url}/1`, Page);
    expect(await router.navigateByUrl(`${url}/1?page=2`, Page)).toBe(first);
    expect(await router.navigateByUrl(`${url}/2`, Page)).not.toBe(first);
  },
);
