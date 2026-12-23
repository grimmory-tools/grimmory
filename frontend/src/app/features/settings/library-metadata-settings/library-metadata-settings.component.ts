import {Component, computed, DestroyRef, effect, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {Accordion, AccordionPanel, AccordionHeader, AccordionContent} from '@openng/optimus-ui/accordion';
import {MessageService} from '@openng/optimus-ui/api';
import {Button} from '@openng/optimus-ui/button';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';
import {injectMutation, injectMutationState, type Mutation} from '@tanstack/angular-query';

import {Library} from '../../book/model/library.model';
import {withLegacyBookCache} from '../../book/service/book-command-legacy-adapter';
import {invalidateAllLegacyBooks} from '../../book/service/legacy-book-cache';
import {LibraryService} from '../../book/service/library.service';
import {MetadataRefreshOptions} from '../../metadata/model/request/metadata-refresh-options.model';
import {METADATA_PROVIDER_FIELDS, providerFieldRecord} from '../../../shared/metadata';
import {AppSettingKey, AppSettings} from '../../../shared/model/app-settings.model';
import {AppSettingsService} from '../../../shared/service/app-settings.service';
import {ExternalDocLinkComponent} from '../../../shared/components/external-doc-link/external-doc-link.component';
import {MetadataAdvancedFetchOptionsComponent} from '../../metadata/component/metadata-options-dialog/metadata-advanced-fetch-options/metadata-advanced-fetch-options.component';
import {metadataSourceCommandKeys} from '../../metadata/sources/metadata-source-command-keys';
import {MetadataSourceCommandService} from '../../metadata/sources/metadata-source-command.service';

@Component({
  selector: 'app-library-metadata-settings-component',
  standalone: true,
  imports: [FormsModule, MetadataAdvancedFetchOptionsComponent, Accordion, AccordionPanel, AccordionHeader, AccordionContent, ExternalDocLinkComponent, Button, Tooltip, TranslocoDirective],
  templateUrl: './library-metadata-settings.component.html',
  styleUrls: ['./library-metadata-settings.component.scss']
})
export class LibraryMetadataSettingsComponent {
  private readonly libraryService = inject(LibraryService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly messageService = inject(MessageService);
  private readonly sourceCommands = inject(MetadataSourceCommandService);
  private readonly t = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly exportSidecarsMutation = injectMutation(() => ({
    ...this.sourceCommands.exportLibrarySidecars(),
    onSuccess: ({exported}) => this.showMessage(
      'success',
      this.t.translate('settingsLibMeta.libraryOverrides.exportComplete'),
      this.t.translate('settingsLibMeta.libraryOverrides.exportSuccess', {count: exported}),
    ),
  }));
  private readonly importSidecarsMutation = injectMutation(() => withLegacyBookCache({
    ...this.sourceCommands.importLibrarySidecars(),
    onSuccess: ({imported}) => this.showMessage(
      'success',
      this.t.translate('settingsLibMeta.libraryOverrides.importComplete'),
      this.t.translate('settingsLibMeta.libraryOverrides.importSuccess', {count: imported}),
    ),
  }, invalidateAllLegacyBooks));
  private readonly exportingLibraryIds = injectMutationState(() => ({
    filters: {mutationKey: metadataSourceCommandKeys.exportLibrarySidecars(), status: 'pending'},
    select: ({state}: Mutation<unknown, Error, {libraryId: number}>) => state.variables?.libraryId,
  }));
  private readonly importingLibraryIds = injectMutationState(() => ({
    filters: {mutationKey: metadataSourceCommandKeys.importLibrarySidecars(), status: 'pending'},
    select: ({state}: Mutation<unknown, Error, {libraryId: number}>) => state.variables?.libraryId,
  }));
  protected readonly sidecarsBusy = computed(() =>
    this.exportingLibraryIds().length > 0 || this.importingLibraryIds().length > 0);

  defaultMetadataOptions: MetadataRefreshOptions = this.getDefaultMetadataOptions();
  libraryMetadataOptions: Record<number, MetadataRefreshOptions> = {};
  activePanel: number | null = null;
  isLocalStorage = true;
  private cachedDefaultOptions: Record<number, MetadataRefreshOptions> = {};

  constructor() {
    effect(() => {
      this.libraries.forEach(library => {
        if (library.id && !this.libraryMetadataOptions[library.id]) {
          const libraryOptions = this.getLibrarySpecificOptions(library.id);
          if (libraryOptions) {
            this.libraryMetadataOptions[library.id] = libraryOptions;
          }
        }
      });
    });

    effect(() => {
      const appSettings = this.appSettingsService.appSettings();
      if (appSettings) {
        this.isLocalStorage = appSettings.diskType === 'LOCAL';
        this.defaultMetadataOptions = appSettings.defaultMetadataRefreshOptions;
        this.cachedDefaultOptions = {};
        this.initializeLibraryOptions(appSettings);
        this.updateLibraryOptionsFromSettings();
      }
    });
  }

  get libraries(): Library[] {
    return this.libraryService.libraries();
  }

  onPanelChange(event: unknown) {
    this.activePanel = typeof event === 'number' ? event : null;
  }

  onDefaultMetadataOptionsSubmitted(options: MetadataRefreshOptions) {
    this.defaultMetadataOptions = options;
    this.saveDefaultMetadataOptions(options);
  }

  onLibraryMetadataOptionsSubmitted(libraryId: number, options: MetadataRefreshOptions) {
    this.libraryMetadataOptions[libraryId] = {...options, libraryId};
    this.saveLibraryMetadataOptions();
  }

  hasLibraryOverride(libraryId: number): boolean {
    return libraryId in this.libraryMetadataOptions;
  }

  getLibraryOptions(libraryId: number): MetadataRefreshOptions {
    if (this.libraryMetadataOptions[libraryId]) {
      return this.libraryMetadataOptions[libraryId];
    }
    if (!this.cachedDefaultOptions[libraryId]) {
      this.cachedDefaultOptions[libraryId] = {...this.defaultMetadataOptions, libraryId};
    }
    return this.cachedDefaultOptions[libraryId];
  }

  trackByLibrary(index: number, library: Library): number | undefined {
    return library.id;
  }

  private saveDefaultMetadataOptions(options: MetadataRefreshOptions) {
    const settingsToSave = [
      {
        key: AppSettingKey.QUICK_BOOK_MATCH,
        newValue: options
      }
    ];

    this.appSettingsService.saveSettings(settingsToSave).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.showMessage('success', this.t.translate('common.success'), this.t.translate('settingsLibMeta.defaultSettings.saveSuccess'));
        this.updateLibrariesUsingDefaults();
      },
      error: (error) => {
        console.error('Error saving default metadata options:', error);
        this.showMessage('error', this.t.translate('settingsLibMeta.defaultSettings.saveFailed'), this.t.translate('settingsLibMeta.defaultSettings.saveError'));
      }
    });
  }

  private saveLibraryMetadataOptions() {
    const libraryOptionsArray = Object.values(this.libraryMetadataOptions).filter(option =>
      option.libraryId !== null && option.libraryId !== undefined
    );

    const settingsToSave = [
      {
        key: AppSettingKey.LIBRARY_METADATA_REFRESH_OPTIONS,
        newValue: libraryOptionsArray
      }
    ];

    this.appSettingsService.saveSettings(settingsToSave).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.showMessage('success', this.t.translate('common.success'), this.t.translate('settingsLibMeta.libraryOverrides.saveSuccess'));
      },
      error: (error) => {
        console.error('Error saving library metadata options:', error);
        this.showMessage('error', this.t.translate('settingsLibMeta.libraryOverrides.saveFailed'), this.t.translate('settingsLibMeta.libraryOverrides.saveError'));
      }
    });
  }

  private updateLibrariesUsingDefaults() {
    Object.keys(this.libraryMetadataOptions).forEach(libraryIdStr => {
      const libraryId = parseInt(libraryIdStr, 10);
      if (!this.hasLibrarySpecificOptionsInSettings(libraryId)) {
        delete this.libraryMetadataOptions[libraryId];
      }
    });
  }

  private showMessage(severity: 'success' | 'error', summary: string, detail: string) {
    this.messageService.add({
      severity,
      summary,
      detail,
      life: 5000
    });
  }

  private initializeLibraryOptions(appSettings: AppSettings) {
    if (appSettings?.libraryMetadataRefreshOptions) {
      appSettings.libraryMetadataRefreshOptions.forEach(option => {
        if (option.libraryId) {
          this.libraryMetadataOptions[option.libraryId] = option;
        }
      });
    }
  }

  private updateLibraryOptionsFromSettings() {
    Object.keys(this.libraryMetadataOptions).forEach(libraryIdStr => {
      const libraryId = parseInt(libraryIdStr, 10);
      if (!this.hasLibrarySpecificOptions(libraryId)) {
        this.libraryMetadataOptions[libraryId] = {...this.defaultMetadataOptions};
      }
    });
  }

  private hasLibrarySpecificOptions(libraryId: number): boolean {
    return libraryId in this.libraryMetadataOptions;
  }

  private hasLibrarySpecificOptionsInSettings(libraryId: number): boolean {
    const settings = this.appSettingsService.appSettings();
    return settings?.libraryMetadataRefreshOptions?.some(
      option => option.libraryId === libraryId
    ) || false;
  }

  private getLibrarySpecificOptions(libraryId: number): MetadataRefreshOptions | null {
    const settings = this.appSettingsService.appSettings();
    return settings?.libraryMetadataRefreshOptions?.find(
      option => option.libraryId === libraryId
    ) ?? null;
  }

  private getDefaultMetadataOptions(): MetadataRefreshOptions {
    return {
      libraryId: null,
      refreshCovers: false,
      mergeCategories: false,
      reviewBeforeApply: false,
      fieldOptions: {
        title: {p1: null, p2: null, p3: null, p4: null},
        subtitle: {p1: null, p2: null, p3: null, p4: null},
        description: {p1: null, p2: null, p3: null, p4: null},
        authors: {p1: null, p2: null, p3: null, p4: null},
        publisher: {p1: null, p2: null, p3: null, p4: null},
        publishedDate: {p1: null, p2: null, p3: null, p4: null},
        seriesName: {p1: null, p2: null, p3: null, p4: null},
        seriesNumber: {p1: null, p2: null, p3: null, p4: null},
        seriesTotal: {p1: null, p2: null, p3: null, p4: null},
        isbn13: {p1: null, p2: null, p3: null, p4: null},
        isbn10: {p1: null, p2: null, p3: null, p4: null},
        language: {p1: null, p2: null, p3: null, p4: null},
        categories: {p1: null, p2: null, p3: null, p4: null},
        cover: {p1: null, p2: null, p3: null, p4: null},
        pageCount: {p1: null, p2: null, p3: null, p4: null},
        moods: {p1: null, p2: null, p3: null, p4: null},
        tags: {p1: null, p2: null, p3: null, p4: null},
        ...providerFieldRecord(METADATA_PROVIDER_FIELDS, () => ({p1: null, p2: null, p3: null, p4: null})),
      }
    };
  }

  exportSidecarForLibrary(libraryId: number, event: Event): void {
    event.stopPropagation();
    this.exportSidecarsMutation.mutate({libraryId});
  }

  importSidecarForLibrary(libraryId: number, event: Event): void {
    event.stopPropagation();
    this.importSidecarsMutation.mutate({libraryId});
  }

  isSidecarExporting(libraryId: number): boolean {
    return this.exportingLibraryIds().includes(libraryId);
  }

  isSidecarImporting(libraryId: number): boolean {
    return this.importingLibraryIds().includes(libraryId);
  }
}
