import {ChangeDetectionStrategy, Component, computed, effect, inject, Input, OnInit, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Button} from '@openng/optimus-ui/button';
import {InputText} from '@openng/optimus-ui/inputtext';
import {Select} from '@openng/optimus-ui/select';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';
import {MessageService} from '@openng/optimus-ui/api';
import {injectMutation, injectQuery, QueryClient} from '@tanstack/angular-query';
import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {AuthorCommandService} from '../../data/author-command.service';
import {type AuthorMetadataSearchParams} from '../../data/author-query-params';
import {AuthorQueryService} from '../../data/author-query.service';
import {type AuthorSearchResult} from '../../data/author-query.models';

const NO_SEARCH: AuthorMetadataSearchParams = {region: 'us', query: ''};

interface RegionOption {
  label: string;
  value: string;
}

@Component({
  selector: 'app-author-match',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './author-match.component.html',
  styleUrls: ['./author-match.component.scss'],
  imports: [
    FormsModule,
    Button,
    InputText,
    Select,
    ProgressSpinner,
    TranslocoDirective
  ]
})
export class AuthorMatchComponent implements OnInit {
  private readonly appSettings = inject(AppSettingsService);
  private readonly authorQueries = inject(AuthorQueryService);
  private readonly authorCommands = inject(AuthorCommandService);
  private readonly queryClient = inject(QueryClient);
  private readonly messageService = inject(MessageService);
  private readonly t = inject(TranslocoService);

  @Input({required: true}) authorId!: number;
  @Input({required: true}) authorName!: string;
  readonly authorMatched = output<void>();

  readonly searchQuery = signal('');
  readonly asinQuery = signal('');
  readonly selectedRegion = signal('us');
  private readonly submitted = signal<AuthorMetadataSearchParams | null>(null);
  protected readonly searchResults = injectQuery(() => ({
    ...this.authorQueries.metadataSearch(this.authorId, this.submitted() ?? NO_SEARCH),
    enabled: this.submitted() !== null,
  }));
  protected readonly matchMutation = injectMutation(() => this.authorCommands.match());
  readonly results = computed(() => this.searchResults.data() ?? []);
  readonly hasSearched = computed(() => this.submitted() !== null);

  readonly canSearch = computed(() => !!this.searchQuery().trim() || !!this.asinQuery().trim());

  regionOptions: RegionOption[] = [
    {label: 'US', value: 'us'},
    {label: 'UK', value: 'uk'},
    {label: 'AU', value: 'au'},
    {label: 'CA', value: 'ca'},
    {label: 'IN', value: 'in'},
    {label: 'FR', value: 'fr'},
    {label: 'DE', value: 'de'},
    {label: 'IT', value: 'it'},
    {label: 'ES', value: 'es'},
    {label: 'JP', value: 'jp'},
    {label: 'NL', value: 'nl'},
    {label: 'BR', value: 'br'},
    {label: 'SG', value: 'sg'},
    {label: 'MX', value: 'mx'},
    {label: 'SE', value: 'se'},
    {label: 'PL', value: 'pl'},
    {label: 'AE', value: 'ae'},
    {label: 'SA', value: 'sa'},
    {label: 'TR', value: 'tr'}
  ];

  constructor() {
    effect(() => {
      if (this.searchResults.isError()) {
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('authorBrowser.match.toast.searchFailedSummary'),
          detail: this.t.translate('authorBrowser.match.toast.searchFailedDetail'),
          life: 3000
        });
      }
    });
  }

  ngOnInit(): void {
    this.searchQuery.set(this.authorName);
    const domain = this.appSettings.appSettings()?.metadataProviderSettings?.amazon?.domain;
    this.selectedRegion.set(authorRegionForAmazonDomain(domain));
  }

  search(): void {
    if (!this.canSearch()) return;
    const region = this.selectedRegion();
    const asin = this.asinQuery();
    const params: AuthorMetadataSearchParams = asin.trim() ? {region, asin} : {region, query: this.searchQuery()};
    void this.queryClient.resetQueries({queryKey: this.authorQueries.metadataSearch(this.authorId, params).queryKey, exact: true});
    this.submitted.set(params);
  }

  matchAuthor(result: AuthorSearchResult): void {
    const request = {source: result.source, providerId: result.providerId ?? result.asin, asin: result.asin, region: this.selectedRegion()};
    this.matchMutation.mutate({authorId: this.authorId, request}, {
      onSuccess: () => {
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('authorBrowser.match.toast.matchSuccessSummary'),
          detail: this.t.translate('authorBrowser.match.toast.matchSuccessDetail'),
          life: 3000
        });
        this.authorMatched.emit();
      },
      onError: () => this.messageService.add({
        severity: 'error',
        summary: this.t.translate('authorBrowser.match.toast.matchFailedSummary'),
        detail: this.t.translate('authorBrowser.match.toast.matchFailedDetail'),
        life: 3000,
      }),
    });
  }
}

const AMAZON_DOMAIN_REGION_MAP: Record<string, string> = {
  com: 'us',
  'co.uk': 'uk',
  'com.au': 'au',
  ca: 'ca',
  in: 'in',
  fr: 'fr',
  de: 'de',
  it: 'it',
  es: 'es',
  'co.jp': 'jp',
  nl: 'nl',
  'com.br': 'br',
  sg: 'sg',
  'com.mx': 'mx',
  se: 'se',
  pl: 'pl',
  ae: 'ae',
  sa: 'sa',
  tr: 'tr',
};

function authorRegionForAmazonDomain(domain: string | null | undefined): string {
  return AMAZON_DOMAIN_REGION_MAP[domain ?? 'com'] ?? 'us';
}
