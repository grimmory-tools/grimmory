package org.booklore.service.library;

import org.booklore.mapper.BookMapper;
import org.booklore.model.dto.settings.LibraryFile;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.NotificationService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BookRestorationServiceTest {

    @Mock
    private BookRepository bookRepository;
    @Mock
    private BookMapper bookMapper;
    @Mock
    private NotificationService notificationService;

    @InjectMocks
    private BookRestorationService bookRestorationService;

    @Test
    void restoresBookWhenItsOnlySupplementReturns() {
        LibraryEntity library = LibraryEntity.builder().id(1L).build();
        LibraryPathEntity libraryPath = LibraryPathEntity.builder().path("/books").build();
        BookFileEntity supplement = BookFileEntity.builder().id(1L).fileSubPath("Dune").fileName("map.pdf").build();
        BookEntity book = BookEntity.builder().id(1L).libraryPath(libraryPath).bookFiles(Set.of(supplement)).deleted(true).build();
        supplement.setBook(book);
        LibraryFile returned = LibraryFile.builder().libraryEntity(library).libraryPathEntity(libraryPath).fileSubPath("Dune").fileName("map.pdf").build();
        when(bookRepository.findDeletedByLibraryIdWithFiles(1L)).thenReturn(List.of(book));

        bookRestorationService.restoreDeletedBooks(List.of(returned));

        assertThat(book.getDeleted()).isFalse();
    }
}
