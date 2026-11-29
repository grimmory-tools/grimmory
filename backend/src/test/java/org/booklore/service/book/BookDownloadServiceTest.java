package org.booklore.service.book;

import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.repository.*;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.kobo.CbxConversionService;
import org.booklore.service.kobo.KepubConversionService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class BookDownloadServiceTest {

    @Mock private BookRepository bookRepository;

    @Mock private BookFileRepository bookFileRepository;

    @Mock private KepubConversionService kepubConversionService;

    @Mock private CbxConversionService cbxConversionService;

    @Mock private AppSettingService appSettingService;

    @InjectMocks
    private BookDownloadService bookDownloadService;

    @TempDir
    private Path tempDir;

    @Test
    public void downloadBook_includesContentDispositionAscii() throws Exception {
        String expected = "attachment; filename=\"example.epub\"";

        BookEntity bookEntity = getSampleBook("example.epub");
        when(bookRepository.findByIdWithBookFiles(1L)).thenReturn(Optional.of(bookEntity));


        String actual = bookDownloadService.downloadBook(1L)
                .getHeaders()
                .getFirst("Content-Disposition");

        assertEquals(expected, actual);
    }

    @Test
    public void downloadBook_includesContentDispositionUTF8() throws Exception {
        String expected = "attachment; filename=\"_xample.epub\"; filename*=UTF-8''%C9%87xample.epub";

        BookEntity bookEntity = getSampleBook("ɇxample.epub");
        when(bookRepository.findByIdWithBookFiles(1L)).thenReturn(Optional.of(bookEntity));


        String actual = bookDownloadService.downloadBook(1L)
                .getHeaders()
                .getFirst("Content-Disposition");

        assertEquals(expected, actual);
    }

    private BookEntity getSampleBook(String filename) throws Exception {
        Path library = tempDir.resolve("library");
        Path subpath = library.resolve("subpath");
        Files.createDirectories(subpath);
        Files.createFile(subpath.resolve(filename));

        LibraryPathEntity libraryPathEntity = LibraryPathEntity
                .builder()
                .path(library.toString())
                .build();

        BookFileEntity bookFileEntity = BookFileEntity.builder()
                .fileName(filename)
                .fileSubPath("subpath")
                .build();

        BookEntity bookEntity = BookEntity.builder()
                .bookFiles(Set.of(bookFileEntity))
                .libraryPath(libraryPathEntity)
                .build();

        // Ensure we've set the identity here.
        bookFileEntity.setBook(bookEntity);

        return bookEntity;
    }
}
