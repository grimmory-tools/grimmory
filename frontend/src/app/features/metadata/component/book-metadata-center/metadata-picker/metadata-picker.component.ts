import {Component, computed, inject, Input, output, signal} from '@angular/core';
import type {BookMetadata} from '../../../../book/model/book.model';
import type {BookMetadataClearField, UpdateBookMetadataVariables} from '../../../../book/data/book-command.models';
import {BookCommandService} from '../../../../book/data/book-command.service';
import {withLegacyBookCache} from '../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../book/service/legacy-book-cache';
import {Button} from '@openng/optimus-ui/button';
import {FormControl, FormRecord, FormsModule, ReactiveFormsModule} from '@angular/forms';
import {InputText} from '@openng/optimus-ui/inputtext';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {UrlHelperService} from '../../../../../shared/service/url-helper.service';
import {injectMutation} from '@tanstack/angular-query';
import {Textarea} from '@openng/optimus-ui/textarea';

import {AutoComplete} from '@openng/optimus-ui/autocomplete';
import {Image} from '@openng/optimus-ui/image';
import {LazyLoadImageModule} from 'ng-lazyload-image';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {METADATA_FIELD_GROUPS, METADATA_FIELDS, type MetadataField} from '../../../../../shared/metadata';
import {MetadataFieldComponent} from '../../../../../shared/metadata/metadata-field/metadata-field.component';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {mergeRefreshedValues} from '../merge-refreshed-values';
import type {BookDetail, BookDetailComicMetadata, BookDetailMetadata} from '../../../../book/data/book-response.models';

type MetadataFormValue = string | number | boolean | string[] | null;
type MetadataValueField = Exclude<MetadataField, {readonly kind: 'image' | 'reviews'}>;
type CoverControl = 'thumbnailUrl' | 'audiobookThumbnailUrl';

const PICKER_FIELDS = METADATA_FIELDS.filter(field => field.kind !== 'reviews');
let nextPickerId = 0;

const SECTION_ICONS = {
  core: 'pi-info-circle',
  series: 'pi-book',
  publishing: 'pi-id-card',
  categorization: 'pi-tags',
  audiobook: 'pi-headphones',
  comicDetails: 'pi-bolt',
  comicCreators: 'pi-users',
  comicUniverse: 'pi-globe',
  providers: 'pi-cloud',
};

function hasValue(field: MetadataField): field is MetadataValueField {
  return field.kind !== 'image' && field.kind !== 'reviews';
}

function isEmpty(value: MetadataFormValue | undefined): boolean {
  return value == null || value === '' || (Array.isArray(value) && value.length === 0);
}

function fieldValue(metadata: BookDetailMetadata | BookMetadata, field: MetadataValueField): MetadataFormValue {
  const value = field.model === 'comic' ? metadata.comicMetadata?.[field.name] : metadata[field.name];
  if (field.kind !== 'list' && field.kind !== 'set') return value ?? null;
  if (!Array.isArray(value)) return [];
  return field.kind === 'set' ? [...value].sort() : [...value];
}

