import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {getTranslocoModule} from '../../../../core/testing/transloco-testing';
import {UrlHelperService} from '../../../../shared/service/url-helper.service';
import {BookSummary} from '../../data/book-response.models';
import {BookCardComponent, bookCardCoverSrc} from './book-card.component';

function makeBook(overrides: Partial<BookSummary> = {}): BookSummary {
  return {
    id: 1,
    libraryId: 1,
    libraryName: 'Library',
    metadata: {
      bookId: 1,
      title: 'The Warden',
      authors: ['Anthony Trollope'],
      allMetadataLocked: false,
    },
    primaryFile: {id: 10, bookId: 1, book: true, folderBased: false, bookType: 'EPUB'},
    ...overrides,
  };
}

function audiobookFile() {
  return {id: 10, bookId: 1, book: true, folderBased: false, bookType: 'AUDIOBOOK' as const};
}

describe('BookCardComponent', () => {
  let fixture: ComponentFixture<BookCardComponent>;
  let host: HTMLElement;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BookCardComponent, getTranslocoModule()],
      providers: [
        provideRouter([{path: '**', children: []}]),
        {
          provide: UrlHelperService,
          useValue: {
            getThumbnailUrl: (id: number) => `/thumb/${id}`,
            getAudiobookThumbnailUrl: (id: number) => `/audio-thumb/${id}`,
          },
        },
      ],
    });

    fixture = TestBed.createComponent(BookCardComponent);
    host = fixture.nativeElement as HTMLElement;
    router = TestBed.inject(Router);
  });

  function progressWidth(book: BookSummary): string | undefined {
    fixture.componentRef.setInput('book', book);
    fixture.detectChanges();
    return host.querySelector<HTMLElement>('[data-testid="progress"] i')?.style.width;
  }

  it('shows the progress of the file it is showing', () => {
    expect(progressWidth(makeBook({
      epubProgress: {cfi: null, href: null, contentSourceProgressPercent: null, percentage: 30, ttsPositionCfi: null},
      pdfProgress: {page: 1, percentage: 50},
      koreaderProgress: {percentage: 42},
    }))).toBe('30%');
    expect(progressWidth(makeBook({
      primaryFile: audiobookFile(),
      audiobookProgress: {positionMs: 1000, trackIndex: null, trackPositionMs: null, percentage: 82},
    }))).toBe('82%');
    expect(progressWidth(makeBook({koreaderProgress: {percentage: 42}, koboProgress: {percentage: 12}}))).toBe('42%');
    expect(progressWidth(makeBook({primaryFile: audiobookFile(), koreaderProgress: {percentage: 42}})))
      .toBeUndefined();
    expect(progressWidth(makeBook())).toBeUndefined();
  });

  it('summarizes long author lists while retaining the complete names in the title', () => {
    fixture.componentRef.setInput('book', makeBook({
      metadata: {
        bookId: 1,
        title: 'The Warden',
        authors: ['Anthony Trollope', 'Author Two', 'Author Three'],
        allMetadataLocked: false,
      },
    }));
    fixture.detectChanges();

    const authorLabel = host.querySelector<HTMLElement>('[data-testid="meta"] div:nth-child(2)');
    expect(authorLabel?.textContent?.trim()).toBe('Anthony Trollope, Author Two +1');
    expect(authorLabel?.title).toBe('Anthony Trollope, Author Two, Author Three');
  });

  it('hides a series number badge when the book has no series name', () => {
    fixture.componentRef.setInput('book', makeBook({
      metadata: {bookId: 1, title: 'The Warden', seriesNumber: 2, allMetadataLocked: false},
    }));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="badge"]')).toBeNull();
  });

  it('shows a series number badge when the book belongs to a named series', () => {
    fixture.componentRef.setInput('book', makeBook({
      metadata: {bookId: 1, title: 'The Warden', seriesName: 'Chronicles', seriesNumber: 2, allMetadataLocked: false},
    }));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="badge"]')?.textContent?.trim()).toBe('#2');
  });

  it('uses client-side navigation for an ordinary link click', () => {
    fixture.componentRef.setInput('book', makeBook());
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const event = new MouseEvent('click', {button: 0, cancelable: true});

    (fixture.componentInstance as unknown as {openDetails(event: MouseEvent): void}).openDetails(event);

    expect(event.defaultPrevented).toBe(true);
    expect(navigate).toHaveBeenCalledWith(['/book', 1], undefined);
  });

  it('preserves the source library when opening an aggregated series card', () => {
    fixture.componentRef.setInput('book', makeBook({
      seriesBookIds: [1, 2],
      metadata: {bookId: 1, title: 'Investigation', seriesName: 'Section de Recherche de Paris', allMetadataLocked: false},
    }));
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const event = new MouseEvent('click', {button: 0, cancelable: true});

    (fixture.componentInstance as unknown as {openDetails(event: MouseEvent): void}).openDetails(event);

    expect(navigate).toHaveBeenCalledWith(['/series', 'Section de Recherche de Paris'], {
      queryParams: {libraryId: '1'},
    });
  });

  it('opens the menu on a long press and swallows the click that follows', () => {
    vi.useFakeTimers();
    fixture.componentRef.setInput('book', makeBook());
    fixture.detectChanges();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const requested = vi.fn();
    fixture.componentInstance.menuRequested.subscribe(requested);
    const press = new MouseEvent('pointerdown', {bubbles: true});
    Object.defineProperty(press, 'pointerType', {value: 'touch'});

    host.querySelector('[data-testid="slot"]')!.dispatchEvent(press);
    vi.advanceTimersByTime(500);
    const click = new MouseEvent('click', {bubbles: true, cancelable: true, button: 0});
    host.querySelector('a')!.dispatchEvent(click);
    vi.useRealTimers();

    expect(requested).toHaveBeenCalledTimes(1);
    expect(click.defaultPrevented).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('bookCardCoverSrc', () => {
  const urlHelper = {
    getThumbnailUrl: (id: number) => `/thumb/${id}`,
    getAudiobookThumbnailUrl: (id: number) => `/audio-thumb/${id}`,
  } as UrlHelperService;

  it('picks the artwork for the file it is given', () => {
    const book = makeBook();
    expect(bookCardCoverSrc(book, book.primaryFile, urlHelper)).toBe('/thumb/1');
    expect(bookCardCoverSrc(book, audiobookFile(), urlHelper)).toBe('/audio-thumb/1');
    expect(bookCardCoverSrc(book, undefined, urlHelper)).toBe('/thumb/1');
  });
});
