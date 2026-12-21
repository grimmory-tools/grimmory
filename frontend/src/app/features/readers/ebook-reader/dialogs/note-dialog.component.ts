import {Component, Input, output, OnChanges, SimpleChanges} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslocoDirective, TranslocoPipe} from '@jsverse/transloco';
import {ReaderIconComponent} from '../shared/icon.component';

export interface NoteDialogData {
  cfi: string;
  selectedText?: string;
  chapterTitle?: string;
  noteId?: number;
  noteContent?: string;
  color?: string;
}

export interface NoteDialogResult {
  noteContent: string;
  color: string;
}

@Component({
  selector: 'app-reader-note-dialog',
  standalone: true,
  imports: [FormsModule, TranslocoDirective, TranslocoPipe, ReaderIconComponent],
  templateUrl: './note-dialog.component.html',
  styleUrls: ['./note-dialog.component.scss']
})
export class ReaderNoteDialogComponent implements OnChanges {
  @Input() data: NoteDialogData | null = null;
  readonly saved = output<NoteDialogResult>();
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

  noteColors = [
    {name: 'amber', value: '#FFC107'},
    {name: 'green', value: '#4CAF50'},
    {name: 'blue', value: '#2196F3'},
    {name: 'pink', value: '#E91E63'},
    {name: 'purple', value: '#9C27B0'},
    {name: 'deepOrange', value: '#FF5722'}
  ];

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
