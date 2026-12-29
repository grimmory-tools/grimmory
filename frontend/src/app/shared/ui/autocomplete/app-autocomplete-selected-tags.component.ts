import { CdkDrag, CdkDragHandle } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LucideGripVertical } from '@lucide/angular';

import { AppTagComponent } from '../tag/app-tag.component';
import { type TagSize } from '../tag/app-tag.variants';
import { type AppAutocompleteOption } from './app-autocomplete-option';

@Component({
  selector: 'app-autocomplete-selected-tags',
  standalone: true,
  imports: [AppTagComponent, CdkDrag, CdkDragHandle, LucideGripVertical],
  host: { class: 'contents' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (tag of tags(); track tag.value) {
      <app-tag
        cdkDrag
        [cdkDragDisabled]="!reorderable()"
        class="[&.cdk-drag-placeholder]:opacity-40
          [&.cdk-drag-animating]:transition-transform [&.cdk-drag-animating]:duration-[250ms] [&.cdk-drag-animating]:ease-out
          motion-reduce:[&.cdk-drag-animating]:transition-none
          [&.cdk-drag-preview]:cursor-grabbing [&.cdk-drag-preview]:rounded-full [&.cdk-drag-preview]:bg-card [&.cdk-drag-preview]:shadow-pop"
        [size]="size()"
        [removable]="removable()"
        [label]="tag.label"
        [removeLabel]="removeTagLabel()"
        (remove)="remove.emit(tag.value)">
        @if (reorderable()) {
          <svg
            lucideGripVertical
            cdkDragHandle
            class="cursor-grab text-text-muted pointer-coarse:-m-1.5 pointer-coarse:box-content pointer-coarse:p-1.5"
            aria-hidden="true"></svg>
        }
      </app-tag>
    }
  `,
})
export class AppAutocompleteSelectedTagsComponent {
  readonly tags = input<readonly AppAutocompleteOption[]>([]);
  readonly size = input<TagSize>('md');
  readonly removable = input(true);
  readonly reorderable = input(false);
  readonly removeTagLabel = input('');

  readonly remove = output<string>();
}
