import {Component, DestroyRef, inject, OnInit, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {finalize} from 'rxjs';
import {Button} from '@openng/optimus-ui/button';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import {MessageService} from '@openng/optimus-ui/api';
import {RadioButton} from '@openng/optimus-ui/radiobutton';
import {FormsModule, ReactiveFormsModule} from '@angular/forms';
import {TableModule} from '@openng/optimus-ui/table';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {DynamicDialogRef} from '@openng/optimus-ui/dynamicdialog';
import {EmailV2ProviderService} from './email-v2-provider.service';
import {EmailProvider} from '../email-provider.model';
import {UserService} from '../../user-management/user.service';
import {DialogLauncherService} from '../../../../shared/services/dialog-launcher.service';
import {TranslocoDirective, TranslocoPipe, TranslocoService} from '@jsverse/transloco';
import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';

@Component({
  selector: 'app-email-v2-provider',
  imports: [
    Button,
    Checkbox,
    RadioButton,
    ReactiveFormsModule,
    TableModule,
    Tooltip,
    FormsModule,
    TranslocoDirective,
    TranslocoPipe,
    ProgressSpinner
  ],
  templateUrl: './email-v2-provider.component.html',
  styleUrl: './email-v2-provider.component.scss'
})
export class EmailV2ProviderComponent implements OnInit {
  private readonly dialogLauncherService = inject(DialogLauncherService);
  private readonly emailProvidersService = inject(EmailV2ProviderService);
  private readonly messageService = inject(MessageService);
  private readonly userService = inject(UserService);
  private readonly t = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  emailProviders: EmailProvider[] = [];
  editingProviderIds: number[] = [];
  ref: DynamicDialogRef | undefined | null;
  readonly loading = signal(false);
  private loadingRequestSeq = 0;
  private activeLoadingRequestSeq: number | null = null;
  defaultProviderId: unknown;
  currentUserId: number | null = null;
  isAdmin: boolean = false;

  ngOnInit(): void {
    this.loadCurrentUser();
    this.loadEmailProviders();
  }

  loadCurrentUser(): void {
    const currentUser = this.userService.getCurrentUser();
    this.currentUserId = currentUser?.id ?? null;
    this.isAdmin = currentUser?.permissions.admin ?? false;
  }

  loadEmailProviders(): void {
    const requestSeq = ++this.loadingRequestSeq;
    this.activeLoadingRequestSeq = requestSeq;
    this.loading.set(true);

    this.emailProvidersService.getEmailProviders().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (this.activeLoadingRequestSeq === requestSeq) {
          this.loading.set(false);
        }
      })
    ).subscribe({
      next: (emailProviders: EmailProvider[]) => {
        if (this.activeLoadingRequestSeq !== requestSeq) return;

        this.emailProviders = emailProviders.map((provider) => ({
          ...provider,
          isEditing: false,
        }));
        const defaultProvider = emailProviders.find((provider) => provider.defaultProvider);
        this.defaultProviderId = defaultProvider ? defaultProvider.id : null;
      },
      error: () => {
        if (this.activeLoadingRequestSeq !== requestSeq) return;

        this.emailProviders = [];
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('settingsEmail.provider.loadError'),
        });
      },
    });
  }

  toggleEdit(provider: EmailProvider): void {
    provider.isEditing = !provider.isEditing;
    if (provider.isEditing) {
      this.editingProviderIds.push(provider.id);
    } else {
      this.editingProviderIds = this.editingProviderIds.filter((id) => id !== provider.id);
    }
  }

  saveProvider(provider: EmailProvider): void {
    this.emailProvidersService.updateProvider(provider).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        provider.isEditing = false;
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('common.success'),
          detail: this.t.translate('settingsEmail.provider.updateSuccess'),
        });
        this.loadEmailProviders();
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('settingsEmail.provider.updateError'),
        });
      },
    });
  }

  deleteProvider(provider: EmailProvider): void {
    if (confirm(this.t.translate('settingsEmail.provider.deleteConfirm', {name: provider.name}))) {
      this.emailProvidersService.deleteProvider(provider.id).pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: () => {
          this.messageService.add({
            severity: 'success',
            summary: this.t.translate('common.success'),
            detail: this.t.translate('settingsEmail.provider.deleteSuccess', {name: provider.name}),
          });
          this.loadEmailProviders();
        },
        error: () => {
          this.messageService.add({
            severity: 'error',
            summary: this.t.translate('common.error'),
            detail: this.t.translate('settingsEmail.provider.deleteError'),
          });
        },
      });
    }
  }

  async openCreateProviderDialog() {
    this.ref = await this.dialogLauncherService.openEmailProviderDialog().catch(() => null);
    this.ref?.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((result) => {
      if (result) {
        this.loadEmailProviders();
      }
    });
  }

  setDefaultProvider(provider: EmailProvider) {
    this.emailProvidersService.setDefaultProvider(provider.id).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.defaultProviderId = provider.id;
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('settingsEmail.provider.defaultSetSummary'),
          detail: this.t.translate('settingsEmail.provider.defaultSetDetail', {name: provider.name}),
        });
      },
      error: (err: unknown) => {
        console.error('Failed to set default provider', err);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('settingsEmail.provider.defaultSetError', {name: provider.name}),
        });
      }
    });
  }

  setGlobalDefaultProvider(provider: EmailProvider): void {
    const clearing = provider.globalDefaultProvider === true;
    const request = clearing
      ? this.emailProvidersService.clearGlobalDefaultProvider()
      : this.emailProvidersService.setGlobalDefaultProvider(provider.id);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate(clearing ? 'settingsEmail.provider.globalDefaultClearedSummary' : 'settingsEmail.provider.globalDefaultSetSummary'),
          detail: this.t.translate(
            clearing ? 'settingsEmail.provider.globalDefaultClearedDetail' : 'settingsEmail.provider.globalDefaultSetDetail',
            {name: provider.name},
          ),
        });
        this.loadEmailProviders();
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('settingsEmail.provider.globalDefaultSetError', {name: provider.name}),
        });
      },
    });
  }

  canModifyProvider(provider: EmailProvider): boolean {
    return !provider.shared || provider.userId === this.currentUserId;
  }

  toggleShared(provider: EmailProvider): void {
    this.emailProvidersService.updateProvider(provider).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        const status = this.t.translate(provider.shared ? 'settingsEmail.provider.sharedStatusOn' : 'settingsEmail.provider.sharedStatusOff');
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('common.success'),
          detail: this.t.translate('settingsEmail.provider.sharedSuccess', {name: provider.name, status}),
        });
        this.loadEmailProviders();
      },
      error: () => {
        provider.shared = !provider.shared;
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('common.error'),
          detail: this.t.translate('settingsEmail.provider.sharedError'),
        });
      },
    });
  }
}
