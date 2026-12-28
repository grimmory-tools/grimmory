import {Component, inject, input} from '@angular/core';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {injectQuery} from '@tanstack/angular-query';
import {AppButtonComponent} from '../../../../../../../shared/ui/button/app-button.component';
import {ReadingQueryService} from '../../../../../../reading/data/reading-query.service';

@Component({
  selector: 'app-book-chapters',
  imports: [AppButtonComponent, TranslocoDirective, TranslocoPipe],
  templateUrl: './book-chapters.component.html',
  styleUrl: './book-chapters.component.scss',
})
export class BookChaptersComponent {
  private readonly readingQueries = inject(ReadingQueryService);
  private readonly t = inject(TranslocoService);

  readonly bookId = input.required<number>();
  readonly active = input.required<boolean>();

  protected readonly audiobookInfoQuery = injectQuery(() => ({
    ...this.readingQueries.audiobookInfo(this.bookId(), null),
    enabled: this.active(),
  }));

  formatDuration(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n: number) => n.toString().padStart(2, '0');
    return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
  }

  formatSampleRate(sampleRate: number): string {
    return `${(sampleRate / 1000).toFixed(1)} kHz`;
  }

  getChannelLabel(channels: number): string {
    switch (channels) {
      case 1:
        return this.t.translate('metadata.viewer.channelMono');
      case 2:
        return this.t.translate('metadata.viewer.channelStereo');
      default:
        return this.t.translate('metadata.viewer.channelMultiple', { count: channels });
    }
  }
}
