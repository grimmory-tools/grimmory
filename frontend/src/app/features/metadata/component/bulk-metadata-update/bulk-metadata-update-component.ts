import {Component, inject, OnInit} from '@angular/core';
import {FormBuilder, FormGroup, FormsModule, ReactiveFormsModule} from '@angular/forms';

import {InputText} from '@openng/optimus-ui/inputtext';
import {Button} from '@openng/optimus-ui/button';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {DatePicker} from '@openng/optimus-ui/datepicker';
import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {MessageService} from '@openng/optimus-ui/api';
import {FacetSuggestionsDirective} from '../../../book/components/facet-suggestions.directive';
import {BookMetadataManageService} from '../../../book/service/book-metadata-manage.service';
import {BulkMetadataUpdateRequest} from '../../../book/model/book.model';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {
  BOOK_AGE_RATING_LABEL_KEYS,
  BOOK_AGE_RATINGS,
  BOOK_CONTENT_RATING_LABEL_KEYS,
  BOOK_CONTENT_RATINGS,
} from '../../../book/data/book-values';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import {AutoComplete} from '@openng/optimus-ui/autocomplete';
import {AutoCompleteSelectEvent} from '@openng/optimus-ui/autocomplete';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {Select} from '@openng/optimus-ui/select';

@Component({
  selector: 'app-bulk-metadata-update-component',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    InputText,
    Button,
    Tooltip,
    DatePicker,
    Checkbox,
    ProgressSpinner,
    AutoComplete,
    Select,
    FacetSuggestionsDirective,
    TranslocoDirective,
    TranslocoPipe,
  ],
  providers: [MessageService],
  templateUrl: './bulk-metadata-update-component.html',
  styleUrl: './bulk-metadata-update-component.scss'
})
export class BulkMetadataUpdateComponent implements OnInit {
  private readonly config = inject(DynamicDialogConfig);
  readonly ref = inject(DynamicDialogRef);
  private readonly fb = inject(FormBuilder);
  private readonly bookMetadataManageService = inject(BookMetadataManageService);
  private readonly messageService = inject(MessageService);
  private readonly t = inject(TranslocoService);
  metadataForm!: FormGroup;
  bookIds: number[] = [];
  mergeCategories = true;
  mergeMoods = true;
  mergeTags = true;
  loading = false;
  selectedCoverFile: File | null = null;

  clearFields = {
    authors: false,
    publisher: false,
    language: false,
    seriesName: false,
    seriesTotal: false,
    publishedDate: false,
    genres: false,
    moods: false,
    tags: false,
    ageRating: false,
    contentRating: false,
  };

  readonly ageRatingOptions = BOOK_AGE_RATINGS.map(value => ({
    label: this.t.translate(BOOK_AGE_RATING_LABEL_KEYS[value]),
    value,
  }));
  readonly contentRatingOptions = BOOK_CONTENT_RATINGS.map(value => ({
    label: this.t.translate(BOOK_CONTENT_RATING_LABEL_KEYS[value]),
    value,
  }));

  ngOnInit(): void {
    this.bookIds = this.config.data?.bookIds ?? [];

    this.metadataForm = this.fb.group({
      authors: [],
      publisher: [''],
      language: [''],
      seriesName: [''],
      seriesTotal: [''],
      publishedDate: [null],
      genres: [],
      moods: [],
      tags: [],
      ageRating: [null],
      contentRating: [null]
    });
  }

  onFieldClearToggle(field: keyof typeof this.clearFields): void {
    const control = this.metadataForm.get(field);
    if (!control) return;

    if (this.clearFields[field]) {
      control.disable();
      control.setValue(null);
    } else {
      control.enable();
    }
  }

  onAutoCompleteSelect(fieldName: string, event: AutoCompleteSelectEvent) {
    const values = (this.metadataForm.get(fieldName)?.value as string[]) || [];
    if (!values.includes(event.value as string)) {
      this.metadataForm.get(fieldName)?.setValue([...values, event.value as string]);
    }
    (event.originalEvent.target as HTMLInputElement).value = "";
  }

