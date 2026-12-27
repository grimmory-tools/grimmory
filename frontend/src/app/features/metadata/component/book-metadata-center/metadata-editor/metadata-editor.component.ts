import {HttpErrorResponse} from '@angular/common/http';
import {OptimusBookStepperComponent} from '../optimus-book-stepper/optimus-book-stepper.component';
import {Component, computed, DestroyRef, inject, Input, input, OnInit, output, type OutputEmitterRef} from "@angular/core";
import {Button} from "@openng/optimus-ui/button";
import {Divider} from "@openng/optimus-ui/divider";
import {FormControl, FormRecord, ReactiveFormsModule} from "@angular/forms";
import {Observable, sample} from "rxjs";
import {MessageService} from "@openng/optimus-ui/api";
import {BookMetadata, MetadataClearFlags, MetadataUpdateWrapper} from "../../../../book/model/book.model";
import {UrlHelperService} from "../../../../../shared/service/url-helper.service";
import {CoverComponent} from "../../../../../shared/components/cover/cover.component";
import {hasMetadataWriter, METADATA_FIELD_GROUPS, METADATA_FIELDS, METADATA_PROVIDER_FIELDS, type MetadataField} from '../../../../../shared/metadata';
import {FileUpload, FileUploadEvent,} from "@openng/optimus-ui/fileupload";
import {HttpResponse} from "@angular/common/http";
import {BookService} from "../../../../book/service/book.service";
import {BookMetadataManageService} from "../../../../book/service/book-metadata-manage.service";
import {ProgressSpinner} from "@openng/optimus-ui/progressspinner";
import {Tooltip} from "@openng/optimus-ui/tooltip";
import {filter, finalize, take, tap} from "rxjs/operators";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {MetadataRefreshType} from "../../../model/request/metadata-refresh-type.enum";
import {TaskHelperService} from '../../../../settings/task-management/task-helper.service';
import {BookDialogHelperService} from "../../../../book/service/book-dialog-helper.service";
import {UserService} from '../../../../settings/user-management/user.service';
import {AppSettingsService} from '../../../../../shared/service/app-settings.service';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';

