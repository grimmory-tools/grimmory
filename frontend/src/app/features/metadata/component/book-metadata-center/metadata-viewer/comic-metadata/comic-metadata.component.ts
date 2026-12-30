import {Component, computed, input, model} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {TagComponent} from '../../../../../../shared/components/tag/tag.component';
import {METADATA_FIELD_GROUPS} from '../../../../../../shared/metadata/metadata-fields';
import {type BookDetail} from '../../../../../book/data/book-response.models';

const CREATOR_FIELDS = METADATA_FIELD_GROUPS.flatMap(group => group.key === 'comicCreators' ? group.fields : []);
const UNIVERSE_FIELDS = METADATA_FIELD_GROUPS.flatMap(group => group.key === 'comicUniverse' ? group.fields : []);

@Component({
  selector: 'app-comic-metadata',
  imports: [RouterLink, TagComponent, TranslocoDirective, TranslocoPipe],
  templateUrl: './comic-metadata.component.html',
  styleUrl: './comic-metadata.component.scss',
})
export class ComicMetadataComponent {
  readonly book = input.required<BookDetail>();
  readonly expanded = model(true);

  protected readonly comic = computed(() => {
    const {primaryFile, metadata} = this.book();
    return primaryFile?.bookType === 'CBX' ? metadata?.comicMetadata : undefined;
  });
  protected readonly creators = computed(() => CREATOR_FIELDS.filter(({name}) => this.comic()?.[name]?.length));
  protected readonly universe = computed(() => UNIVERSE_FIELDS.filter(({name}) => this.comic()?.[name]?.length));
  protected readonly universeColors = {characters: 'cyan', teams: 'violet', locations: 'amber'} as const;
  protected readonly hasDetails = computed(() => {
    const comic = this.comic();
    return this.creators().length > 0 || this.universe().length > 0 || [
      comic?.issueNumber, comic?.volumeName, comic?.storyArc, comic?.alternateSeries, comic?.format, comic?.imprint,
      comic?.manga, comic?.blackAndWhite, comic?.readingDirection === 'rtl', comic?.webLink, comic?.notes,
    ].some(Boolean);
  });

  protected formatWebLink(url: string): string {
    if (!URL.canParse(url)) return truncate(url, 50);
    const {hostname, pathname} = new URL(url);
    return hostname + truncate(pathname, 30);
  }
}

function truncate(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length)}...` : text;
}
