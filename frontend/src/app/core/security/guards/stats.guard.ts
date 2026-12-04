import {inject} from '@angular/core';
import {type CanActivateFn, Router} from '@angular/router';
import {UserService} from '../../../features/settings/user-management/user.service';

export const StatsGuard: CanActivateFn = (route) => {
  const userService = inject(UserService);
  const router = inject(Router);
  const user = userService.currentUser();

  const canLibrary = Boolean(user?.permissions.admin || user?.permissions.canAccessLibraryStats);
  const canReading = Boolean(user?.permissions.admin || user?.permissions.canAccessUserStats);
  if (!canLibrary && !canReading) {
    router.navigate(['/dashboard']);
    return false;
  }

  const tab = route.queryParamMap.get('tab');
  const tabPermitted = (tab === 'library' && canLibrary) || (tab === 'reading' && canReading);
  if (tab && !tabPermitted) {
    return router.createUrlTree(['/stats'], {
      queryParams: {...route.queryParams, tab: null},
    });
  }

  return true;
};