  onAutoCompleteKeyUp(fieldName: string, event: KeyboardEvent) {
    if (event.key === "Enter") {
      const input = event.target as HTMLInputElement;
      const value = input.value?.trim();
      if (value) {
        const values = this.metadataForm.get(fieldName)?.value || [];
        if (!values.includes(value)) {
          this.metadataForm.get(fieldName)?.setValue([...values, value]);
        }
        input.value = "";
      }
    }
  }

  onFormKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      if ((event.target as HTMLElement)?.tagName === 'BUTTON' &&
        (event.target as HTMLButtonElement)?.type === 'submit') {
        return;
      }
      event.preventDefault();
    }
  }

  onSubmit(): void {
    if (!this.metadataForm.valid) return;

    const formValue = this.metadataForm.value;

    const payload: BulkMetadataUpdateRequest = {
      bookIds: this.bookIds,

      authors: this.clearFields.authors ? [] : (formValue.authors?.length ? formValue.authors : undefined),
      clearAuthors: this.clearFields.authors,

      publisher: this.clearFields.publisher ? '' : (formValue.publisher?.trim() || undefined),
      clearPublisher: this.clearFields.publisher,

      language: this.clearFields.language ? '' : (formValue.language?.trim() || undefined),
      clearLanguage: this.clearFields.language,

      seriesName: this.clearFields.seriesName ? '' : (formValue.seriesName?.trim() || undefined),
      clearSeriesName: this.clearFields.seriesName,

      seriesTotal: this.clearFields.seriesTotal ? null : (formValue.seriesTotal || undefined),
      clearSeriesTotal: this.clearFields.seriesTotal,

      publishedDate: this.clearFields.publishedDate
        ? null
        : (formValue.publishedDate ? new Date(formValue.publishedDate).toISOString().split('T')[0] : undefined),
      clearPublishedDate: this.clearFields.publishedDate,

      genres: this.clearFields.genres ? [] : (formValue.genres?.length ? formValue.genres : undefined),
      clearGenres: this.clearFields.genres,

      moods: this.clearFields.moods ? [] : (formValue.moods?.length ? formValue.moods : undefined),
      clearMoods: this.clearFields.moods,

      tags: this.clearFields.tags ? [] : (formValue.tags?.length ? formValue.tags : undefined),
      clearTags: this.clearFields.tags,

      ageRating: this.clearFields.ageRating ? null : (formValue.ageRating ?? undefined),
      clearAgeRating: this.clearFields.ageRating,

      contentRating: this.clearFields.contentRating ? null : (formValue.contentRating ?? undefined),
      clearContentRating: this.clearFields.contentRating,

      mergeCategories: this.mergeCategories,
      mergeMoods: this.mergeMoods,
      mergeTags: this.mergeTags
    };

    this.loading = true;
    this.bookMetadataManageService.updateBooksMetadata(payload).subscribe({
      next: () => {
        if (this.selectedCoverFile) {
          this.bookMetadataManageService.bulkUploadCover(this.bookIds, this.selectedCoverFile).subscribe({
            next: () => {
              this.loading = false;
              this.messageService.add({
                severity: 'success',
                summary: this.t.translate('metadata.bulkUpdate.toast.coverUpdatedSummary'),
                detail: this.t.translate('metadata.bulkUpdate.toast.coverUpdatedDetail')
              });
              this.ref.close(true);
            },
            error: err => {
              console.error('Bulk cover upload failed:', err);
              this.loading = false;
              this.messageService.add({
                severity: 'warn',
                summary: this.t.translate('metadata.bulkUpdate.toast.coverFailedSummary'),
                detail: this.t.translate('metadata.bulkUpdate.toast.coverFailedDetail')
              });
              this.ref.close(true);
            }
          });
        } else {
          this.loading = false;
          this.messageService.add({
            severity: 'success',
            summary: this.t.translate('metadata.bulkUpdate.toast.updatedSummary'),
            detail: this.t.translate('metadata.bulkUpdate.toast.updatedDetail')
          });
          this.ref.close(true);
        }
      },
      error: err => {
        console.error('Bulk metadata update failed:', err);
        this.loading = false;
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('metadata.bulkUpdate.toast.updateFailedSummary'),
          detail: this.t.translate('metadata.bulkUpdate.toast.updateFailedDetail')
        });
      }
    });
  }

  onCoverFileSelect(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.selectedCoverFile = input.files[0];
    }
  }

  clearCoverFile(): void {
    this.selectedCoverFile = null;
  }
}