import {MetadataFieldComponent} from '../../../../../shared/metadata/metadata-field/metadata-field.component';
import type {BookDetail, BookDetailComicMetadata, BookDetailMetadata} from '../../../../book/data/book-response.models';
import {QueryClient} from '@tanstack/angular-query';
import {MetadataSourceQueryService} from '../../../sources/metadata-source-query.service';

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
  private readonly bookService = inject(BookService);
  private readonly bookMetadataManageService = inject(BookMetadataManageService);
  private readonly taskHelperService = inject(TaskHelperService);
  protected urlHelper = inject(UrlHelperService);
  private readonly bookDialogHelperService = inject(BookDialogHelperService);
  private readonly userService = inject(UserService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly t = inject(TranslocoService);
  private readonly queryClient = inject(QueryClient);
  private readonly sources = inject(MetadataSourceQueryService);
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

    this.currentBookId = metadata.bookId;
    if (this.refreshingBookIds.has(value.id)) {
      this.refreshingBookIds.delete(value.id);
      this.isAutoFetching = false;
    }

    this.populateFormFromMetadata(metadata);
  }

  get book(): BookDetail | null {
    return this.currentBook;
  }

  readonly nextBookClicked = output<void>();
  readonly previousBookClicked = output<void>();
  readonly position = input<{current: number; total: number} | null>(null);

  readonly metadataForm = new FormRecord<FormControl<MetadataFormValue>>({});
  currentBookId!: number;
  isUploading = false;
  isLoading = false;
  isSaving = false;
  isGeneratingCover = false;
  isGeneratingAudiobookCover = false;

  refreshingBookIds = new Set<number>();
  isAutoFetching = false;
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

  private populateFormFromMetadata(metadata: BookDetailMetadata | BookMetadata): void {
    const comicMetadata: BookDetailComicMetadata | undefined = metadata.comicMetadata;
    const values: Record<string, MetadataFormValue> = {};
    for (const field of METADATA_FIELDS) {
      values[field.lockName] = (field.model === 'comic' ? comicMetadata?.[field.lockName] : metadata[field.lockName]) ?? false;
      if (!hasValue(field)) continue;
      values[field.name] = this.toFormValue(field, field.model === 'comic' ? comicMetadata?.[field.name] : metadata[field.name]);
    }
    this.metadataForm.setValue(values);
  }

  private toFormValue(field: MetadataValueField, value: MetadataFormValue | undefined): MetadataFormValue {
    if (field.kind !== 'list' && field.kind !== 'set') return value ?? null;
    const values = Array.isArray(value) ? [...value] : [];
    return field.kind === 'set' ? values.sort() : values;
  }

  onSave(): void {
    this.saveMetadata().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  saveMetadata(): Observable<unknown> {
    this.isSaving = true;
    return this.bookMetadataManageService
      .updateBookMetadata(
        this.currentBookId,
        this.buildMetadataWrapper(),
        false
      )
      .pipe(
        tap({
          next: () => {
            this.isSaving = false;
            this.messageService.add({
              severity: "info",
              summary: this.t.translate('metadata.editor.toast.successSummary'),
              detail: this.t.translate('metadata.editor.toast.metadataUpdated'),
            });
            this.metadataForm.markAsPristine();
          },
          error: (err: unknown) => {
            this.isSaving = false;
            const errorMessage =
              err && typeof err === 'object' && 'error' in err && err.error &&
              typeof err.error === 'object' && 'message' in err.error &&
              typeof err.error.message === 'string'
                ? err.error.message
                : this.t.translate('metadata.editor.toast.metadataUpdateFailed');
            this.messageService.add({
              severity: "error",
              summary: this.t.translate('metadata.editor.toast.errorSummary'),
              detail: errorMessage,
            });
          },
        })
      );
  }

  toggleLock(lockName: MetadataField['lockName']): void {
    const lock = this.metadataForm.controls[lockName];
    lock.setValue(!lock.value);
    this.updateMetadata(undefined);
  }

  setAllLocks(locked: boolean): void {
    this.metadataForm.patchValue(Object.fromEntries(METADATA_FIELDS.map(field => [field.lockName, locked])));
    this.updateMetadata(locked);
  }

  private buildMetadataWrapper(): MetadataUpdateWrapper {
    const metadata: BookMetadata = {bookId: this.currentBookId};
    const savedMetadata = this.currentBook?.metadata;
    const comicMetadata: Record<string, MetadataFormValue> = {};
    const clearFlags: MetadataClearFlags = {};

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
    metadata.comicMetadata = comicMetadata;

    return {metadata, clearFlags};
  }

  private toSavedValue(field: MetadataValueField): MetadataFormValue {
    const value = this.metadataForm.controls[field.name].value;
    if (field.kind === 'list' || field.kind === 'set') return value ?? [];
    return isEmpty(value) ? null : value;
  }

  private updateMetadata(shouldLockAllFields: boolean | undefined): void {
    const metadataUpdateWrapper = this.buildMetadataWrapper();
    this.bookMetadataManageService
      .updateBookMetadata(this.currentBookId, metadataUpdateWrapper, false)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (shouldLockAllFields !== undefined) {
            this.messageService.add({
              severity: "success",
              summary: shouldLockAllFields
                ? this.t.translate('metadata.editor.toast.metadataLocked')
                : this.t.translate('metadata.editor.toast.metadataUnlocked'),
              detail: shouldLockAllFields
                ? this.t.translate('metadata.editor.toast.allFieldsLocked')
                : this.t.translate('metadata.editor.toast.allFieldsUnlocked'),
            });
          }
        },
        error: () => {
          this.messageService.add({
            severity: "error",
            summary: this.t.translate('metadata.editor.toast.errorSummary'),
            detail: this.t.translate('metadata.editor.toast.lockStateFailed'),
          });
        },
      });
  }

  getUploadCoverUrl(): string {
    return this.bookMetadataManageService.getUploadCoverUrl(this.currentBookId);
  }

  onBeforeSend(): void {
    this.isUploading = true;
  }

  onUpload(event: FileUploadEvent): void {
    const response: HttpResponse<unknown> =
      event.originalEvent as HttpResponse<unknown>;
    if (response?.status === 200) {
      this.isUploading = false;
      this.bookService.handleBookMetadataUpdate(this.currentBookId);
    } else {
      this.isUploading = false;
      this.messageService.add({
        severity: "error",
        summary: this.t.translate('metadata.editor.toast.uploadFailedSummary'),
        detail: this.t.translate('metadata.editor.toast.uploadFailedDetail'),
        life: 3000,
      });
    }
  }

  onUploadError() {
    this.isUploading = false;
    this.messageService.add({
      severity: "error",
      summary: this.t.translate('metadata.editor.toast.uploadErrorSummary'),
      detail: this.t.translate('metadata.editor.toast.uploadErrorDetail'),
      life: 3000,
    });
  }

  regenerateCover(bookId: number) {
    this.bookMetadataManageService.regenerateCover(bookId).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.coverRegenerated'),
        });
      },
      error: (err: unknown) => {
        const errorMessage =
          err && typeof err === 'object' && 'error' in err && err.error &&
          typeof err.error === 'object' && 'message' in err.error &&
          typeof err.error.message === 'string'
            ? err.error.message
            : this.t.translate('metadata.editor.toast.coverRegenFailed');
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: errorMessage,
        });
      }
    });
  }

  generateCustomCover(bookId: number) {
    this.isGeneratingCover = true;
    this.bookMetadataManageService.generateCustomCover(bookId).pipe(
      finalize(() => this.isGeneratingCover = false),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.customCoverGenerated'),
        });
      },
      error: () => {
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: this.t.translate('metadata.editor.toast.customCoverFailed'),
        });
      }
    });
  }

  regenerateAudiobookCover(bookId: number) {
    this.bookMetadataManageService.regenerateAudiobookCover(bookId).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.audiobookCoverRegenerated'),
        });
      },
      error: (err) => {
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: err?.error?.message || this.t.translate('metadata.editor.toast.audiobookCoverRegenFailed'),
        });
      }
    });
  }

  generateCustomAudiobookCover(bookId: number) {
    this.isGeneratingAudiobookCover = true;
    this.bookMetadataManageService.generateCustomAudiobookCover(bookId).pipe(
      finalize(() => this.isGeneratingAudiobookCover = false),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.messageService.add({
          severity: "success",
          summary: this.t.translate('metadata.editor.toast.successSummary'),
          detail: this.t.translate('metadata.editor.toast.customAudiobookCoverGenerated'),
        });
      },
      error: () => {
        this.messageService.add({
          severity: "error",
          summary: this.t.translate('metadata.editor.toast.errorSummary'),
          detail: this.t.translate('metadata.editor.toast.customAudiobookCoverFailed'),
        });
      }
    });
  }

  autoFetch(bookId: number) {
    this.refreshingBookIds.add(bookId);
    this.isAutoFetching = true;

    this.taskHelperService.refreshMetadataTask({
      refreshType: MetadataRefreshType.BOOKS,
      bookIds: [bookId],
    }).subscribe({
      next: () => {
        this.isAutoFetching = false;
      },
      error: () => {
        this.isAutoFetching = false;
      },
      complete: () => {
        this.isAutoFetching = false;
        this.refreshingBookIds.delete(bookId);
      }
    });

    setTimeout(() => {
      this.isAutoFetching = false;
      this.refreshingBookIds.delete(bookId);
    }, 15000);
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
    this.populateFormFromMetadata(metadata);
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
    this.stepAfterSave(this.nextBookClicked);
  }

  onPrevious() {
    this.stepAfterSave(this.previousBookClicked);
  }

  private stepAfterSave(clicked: OutputEmitterRef<void>) {
    if (this.stepSavePending) return;
    if (this.autoSaveEnabled && this.metadataForm.dirty) {
      this.stepSavePending = true;
      this.saveMetadata()
        .pipe(finalize(() => this.stepSavePending = false), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => clicked.emit());
    } else {
      clicked.emit();
    }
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

  getUploadAudiobookCoverUrl(): string {
    return this.bookMetadataManageService.getUploadAudiobookCoverUrl(this.currentBookId);
  }

  async openAudiobookCoverSearch() {
    const ref = await this.bookDialogHelperService.openCoverSearchDialog(this.currentBookId, 'audiobook');
    ref?.onClose.pipe(
      take(1),
      filter(result => !!result),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  onAudiobookCoverUpload(event: FileUploadEvent): void {
    const response: HttpResponse<unknown> =
      event.originalEvent as HttpResponse<unknown>;
    if (response?.status === 200) {
      this.isUploading = false;
      this.bookService.handleBookMetadataUpdate(this.currentBookId);
    } else {
      this.isUploading = false;
      this.messageService.add({
        severity: 'error',
        summary: this.t.translate('metadata.editor.toast.uploadFailedSummary'),
        detail: this.t.translate('metadata.editor.toast.audiobookUploadFailed'),
        life: 3000,
      });
    }
  }
}
