import {Service} from '@angular/core';
import {BehaviorSubject, Observable} from 'rxjs';
import {filter} from 'rxjs/operators';
import {LogNotification} from './model/log-notification.model';

@Service()
export class NotificationEventService {
  private readonly latestNotificationSubject = new BehaviorSubject<LogNotification | null>(null);

  latestNotification$: Observable<LogNotification> = this.latestNotificationSubject.asObservable().pipe(
    filter((event): event is LogNotification => event !== null)
  );

  private readonly notificationHighlightSubject = new BehaviorSubject<boolean>(false);
  notificationHighlight$ = this.notificationHighlightSubject.asObservable();

  private highlightTimeout: ReturnType<typeof setTimeout> | undefined;
  private clearTimeout: ReturnType<typeof setTimeout> | undefined;

  handleNewNotification(notification: LogNotification): void {
    this.latestNotificationSubject.next(notification);
    this.notificationHighlightSubject.next(true);

    if (this.highlightTimeout) {
      clearTimeout(this.highlightTimeout);
    }
    if (this.clearTimeout) {
      clearTimeout(this.clearTimeout);
    }

    this.highlightTimeout = setTimeout(() => {
      this.notificationHighlightSubject.next(false);
    }, 7500);

    this.clearTimeout = setTimeout(() => {
      if (!this.notificationHighlightSubject.value) {
        this.latestNotificationSubject.next(null);
      }
    }, 20000);
  }

  clearAllNotifications(): void {
    if (this.highlightTimeout) {
      clearTimeout(this.highlightTimeout);
      this.highlightTimeout = undefined;
    }
    if (this.clearTimeout) {
      clearTimeout(this.clearTimeout);
      this.clearTimeout = undefined;
    }
    this.latestNotificationSubject.next(null);
    this.notificationHighlightSubject.next(false);
  }
}
