import {HttpErrorResponse} from '@angular/common/http';
import {OptimusBookStepperComponent} from '../optimus-book-stepper/optimus-book-stepper.component';
import {Component, computed, DestroyRef, inject, Input, input, OnInit, output, signal, type OutputEmitterRef} from "@angular/core";
import {Button} from "@openng/optimus-ui/button";
import {Divider} from "@openng/optimus-ui/divider";
import {FormControl, FormRecord, ReactiveFormsModule} from "@angular/forms";
import {sample} from "rxjs";
import {MessageService} from "@openng/optimus-ui/api";
import type {BookMetadata} from '../../../../book/model/book.model';
import type {BookCoverTarget, BookMetadataClearField, UpdateBookMetadataVariables} from '../../../../book/data/book-command.models';
import {BookCommandService} from '../../../../book/data/book-command.service';
import {withLegacyBookCache} from '../../../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../../../book/service/legacy-book-cache';
import {UrlHelperService} from "../../../../../shared/service/url-helper.service";
import {CoverComponent} from "../../../../../shared/components/cover/cover.component";
import {hasMetadataWriter, METADATA_FIELD_GROUPS, METADATA_FIELDS, METADATA_PROVIDER_FIELDS, type MetadataField} from '../../../../../shared/metadata';
import {FileUpload, FileUploadHandlerEvent} from "@openng/optimus-ui/fileupload";
import {BookMetadataManageService} from "../../../../book/service/book-metadata-manage.service";
import {ProgressSpinner} from "@openng/optimus-ui/progressspinner";
import {Tooltip} from "@openng/optimus-ui/tooltip";
import {filter, take} from "rxjs/operators";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {BookDialogHelperService} from "../../../../book/service/book-dialog-helper.service";
import {UserService} from '../../../../settings/user-management/user.service';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';

import {MetadataFieldComponent} from '../../../../../shared/metadata/metadata-field/metadata-field.component';
import type {BookDetail, BookDetailComicMetadata, BookDetailMetadata} from '../../../../book/data/book-response.models';
import {injectMutation, QueryClient} from '@tanstack/angular-query';
import {MetadataSourceCommandService} from '../../../sources/metadata-source-command.service';
import {MetadataSourceQueryService} from '../../../sources/metadata-source-query.service';
import {mergeRefreshedValues} from '../merge-refreshed-values';

type MetadataFormValue = string | number | boolean | string[] | null;
type MetadataValueField = Exclude<MetadataField, {readonly kind: 'image' | 'reviews'}>;

const COMIC_FIELDS = METADATA_FIELDS.filter(field => field.model === 'comic');

// SAFETY: the record is built from the same rows its type comes from, so every field name is a key.
const FIELDS_BY_NAME = Object.fromEntries(METADATA_FIELDS.map(field => [field.name, field])) as {
  readonly [Field in MetadataField as Field['name']]: Field
};

function hasValue(field: MetadataField): field is MetadataValueField {
  return field.kind !== 'image' && field.kind !== 'reviews';
}