@Component({
  selector: 'app-metadata-picker',
  standalone: true,
  templateUrl: './metadata-picker.component.html',
  styleUrls: ['./metadata-picker.component.scss'],
  imports: [
    Button,
    FormsModule,
    InputText,
    ReactiveFormsModule,
    Tooltip,
    Textarea,
    AutoComplete,
    Image,
    LazyLoadImageModule,
    TranslocoDirective,
    TranslocoPipe,
    MetadataFieldComponent,
  ]
})
export class MetadataPickerComponent {
  private readonly bookCommands = inject(BookCommandService);
  protected urlHelper = inject(UrlHelperService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly t = inject(TranslocoService);

  private readonly updateMetadataMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.updateMetadata(), invalidateAllLegacyBooks));
  private readonly setCoverFromUrlMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.setCoverFromUrl(), invalidateAllLegacyBooks));

  private readonly currentBookSignal = signal<BookDetail | null>(null);
  private readonly fetchedMetadataSignal = signal<BookMetadata>({bookId: 0});

  @Input() reviewMode!: boolean;

  @Input()
  set fetchedMetadata(value: BookMetadata) {
    this.fetchedMetadataSignal.set(value);
    this.expanded = {};
  }

  get fetchedMetadata(): BookMetadata {
    return this.fetchedMetadataSignal();
  }

  @Input()
  set book(value: BookDetail | null) {
    this.currentBookSignal.set(value);
    this.expanded = {};

    const metadata = value?.metadata;
    if (!metadata) return;

    const previousBookId = this.currentBookId;
    this.currentBookId = metadata.bookId;
    const comic: BookDetailComicMetadata | undefined = metadata.comicMetadata;
    const values: Record<string, MetadataFormValue> = {
      thumbnailUrl: this.urlHelper.getCoverUrl(metadata.bookId, metadata.coverUpdatedOn),
      audiobookThumbnailUrl: this.urlHelper.getAudiobookCoverUrl(metadata.bookId, metadata.audiobookCoverUpdatedOn),
    };
    for (const field of PICKER_FIELDS) {
      values[field.lockName] = (field.model === 'comic' ? comic?.[field.lockName] : metadata[field.lockName]) ?? false;
      if (hasValue(field)) values[field.name] = fieldValue(metadata, field);
    }
    if (previousBookId === metadata.bookId) {
      const current = this.metadataForm.getRawValue();
      const merged = mergeRefreshedValues(values, current, [this.originalValues, this.sentValues]);
      for (const {name} of PICKER_FIELDS) {
        if (merged[name] !== current[name]) this.copiedFields[name] = false;
      }
      this.metadataForm.setValue(merged);
    } else {
      this.metadataForm.setValue(values);
    }
    this.originalValues = values;
    this.sentValues = values;
    if (this.reviewMode && previousBookId !== metadata.bookId) {
      this.copiedFields = {};
      this.savedFields.set({});
      this.hoveredFields = {};
    }
  }

  get book(): BookDetail | null {
    return this.currentBookSignal();
  }

  readonly goBack = output<boolean>();

  protected readonly idPrefix = `picker-${++nextPickerId}-`;
  readonly metadataForm = new FormRecord<FormControl<MetadataFormValue>>({});
  currentBookId!: number;
  private originalValues: Record<string, MetadataFormValue> = {};
  private sentValues: Record<string, MetadataFormValue> = {};
  copiedFields: Record<string, boolean> = {};
  readonly savedFields = signal<Record<string, boolean>>({});
  hoveredFields: Record<string, boolean> = {};
  expanded: Partial<Record<string, boolean>> = {};
  readonly isSaving = signal(false);

  protected readonly fetchedValues = computed(() => {
    const metadata = this.fetchedMetadataSignal();
    const values: Record<string, MetadataFormValue> = {
      thumbnailUrl: metadata.thumbnailUrl ?? null,
      audiobookThumbnailUrl: metadata.thumbnailUrl ?? null,
    };
    for (const field of PICKER_FIELDS) {
      if (hasValue(field)) values[field.name] = fieldValue(metadata, field);
    }
    return values;
  });

  readonly sections = computed(() => {
    const book = this.currentBookSignal();
    const visible = this.appSettingsService.appSettings()?.metadataProviderSpecificFields;
    const sections = METADATA_FIELD_GROUPS.flatMap(group => {
      if (group.key === 'reviews') return [];
      if (group.key === 'audiobook' && (!book || !this.hasAudiobookFormat(book))) return [];
      const fields = group.key === 'providers' && visible
        ? group.fields.filter(field => visible[field.name])
        : group.fields.filter(hasValue);
      if (!fields.length) return [];
      const comic = fields[0].model === 'comic';
      const hasData = comic && fields.some(field =>
        [book?.metadata ? fieldValue(book.metadata, field) : null, this.fetchedValues()[field.name]]
          .some(value => value !== false && !isEmpty(value)),
      );
      return [{...group, fields, comic, hasData, icon: SECTION_ICONS[group.key]}];
    });
    const showComic = book?.primaryFile?.bookType === 'CBX' ||
      this.fetchedMetadataSignal().provider?.toLowerCase() === 'comicvine' || sections.some(section => section.hasData);
    return sections.filter(section => !section.comic || showComic);
  });

  constructor() {
    for (const field of PICKER_FIELDS) {
      this.metadataForm.addControl(field.lockName, new FormControl<MetadataFormValue>(false));
      if (hasValue(field)) this.metadataForm.addControl(field.name, new FormControl<MetadataFormValue>(null));
    }
    this.metadataForm.addControl('thumbnailUrl', new FormControl<MetadataFormValue>(null));
    this.metadataForm.addControl('audiobookThumbnailUrl', new FormControl<MetadataFormValue>(null));
  }

  protected enumLabel(field: Extract<MetadataField, {kind: 'enum'}>): string {
    const value = this.fetchedMetadata[field.name];
    if (value == null) return '';
    const keys: Readonly<Partial<Record<string, string>>> = field.labelKeys;
    const key = keys[value];
    return key ? this.t.translate(key) : String(value);
  }

  protected coverUrl(name: CoverControl): string | undefined {
    const value = this.metadataForm.controls[name].value;
    return typeof value === 'string' ? value : undefined;
  }

  async onSave(): Promise<void> {
    const bookId = this.currentBookId;
    const copiedFields = Object.keys(this.copiedFields).filter(field => this.copiedFields[field]);
    const audiobookCoverUrl = this.isAudibleProvider() && this.copiedFields['audiobookThumbnailUrl']
      ? this.fetchedMetadata.thumbnailUrl : undefined;

    this.isSaving.set(true);
    try {
      await this.updateMetadataMutation.mutateAsync(this.buildMetadataVariables());
      if (audiobookCoverUrl) {
        await this.setCoverFromUrlMutation.mutateAsync({bookId, target: 'audiobook', url: audiobookCoverUrl});
      }
      if (this.currentBookId === bookId) {
        this.savedFields.update(saved => ({
          ...saved,
          ...Object.fromEntries(copiedFields.map(field => [field, true])),
        }));
      }
    } catch {
      return;
    } finally {
      this.isSaving.set(false);
    }
  }

  private buildMetadataVariables(): UpdateBookMetadataVariables {
    this.sentValues = this.metadataForm.getRawValue();
    const bookId = this.currentBookId;
    const thumbnailUrl = this.getThumbnail();
    const metadata: Record<string, MetadataFormValue | undefined> = {};
    const comicMetadata: Record<string, MetadataFormValue | undefined> = {};
    const clearFlags: Partial<Record<BookMetadataClearField, boolean>> = {
      cover: this.copiedFields['thumbnailUrl'] === false && !thumbnailUrl && !!this.originalValues['thumbnailUrl'],
    };

    for (const field of PICKER_FIELDS) {
      const target = field.model === 'comic' ? comicMetadata : metadata;
      target[field.lockName] = this.metadataForm.controls[field.lockName].value;
      if (!hasValue(field)) continue;
      const value = this.toSavedValue(field);
      target[field.name] = value;
      if (field.model === 'book') {
        clearFlags[field.name] = isEmpty(value) && !isEmpty(this.originalValues[field.name]);
      }
    }

    return {
      bookId,
      metadata: {bookId, thumbnailUrl, ...metadata, comicMetadata},
      clearFlags,
      mergeCategories: false,
      replaceMode: 'REPLACE_WHEN_PROVIDED',
    };
  }

  private toSavedValue(field: MetadataValueField): MetadataFormValue | undefined {
    const value = this.metadataForm.controls[field.name].value;
    if (field.kind === 'list' || field.kind === 'set') return value ?? [];
    return isEmpty(value) ? undefined : value;
  }

  getThumbnail(): string | undefined {
    return this.copiedFields['thumbnailUrl'] ? this.fetchedMetadata.thumbnailUrl || undefined : undefined;
  }

  private updateMetadata(): void {
    this.updateMetadataMutation.mutate(this.buildMetadataVariables());
  }

  toggleLock(lockName: MetadataField['lockName']): void {
    const lock = this.metadataForm.controls[lockName];
    lock.setValue(!lock.value);
    this.updateMetadata();
  }

  copyMissing(): void {
    this.copyFields(true);
    const controls = this.metadataForm.controls;
    if (!controls['coverLocked'].value && isEmpty(controls['thumbnailUrl'].value)) {
      this.copyFetchedToCurrent('thumbnailUrl');
    }
  }

  copyAll(): void {
    this.copyFields(false);
  }

  private copyFields(missingOnly: boolean): void {
    const controls = this.metadataForm.controls;
    for (const field of PICKER_FIELDS) {
      if (!hasValue(field) || controls[field.lockName].value) continue;
      if (missingOnly && !isEmpty(controls[field.name].value)) continue;
      this.copyFetchedToCurrent(field.name);
    }
  }

  copyFetchedToCurrent(name: MetadataValueField['name'] | CoverControl): void {
    const value = this.fetchedValues()[name];
    if (isEmpty(value)) return;
    this.metadataForm.controls[name].setValue(value);
    this.copiedFields[name] = true;
  }

  lockAll(): void {
    this.setAllLocks(true);
  }

  unlockAll(): void {
    this.setAllLocks(false);
  }

  private setAllLocks(locked: boolean): void {
    this.metadataForm.patchValue(Object.fromEntries(PICKER_FIELDS.map(field => [field.lockName, locked])));
    this.updateMetadata();
  }

  isValueCopied(field: string): boolean {
    return this.copiedFields[field];
  }

  isValueSaved(field: string): boolean {
    return this.savedFields()[field];
  }

  goBackClick(): void {
    this.goBack.emit(true);
  }

  onMouseEnter(controlName: string): void {
    if (this.isValueCopied(controlName) && !this.isValueSaved(controlName)) {
      this.hoveredFields[controlName] = true;
    }
  }

  onMouseLeave(controlName: string): void {
    this.hoveredFields[controlName] = false;
  }

  resetField(name: string): void {
    this.metadataForm.controls[name].setValue(this.originalValues[name]);
    this.copiedFields[name] = false;
    this.hoveredFields[name] = false;
  }

  isAudibleProvider(): boolean {
    return this.fetchedMetadata.provider?.toLowerCase() === 'audible';
  }

  // Cover type detection methods
  hasEbookFormat(book: BookDetail): boolean {
    if (book.isPhysical) {
      return true;
    }
    const allFiles = [book.primaryFile, ...(book.alternativeFormats ?? [])].filter(f => f?.bookType);
    return allFiles.some(f => f!.bookType !== 'AUDIOBOOK');
  }

  hasAudiobookFormat(book: BookDetail): boolean {
    const allFiles = [book.primaryFile, ...(book.alternativeFormats ?? [])].filter(f => f?.bookType);
    return allFiles.some(f => f!.bookType === 'AUDIOBOOK');
  }

  supportsDualCovers(book: BookDetail): boolean {
    return this.hasEbookFormat(book) && this.hasAudiobookFormat(book);
  }
}
