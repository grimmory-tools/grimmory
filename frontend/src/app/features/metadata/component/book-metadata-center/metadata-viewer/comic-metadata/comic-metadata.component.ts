import {Component, inject, input, model} from '@angular/core';
import {Router} from '@angular/router';
import {TranslocoDirective} from '@jsverse/transloco';
import {TagComponent} from '../../../../../../shared/components/tag/tag.component';
import {type BookDetail, type BookDetailComicMetadata} from '../../../../../book/data/book-response.models';

@Component({
  selector: 'app-comic-metadata',
  imports: [TagComponent, TranslocoDirective],
  templateUrl: './comic-metadata.component.html',
  styleUrl: './comic-metadata.component.scss',
})
export class ComicMetadataComponent {
  private readonly router = inject(Router);

  readonly book = input.required<BookDetail>();
  readonly expanded = model(true);

  isComicBook(book: BookDetail): boolean {
    return book.primaryFile?.bookType === 'CBX';
  }

  hasComicMetadata(book: BookDetail): boolean {
    const comic = book.metadata?.comicMetadata;
    if (!comic) return false;
    return !!(
      comic.issueNumber ||
      comic.volumeName ||
      comic.storyArc ||
      comic.characters?.length ||
      comic.teams?.length ||
      comic.locations?.length ||
      comic.pencillers?.length ||
      comic.inkers?.length ||
      comic.colorists?.length ||
      comic.letterers?.length ||
      comic.coverArtists?.length ||
      comic.editors?.length ||
      comic.manga ||
      comic.blackAndWhite ||
      comic.webLink ||
      comic.notes
    );
  }

  hasAnyCreators(comic: BookDetailComicMetadata): boolean {
    return !!(
      comic.pencillers?.length ||
      comic.inkers?.length ||
      comic.colorists?.length ||
      comic.letterers?.length ||
      comic.coverArtists?.length ||
      comic.editors?.length
    );
  }

  formatWebLink(url: string): string {
    if (!url) return '';
    try {
      const parsed = new URL(url);
      const path = parsed.pathname.length > 30
        ? parsed.pathname.substring(0, 30) + '...'
        : parsed.pathname;
      return parsed.hostname + path;
    } catch {
      return url.length > 50 ? url.substring(0, 50) + '...' : url;
    }
  }

  goToCharacter(character: string): void {
    this.navigateToFilteredBooks('comic_character', character);
  }

  goToTeam(team: string): void {
    this.navigateToFilteredBooks('comic_team', team);
  }

  goToLocation(location: string): void {
    this.navigateToFilteredBooks('comic_location', location);
  }

  goToCreator(name: string, role: string): void {
    this.navigateToFilteredBooks('comic_creator', `${name}:${role}`);
  }

  private navigateToFilteredBooks(filterKey: string, filterValue: string): void {
    void this.router.navigate(['/all-books'], {queryParams: {facet: `${filterKey}:${filterValue}`}});
  }
}