function isEmpty(value: MetadataFormValue | undefined): boolean {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

@Component({
  selector: "app-metadata-editor",
  standalone: true,
  templateUrl: "./metadata-editor.component.html",
  styleUrls: ["./metadata-editor.component.scss"],
  imports: [
    Button,
    Divider,
    ReactiveFormsModule,
    FileUpload,
    ProgressSpinner,
    Tooltip,
    TranslocoDirective,
    TranslocoPipe,
    CoverComponent,
    MetadataFieldComponent,
    OptimusBookStepperComponent,
  ],
})
export class MetadataEditorComponent implements OnInit {
  private readonly messageService = inject(MessageService);
  private readonly bookCommands = inject(BookCommandService);
  private readonly bookMetadataManageService = inject(BookMetadataManageService);
  private readonly metadataSourceCommands = inject(MetadataSourceCommandService);
  protected urlHelper = inject(UrlHelperService);
  private readonly bookDialogHelperService = inject(BookDialogHelperService);
  private readonly userService = inject(UserService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly t = inject(TranslocoService);
  private readonly queryClient = inject(QueryClient);
  private readonly sources = inject(MetadataSourceQueryService);

  private readonly updateMetadataMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.updateMetadata(), invalidateAllLegacyBooks));
  protected readonly uploadCoverMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.uploadCover(), invalidateAllLegacyBooks));
  private readonly regenerateCoverMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.regenerateCover(), invalidateAllLegacyBooks));
  private readonly generateCoverMutation = injectMutation(() => withLegacyBookCache(
    this.bookCommands.generateCover(), invalidateAllLegacyBooks));
  private readonly refreshMetadataMutation = injectMutation(() => this.metadataSourceCommands.refreshMetadata());

  protected readonly fields = FIELDS_BY_NAME;
  protected readonly mainRows = [
    ['title', 'subtitle', 'language'],
    ['authors', 'publisher', 'publishedDate'],
    ['categories'],
    ['moods', 'tags'],
    ['seriesName', 'seriesNumber', 'seriesTotal', 'reviews'],
    ['isbn10', 'isbn13', 'ageRating', 'contentRating', 'pageCount'],
  ] satisfies MetadataField['name'][][];
  protected readonly audiobookFields: readonly MetadataField[] = METADATA_FIELD_GROUPS.find(group => group.key === 'audiobook')?.fields ?? [];
  protected readonly comicFields = COMIC_FIELDS.filter(field => field.kind !== 'set' && field.kind !== 'text');
  protected readonly comicListFields = COMIC_FIELDS.filter(field => field.kind === 'set');
  protected readonly comicNoteFields = COMIC_FIELDS.filter(field => field.kind === 'text');
  protected readonly providerFields = computed(() => {
    const visible = this.appSettingsService.appSettings()?.metadataProviderSpecificFields;
    return visible ? METADATA_PROVIDER_FIELDS.filter(field => visible[field.name]) : METADATA_PROVIDER_FIELDS;
  });
  private currentBook: BookDetail | null = null;

  @Input()
  set book(value: BookDetail | null) {
    this.currentBook = value;

    const metadata = value?.metadata;
    if (!metadata) return;

    const values = this.toFormValues(metadata);
    this.metadataForm.setValue(metadata.bookId === this.currentBookId
      ? mergeRefreshedValues(values, this.metadataForm.getRawValue(), [this.serverValues, this.sentValues])
      : values);
    this.currentBookId = metadata.bookId;
    this.serverValues = values;
    this.sentValues = values;
  }

  get book(): BookDetail | null {
    return this.currentBook;
  }

  readonly nextBookClicked = output<void>();
  readonly previousBookClicked = output<void>();
  readonly position = input<{current: number; total: number} | null>(null);

  readonly metadataForm = new FormRecord<FormControl<MetadataFormValue>>({});
  currentBookId!: number;
  private serverValues: Record<string, MetadataFormValue> = {};
  private sentValues: Record<string, MetadataFormValue> = {};
  isLoading = false;
  readonly isSaving = signal(false);
  readonly isGeneratingCover = computed(() =>
    this.generateCoverMutation.isPending() && this.generateCoverMutation.variables().target === 'ebook');
  readonly isGeneratingAudiobookCover = computed(() =>
    this.generateCoverMutation.isPending() && this.generateCoverMutation.variables().target === 'audiobook');

  readonly isAutoFetching = computed(() => this.refreshMetadataMutation.isPending());
  isFetchingFromFile = false;
  autoSaveEnabled = false;
  private stepSavePending = false;

  comicSectionExpanded = true;
  audiobookSectionExpanded = true;
  providerSectionExpanded = true;

  constructor() {
    for (const field of METADATA_FIELDS) {
      this.metadataForm.addControl(field.lockName, new FormControl<MetadataFormValue>(false));
      if (hasValue(field)) this.metadataForm.addControl(field.name, new FormControl<MetadataFormValue>(null));
    }
  }

  ngOnInit(): void {
    const user = this.userService.currentUser();
    if (user) {
      this.autoSaveEnabled = user.userSettings.autoSaveMetadata ?? false;
    }
  }

  private toFormValues(metadata: BookDetailMetadata | BookMetadata): Record<string, MetadataFormValue> {
    const comicMetadata: BookDetailComicMetadata | undefined = metadata.comicMetadata;
    const values: Record<string, MetadataFormValue> = {};
    for (const field of METADATA_FIELDS) {
      values[field.lockName] = (field.model === 'comic' ? comicMetadata?.[field.lockName] : metadata[field.lockName]) ?? false;
      if (!hasValue(field)) continue;
      values[field.name] = this.toFormValue(field, field.model === 'comic' ? comicMetadata?.[field.name] : metadata[field.name]);
    }
    return values;
  }

  private toFormValue(field: MetadataValueField, value: MetadataFormValue | undefined): MetadataFormValue {
    if (field.kind !== 'list' && field.kind !== 'set') return value ?? null;
    const values = Array.isArray(value) ? [...value] : [];
    return field.kind === 'set' ? values.sort() : values;
  }

  async onSave(): Promise<boolean> {
    const bookId = this.currentBookId;
    this.isSaving.set(true);
    try {
      const variables = this.buildMetadataVariables();
      this.metadataForm.markAsPristine();
      await this.updateMetadataMutation.mutateAsync(variables);
      return true;
    } catch {
      if (this.currentBookId === bookId) {
        this.metadataForm.markAsDirty();
      }
      return false;
    } finally {
      this.isSaving.set(false);
    }
  }

  toggleLock(lockName: MetadataField['lockName']): void {
    const lock = this.metadataForm.controls[lockName];
    lock.setValue(!lock.value);
    this.updateMetadata();
  }

  setAllLocks(locked: boolean): void {
    this.metadataForm.patchValue(Object.fromEntries(METADATA_FIELDS.map(field => [field.lockName, locked])));
    this.updateMetadata();
  }

  private buildMetadataVariables(): UpdateBookMetadataVariables {
    this.sentValues = this.metadataForm.getRawValue();
    const bookId = this.currentBookId;
    const metadata: Record<string, MetadataFormValue | undefined> = {};
    const savedMetadata = this.currentBook?.metadata;
    const comicMetadata: Record<string, MetadataFormValue | undefined> = {};
    const clearFlags: Partial<Record<BookMetadataClearField, boolean>> = {};

    for (const field of METADATA_FIELDS) {
      const target = field.model === 'comic' ? comicMetadata : metadata;
      target[field.lockName] = this.metadataForm.controls[field.lockName].value;
      if (!hasValue(field)) continue;
      const value = this.toSavedValue(field);
      target[field.name] = value;
      if (field.model === 'book') {
        clearFlags[field.name] = isEmpty(value) && !isEmpty(savedMetadata?.[field.name]);
      }
    }

    return {
      bookId,
      metadata: {bookId, ...metadata, comicMetadata},
      clearFlags,
      mergeCategories: false,
      replaceMode: 'REPLACE_ALL',
    };
  }

  private toSavedValue(field: MetadataValueField): MetadataFormValue | undefined {
    const value = this.metadataForm.controls[field.name].value;
    if (field.kind === 'list' || field.kind === 'set') return value ?? [];
    return isEmpty(value) ? undefined : value;
  }

  private updateMetadata(): void {
    this.updateMetadataMutation.mutate(this.buildMetadataVariables());
  }

  onUpload({files}: FileUploadHandlerEvent, target: BookCoverTarget): void {
    this.uploadCoverMutation.mutate({bookId: this.currentBookId, target, file: files[0]});
  }

  regenerateCover(bookId: number, target: BookCoverTarget): void {
    this.regenerateCoverMutation.mutate({bookId, target});
  }

  generateCustomCover(bookId: number, target: BookCoverTarget): void {
    this.generateCoverMutation.mutate({bookId, target});
  }

  autoFetch(bookId: number): void {
    this.refreshMetadataMutation.mutate({refreshType: 'BOOKS', bookIds: [bookId]});
  }

  private applyFileMetadata(metadata: BookMetadata): void {
    const kept = new Map<string, unknown>();
    for (const lockKey of Object.keys(this.metadataForm.controls).filter(key => key.endsWith('Locked'))) {
      kept.set(lockKey, this.metadataForm.get(lockKey)?.value);
      if (this.metadataForm.get(lockKey)?.value === true) {
        const field = lockKey.slice(0, -'Locked'.length);
        kept.set(field, this.metadataForm.get(field)?.value);
      }
    }
    this.metadataForm.setValue(this.toFormValues(metadata));
    kept.forEach((value, key) => this.metadataForm.get(key)?.setValue(value));
  }

  async fetchFromFile(bookId: number): Promise<void> {
    this.isFetchingFromFile = true;
    try {
      this.applyFileMetadata(await this.queryClient.query(this.sources.fileMetadata(bookId)));
      this.metadataForm.markAsDirty();
      this.messageService.add({
        severity: 'info',
        summary: this.t.translate('metadata.editor.toast.successSummary'),
        detail: this.t.translate('metadata.editor.toast.fileMetadataLoaded'),
      });
    } catch (err) {
      const message: unknown = err instanceof HttpErrorResponse ? err.error?.message : null;
      this.messageService.add({
        severity: 'error',
        summary: this.t.translate('metadata.editor.toast.errorSummary'),
        detail: typeof message === 'string' ? message : this.t.translate('metadata.editor.toast.fileMetadataFailed'),
      });
    } finally {
      this.isFetchingFromFile = false;
    }
  }

  onNext() {
    void this.stepAfterSave(this.nextBookClicked);
  }

  onPrevious() {
    void this.stepAfterSave(this.previousBookClicked);
  }

  private async stepAfterSave(clicked: OutputEmitterRef<void>): Promise<void> {
    if (this.stepSavePending) return;
    if (this.autoSaveEnabled && this.metadataForm.dirty) {
      this.stepSavePending = true;
      try {
        const saved = await this.onSave();
        if (!saved || this.destroyRef.destroyed) return;
      } finally {
        this.stepSavePending = false;
      }
    }
    clicked.emit();
  }

  async openCoverSearch() {
    const ref = await this.bookDialogHelperService.openCoverSearchDialog(this.currentBookId, 'ebook');
    ref?.onClose.pipe(
      take(1),
      filter(result => !!result),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  protected readonly sample = sample;

  onFieldChange(): void {
    this.metadataForm.markAsDirty();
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
    return this.bookMetadataManageService.supportsDualCovers(book);
  }

  isCBX(book: BookDetail): boolean {
    return book.primaryFile?.bookType === 'CBX';
  }

  isAudiobook(book: BookDetail): boolean {
    return book.primaryFile?.bookType === 'AUDIOBOOK';
  }

  hasWriter(book: BookDetail): boolean {
    return hasMetadataWriter(book.primaryFile?.bookType);
  }

  async openAudiobookCoverSearch() {
    const ref = await this.bookDialogHelperService.openCoverSearchDialog(this.currentBookId, 'audiobook');
    ref?.onClose.pipe(
      take(1),
      filter(result => !!result),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }
}
