import {Component, effect, inject, Input, OnChanges, OnInit, SimpleChanges} from '@angular/core';

import {MetadataRefreshType} from '../../model/request/metadata-refresh-type.enum';
import {MetadataRefreshOptions} from '../../model/request/metadata-refresh-options.model';

import {DynamicDialogConfig, DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {FormsModule} from '@angular/forms';
import {MetadataFetchOptionsComponent} from '../metadata-options-dialog/metadata-fetch-options/metadata-fetch-options.component';
import {Button} from '@openng/optimus-ui/button';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';

@Component({
  selector: 'app-multi-book-metadata-fetch-component',
  standalone: true,
  templateUrl: './multi-book-metadata-fetch-component.html',
  styleUrl: './multi-book-metadata-fetch-component.scss',
  imports: [MetadataFetchOptionsComponent, FormsModule, Button, TranslocoDirective, TranslocoPipe],
})
export class MultiBookMetadataFetchComponent implements OnInit, OnChanges {
  private readonly dynamicDialogConfig = inject(DynamicDialogConfig);
  dialogRef = inject(DynamicDialogRef);
  private readonly appSettingsService = inject(AppSettingsService);
  @Input() dialogData?: {
    libraryId?: number | null;
    bookIds?: number[];
    metadataRefreshType?: MetadataRefreshType;
  };

  bookIds: number[] = [];
  libraryId: number | null = null;
  metadataRefreshType: MetadataRefreshType = MetadataRefreshType.BOOKS;
  currentMetadataOptions!: MetadataRefreshOptions;
  expanded = false;

  constructor() {
    effect(() => {
      const settings = this.appSettingsService.appSettings();
      if (settings) {
        this.currentMetadataOptions = settings.defaultMetadataRefreshOptions;
      }
    });
  }

  ngOnInit(): void {
    this.applyContext(this.dialogData ?? this.dynamicDialogConfig.data ?? {});
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ('dialogData' in changes) {
      this.applyContext(changes['dialogData'].currentValue ?? {});
    }
  }

  private applyContext(context: {
    libraryId?: number | null;
    bookIds?: number[];
    metadataRefreshType?: MetadataRefreshType;
  }): void {
    this.bookIds = context.bookIds ?? [];
    this.libraryId = context.libraryId ?? null;
    this.metadataRefreshType = context.metadataRefreshType ?? MetadataRefreshType.BOOKS;
  }

  get isLibraryRefresh(): boolean {
    return this.metadataRefreshType === MetadataRefreshType.LIBRARY;
  }
}
