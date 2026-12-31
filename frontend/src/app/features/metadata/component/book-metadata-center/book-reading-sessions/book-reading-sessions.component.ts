import {Component, computed, inject, input, linkedSignal} from '@angular/core';
import {injectQuery} from '@tanstack/angular-query';

import {TableModule} from '@openng/optimus-ui/table';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';

import type {ReadingSession} from '../../../../reading/data/reading-query.models';
import {ReadingQueryService} from '../../../../reading/data/reading-query.service';
import {AppButtonComponent} from '../../../../../shared/ui/button/app-button.component';

const SESSION_LIMIT = 100;

@Component({
  selector: 'app-book-reading-sessions',
  standalone: true,
  imports: [
    AppButtonComponent, TableModule, ProgressSpinner, TranslocoDirective, TranslocoPipe],
  templateUrl: './book-reading-sessions.component.html',
  styleUrls: ['./book-reading-sessions.component.scss']
})
export class BookReadingSessionsComponent {
  private readonly readingQueries = inject(ReadingQueryService);
  private readonly t = inject(TranslocoService);
  readonly bookId = input.required<number>();

  protected readonly sessionsQuery = injectQuery(() =>
    this.readingQueries.sessions(this.bookId(), {page: 0, size: SESSION_LIMIT}));
  protected readonly sessions = computed(() => [...(this.sessionsQuery.data()?.content ?? [])]);
  protected readonly first = linkedSignal({source: this.bookId, computation: () => 0});
  rows = 5;

  get pageReportTemplate(): string {
    return this.t.translate('metadata.readingSessions.pageReport');
  }

  formatDuration(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    } else if (minutes > 0) {
      return `${minutes}m ${secs}s`;
    }
    return `${secs}s`;
  }

  calculateActualDuration(session: ReadingSession): number {
    const startTime = new Date(session.startTime).getTime();
    const endTime = new Date(session.endTime).getTime();
    return Math.floor((endTime - startTime) / 1000);
  }

  getActualDuration(session: ReadingSession): string {
    const actualDuration = this.calculateActualDuration(session);
    const storedDuration = session.durationSeconds;
    
    if (Math.abs(actualDuration - storedDuration) > 1) {
      // Discrepancy detected - show both values
      return this.formatDuration(actualDuration);
    }
    
    return this.formatDuration(actualDuration);
  }

  formatDate(dateString: string): string {
    return new Date(dateString).toLocaleString();
  }

  formatSessionDate(dateString: string): string {
    return new Date(dateString).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  formatTime(dateString: string): string {
    return new Date(dateString).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  getBookTypeIcon(bookType: string): string {
    const iconMap: Record<string, string> = {
      'PDF': 'pi pi-file-pdf',
      'EPUB': 'pi pi-book',
      'CBX': 'pi pi-images',
      'CBZ': 'pi pi-images',
      'CBR': 'pi pi-images',
      'CB7': 'pi pi-images',
      'FB2': 'pi pi-file',
      'MOBI': 'pi pi-book',
      'AZW3': 'pi pi-book',
      'AUDIOBOOK': 'pi pi-headphones'
    };
    return iconMap[bookType] || 'pi pi-file';
  }

  formatBookType(bookType: string): string {
    if (bookType === 'AUDIOBOOK') return this.t.translate('metadata.readingSessions.audio');
    return bookType;
  }

  getProgressColor(delta: number): 'success' | 'secondary' | 'danger' {
    if (delta > 0) return 'success';
    if (delta < 0) return 'danger';
    return 'secondary';
  }

  getProgressDeltaClass(delta: number): string {
    if (delta > 0) return 'progress-positive';
    if (delta < 0) return 'progress-negative';
    return 'progress-neutral';
  }

  getProgressDeltaIcon(delta: number): string {
    if (delta > 0) return 'pi pi-arrow-up';
    if (delta < 0) return 'pi pi-arrow-down';
    return 'pi pi-minus';
  }

  isPageNumber(location: string | null): boolean {
    if (!location) return false;
    return !isNaN(Number(location)) && location.trim() !== '';
  }

  formatLocation(session: ReadingSession): string {
    const start = session.startLocation;
    const end = session.endLocation;

    if (!start || !end) return '-';

    if (session.bookType === 'AUDIOBOOK') {
      return `${start} → ${end}`;
    }

    if (this.isPageNumber(start)) {
      return `${this.t.translate('metadata.readingSessions.page')} ${start} → ${end}`;
    }

    return '-';
  }
}
