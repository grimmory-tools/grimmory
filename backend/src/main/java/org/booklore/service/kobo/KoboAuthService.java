package org.booklore.service.kobo;

import lombok.RequiredArgsConstructor;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.entity.BookEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.restriction.ContentRestrictionService;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@RequiredArgsConstructor
public class KoboAuthService {
    private final ContentRestrictionService contentRestrictionService;
    private final BookRepository bookRepository;

    public boolean checkBookAccess(BookLoreUser user, long bookId) {
        BookEntity bookEntity = bookRepository.findByIdWithMetadata(bookId).orElse(null);

        if (bookEntity == null) {
            return false;
        }

        if (user.getPermissions().isAdmin()) {
            return true;
        }

        boolean hasLibraryAccess = user.getAssignedLibraries().stream().anyMatch(library -> library.getId().equals(bookEntity.getLibrary().getId()));

        if (!hasLibraryAccess) {
            return false;
        }

        List<BookEntity> filteredBooks = contentRestrictionService.applyRestrictions(List.of(bookEntity), user.getId());

        return !filteredBooks.isEmpty();
    }
}
