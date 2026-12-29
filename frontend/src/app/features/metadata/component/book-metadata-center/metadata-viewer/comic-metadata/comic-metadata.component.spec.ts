import {TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {describe, expect, it} from 'vitest';
import {createBook, createMetadata} from '../metadata-viewer.testing';
import {ComicMetadataComponent} from './comic-metadata.component';

describe('ComicMetadataComponent', () => {
  it('formats comic metadata helpers', () => {
    TestBed.configureTestingModule({providers: [{provide: Router, useValue: {}}]});
    const component = TestBed.runInInjectionContext(() => new ComicMetadataComponent());

    expect(component.hasComicMetadata(createBook({metadata: createMetadata({comicMetadata: {issueNumber: '7'}})}))).toBe(true);
    expect(component.hasAnyCreators({pencillers: ['A']})).toBe(true);
    expect(component.formatWebLink('https://example.com/books/very/long/path/segment/that/exceeds/limit')).toContain('example.com');
  });
});
