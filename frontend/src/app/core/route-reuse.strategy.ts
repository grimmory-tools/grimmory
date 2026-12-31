import {Service} from '@angular/core';
import {ActivatedRouteSnapshot, BaseRouteReuseStrategy} from '@angular/router';

@Service()
export class AppRouteReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    if (!super.shouldReuseRoute(future, current)) return false;
    return !future.routeConfig?.data?.['recreateOnBookChange'] ||
      future.paramMap.get('bookId') === current.paramMap.get('bookId');
  }
}
