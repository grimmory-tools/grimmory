package org.booklore.service.kobo;

import lombok.RequiredArgsConstructor;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.Shelf;
import org.booklore.model.entity.BookEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.ShelfService;
import org.booklore.service.book.BookAccessService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class KoboBookService {
    private final BookAccessService bookAccessService;
    private final ShelfService shelfService;
    private final BookRepository bookRepository;
    private final KoboCompatibilityService koboCompatibilityService;

    private boolean hasShelf(BookEntity book, Shelf shelf) {
        return book.getShelves() != null && book.getShelves()
                .stream()
                .anyMatch(s -> shelf.getId().equals(s.getId()));
    }

    private boolean isAccessibleToKobo(BookEntity book, BookLoreUser user, Shelf shelf) {
        return (
                hasShelf(book, shelf)
                && koboCompatibilityService.isBookSupportedForKobo(book)
                && bookAccessService.isAccessible(user, book)
        );
    }

    @Transactional
    public List<BookEntity> getBooks(BookLoreUser user) {
        Shelf shelf = shelfService.getUserKoboShelf();

        if (shelf == null) {
            return List.of();
        }

        return bookRepository.findAllWithMetadataByShelfId(shelf.getId())
                .stream()
                .filter(book -> isAccessibleToKobo(book, user, shelf))
                .toList();
    }

    @Transactional
    public List<BookEntity> getBooks(BookLoreUser user, Set<Long> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }

        Shelf shelf = shelfService.getUserKoboShelf();

        if (shelf == null) {
            return List.of();
        }

        return bookRepository.findAllByIdsForKobo(ids)
                .stream()
                .filter(book -> isAccessibleToKobo(book, user, shelf))
                .toList();
    }

    @Transactional
    public Optional<BookEntity> getBook(BookLoreUser user, Long bookId) {
        Shelf shelf = shelfService.getUserKoboShelf();

        if (shelf == null) {
            return Optional.empty();
        }

        return bookRepository.findByIdForKobo(bookId)
                .filter(book -> isAccessibleToKobo(book, user, shelf));
    }

    @Transactional
    public Optional<BookEntity> getBookByCoverHash(BookLoreUser user, String coverHash) {
        Shelf shelf = shelfService.getUserKoboShelf();

        if (shelf == null) {
            return Optional.empty();
        }

        return bookRepository.findByBookCoverHashForKobo(coverHash)
                .filter(book -> isAccessibleToKobo(book, user, shelf));
    }
}
