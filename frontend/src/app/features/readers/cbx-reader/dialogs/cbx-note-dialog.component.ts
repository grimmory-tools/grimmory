import {Component, Input, output, OnChanges, SimpleChanges} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslocoPipe} from '@jsverse/transloco';
import {ReaderIconComponent} from '../../ebook-reader/shared/icon.component';
import {NOTE_COLORS} from '../../shared/note-colors';

export interface CbxNoteDialogData {
  pageNumber: number;
  noteId?: number;
  noteContent?: string;
  color?: string;
}

export interface CbxNoteDialogResult {
  noteContent: string;
  color: string;
}

@Component({
  selector: 'app-cbx-note-dialog',
  standalone: true,
  imports: [FormsModule, TranslocoPipe, ReaderIconComponent],
  templateUrl: './cbx-note-dialog.component.html',
  styleUrls: ['./cbx-note-dialog.component.scss']
})
export class CbxNoteDialogComponent implements OnChanges {
  @Input() data: CbxNoteDialogData | null = null;
  readonly saved = output<CbxNoteDialogResult>();
  readonly cancelled = output<void>();

  noteContent = '';
  selectedColor = '#FFC107';

  get isEditing(): boolean {
    return !!this.data?.noteId;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['data'] && this.data) {
      this.noteContent = this.data.noteContent || '';
      this.selectedColor = this.data.color || '#FFC107';
    }
  }

  noteColors = NOTE_COLORS;

  onSave(): void {
    if (this.noteContent.trim()) {
      this.saved.emit({
        noteContent: this.noteContent.trim(),
        color: this.selectedColor
      });
    }
  }

  onCancel(): void {
    this.cancelled.emit();
  }

  selectColor(color: string): void {
    this.selectedColor = color;
  }

  onOverlayClick(event: Event): void {
    if ((event.target as HTMLElement).classList.contains('dialog-overlay')) {
      this.onCancel();
    }
  }
}
