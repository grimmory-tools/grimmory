package org.booklore.service.kobo;

import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.Shelf;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.ShelfEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.ShelfService;
import org.booklore.service.book.BookAccessService;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class KoboBookServiceTest {
    @Mock private KoboCompatibilityService koboCompatibilityService;

    @Mock private BookAccessService bookAccessService;

    @Mock private BookRepository bookRepository;

    @Mock private ShelfService shelfService;

    @InjectMocks
    private KoboBookService koboBookService;

    @Nested
    class GetBooks {
        @Test
        void shouldReturnOnlyAccessibleAndCompatibleBooks() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            ShelfEntity shelfEntity = ShelfEntity.builder().id(100L).build();

            BookEntity bookA = BookEntity.builder().shelves(Set.of(shelfEntity)).id(1001L).build();
            BookEntity bookB = BookEntity.builder().shelves(Set.of(shelfEntity)).id(1002L).build();
            BookEntity bookC = BookEntity.builder().shelves(Set.of(shelfEntity)).id(1003L).build();

            when(bookAccessService.isAccessible(eq(user), eq(bookA))).thenReturn(true);
            when(bookAccessService.isAccessible(eq(user), eq(bookC))).thenReturn(false);

            when(koboCompatibilityService.isBookSupportedForKobo(eq(bookA))).thenReturn(true);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(bookB))).thenReturn(false);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(bookC))).thenReturn(true);

            when(bookRepository.findAllWithMetadataByShelfId(100L))
                    .thenReturn(List.of(bookA, bookB, bookC));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var books = koboBookService.getBooks(user);

            assertThat(books).hasSize(1);
            assertThat(books).isEqualTo(List.of(bookA));
        }

        @Test
        void shouldDoNothingWhenNoShelf() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();

            when(shelfService.getUserKoboShelf()).thenReturn(null);

            var books = koboBookService.getBooks(user);

            assertThat(books).isEmpty();
            verify(shelfService).getUserKoboShelf();
            verify(bookAccessService, never()).isAccessible(eq(user), any());
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(any());
            verify(bookRepository, never()).findAllWithMetadataByShelfId(any());
        }

    }

    @Nested
    class GetBooksById {
        @Test
        void shouldReturnOnlyAccessibleAndCompatibleBooks() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            ShelfEntity shelfEntity = ShelfEntity.builder().id(100L).build();

            BookEntity bookA = BookEntity.builder().shelves(Set.of(shelfEntity)).id(1001L).build();
            BookEntity bookB = BookEntity.builder().shelves(Set.of(shelfEntity)).id(1002L).build();
            BookEntity bookC = BookEntity.builder().shelves(Set.of(shelfEntity)).id(1003L).build();
            BookEntity bookD = BookEntity.builder().shelves(Set.of()).id(1004L).build();

            when(bookAccessService.isAccessible(eq(user), eq(bookA))).thenReturn(true);
            when(bookAccessService.isAccessible(eq(user), eq(bookC))).thenReturn(false);

            when(koboCompatibilityService.isBookSupportedForKobo(eq(bookA))).thenReturn(true);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(bookB))).thenReturn(false);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(bookC))).thenReturn(true);

            when(bookRepository.findAllByIdsForKobo(Set.of(1001L, 1002L, 1003L, 1004L)))
                    .thenReturn(List.of(bookA, bookB, bookC, bookD));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var books = koboBookService.getBooks(user, Set.of(1001L, 1002L, 1003L, 1004L));

            assertThat(books).hasSize(1);
            assertThat(books).isEqualTo(List.of(bookA));

            verify(bookAccessService, never()).isAccessible(user, bookB);
            verify(bookAccessService, never()).isAccessible(user, bookD);
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(bookD);
        }

        @Test
        void shouldDoNothingWhenEmptyInputIds() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();

            var books = koboBookService.getBooks(user, Set.of());

            assertThat(books).isEmpty();
            verify(shelfService, never()).getUserKoboShelf();
            verify(bookAccessService, never()).isAccessible(eq(user), any());
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(any());
            verify(bookRepository, never()).findAllByIdsForKobo(any());
        }

        @Test
        void shouldDoNothingWhenNoShelf() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();

            when(shelfService.getUserKoboShelf()).thenReturn(null);

            var books = koboBookService.getBooks(user, Set.of(1001L));

            assertThat(books).isEmpty();
            verify(shelfService).getUserKoboShelf();
            verify(bookAccessService, never()).isAccessible(eq(user), any());
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(any());
            verify(bookRepository, never()).findAllByIdsForKobo(any());
        }

    }

    @Nested
    class GetBook {
        @Test
        void shouldReturnBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(bookAccessService.isAccessible(eq(user), eq(book))).thenReturn(true);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(book))).thenReturn(true);

            when(bookRepository.findByIdForKobo(1001L)).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isNotEmpty();
            assertThat(actual).contains(book);
        }

        @Test
        void shouldIgnoreMissingBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(bookRepository.findByIdForKobo(1001L)).thenReturn(Optional.empty());
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));
        }

        @Test
        void shouldIgnoreMissingKoboShelf() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();

            when(shelfService.getUserKoboShelf()).thenReturn(null);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isEmpty();
            verify(bookRepository, never()).findByIdForKobo(any());
        }

        @Test
        void shouldIgnoreInaccessibleBooks() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(bookAccessService.isAccessible(eq(user), eq(book))).thenReturn(false);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(book))).thenReturn(true);

            when(bookRepository.findByIdForKobo(1001L)).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isEmpty();
        }

        @Test
        void shouldIgnoreIncompatibleBooks() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(koboCompatibilityService.isBookSupportedForKobo(eq(book))).thenReturn(false);

            when(bookRepository.findByIdForKobo(1001L)).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
        }

        @Test
        void shouldIgnoreNullShelfBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(null)
                    .id(1001L)
                    .build();

            when(bookRepository.findByIdForKobo(1001L)).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));
        }

        @Test
        void shouldIgnoreNoShelfBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of())
                    .id(1001L)
                    .build();

            when(bookRepository.findByIdForKobo(1001L)).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));
        }

        @Test
        void shouldIgnoreWrongShelfBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(102L).build()))
                    .id(1001L)
                    .build();

            when(bookRepository.findByIdForKobo(1001L)).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBook(user, 1001L);

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));
        }
    }

    @Nested
    class GetBookByCoverHash {
        @Test
        void shouldReturnBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(bookAccessService.isAccessible(eq(user), eq(book))).thenReturn(true);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(book))).thenReturn(true);

            when(bookRepository.findByBookCoverHashForKobo("example")).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isNotEmpty();
            assertThat(actual).contains(book);
        }

        @Test
        void shouldIgnoreMissingBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(bookRepository.findByBookCoverHashForKobo("example")).thenReturn(Optional.empty());
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));
        }

        @Test
        void shouldIgnoreMissingKoboShelf() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(shelfService.getUserKoboShelf()).thenReturn(null);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isEmpty();
            verify(bookRepository, never()).findByBookCoverHashForKobo(any());
        }

        @Test
        void shouldIgnoreInaccessibleBooks() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(bookAccessService.isAccessible(eq(user), eq(book))).thenReturn(false);
            when(koboCompatibilityService.isBookSupportedForKobo(eq(book))).thenReturn(true);

            when(bookRepository.findByBookCoverHashForKobo("example")).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isEmpty();
        }

        @Test
        void shouldIgnoreIncompatibleBooks() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(100L).build()))
                    .id(1001L)
                    .build();

            when(koboCompatibilityService.isBookSupportedForKobo(eq(book))).thenReturn(false);

            when(bookRepository.findByBookCoverHashForKobo("example")).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
        }

        @Test
        void shouldIgnoreNullShelfBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(null)
                    .id(1001L)
                    .build();

            when(bookRepository.findByBookCoverHashForKobo("example")).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));
        }

        @Test
        void shouldIgnoreNoShelfBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of())
                    .id(1001L)
                    .build();

            when(bookRepository.findByBookCoverHashForKobo("example")).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));
        }

        @Test
        void shouldIgnoreWrongShelfBook() {
            BookLoreUser user = BookLoreUser.builder().id(1L).build();
            Shelf shelf = Shelf.builder().id(100L).build();
            BookEntity book = BookEntity.builder()
                    .shelves(Set.of(ShelfEntity.builder().id(102L).build()))
                    .id(1001L)
                    .build();

            when(bookRepository.findByBookCoverHashForKobo("example")).thenReturn(Optional.of(book));
            when(shelfService.getUserKoboShelf()).thenReturn(shelf);

            var actual = koboBookService.getBookByCoverHash(user, "example");

            assertThat(actual).isEmpty();

            verify(bookAccessService, never()).isAccessible(eq(user), eq(book));
            verify(koboCompatibilityService, never()).isBookSupportedForKobo(eq(book));

        }
    }
}
