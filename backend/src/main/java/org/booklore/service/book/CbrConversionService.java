package org.booklore.service.book;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.config.AppProperties;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.ApiError;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.request.BulkCbrConversionRequest;
import org.booklore.model.dto.response.BulkCbrConversionResponse;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.ArchiveService;
import org.booklore.service.file.FileFingerprint;
import org.booklore.service.restriction.ContentRestrictionService;
import org.booklore.service.watcher.BookFileEventSuppression;
import org.booklore.util.ArchiveUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class CbrConversionService {
    private final ArchiveService archiveService;
    private final BookRepository bookRepository;
    private final AuthenticationService authenticationService;
    private final ContentRestrictionService contentRestrictionService;
    private final AppProperties appProperties;
    private final BookFileEventSuppression eventSuppression;

    @Transactional
    public BulkCbrConversionResponse convert(BulkCbrConversionRequest request) {
        if (!appProperties.isLocalStorage()) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("CBR conversion requires local storage");
        }
        List<Long> ids = request.getBookIds().stream().distinct().toList();
        if (ids.size() > 500) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("At most 500 books can be converted at once");
        }

        BookLoreUser user = authenticationService.getAuthenticatedUser();
        List<BulkCbrConversionResponse.Item> items = new ArrayList<>();
        int converted = 0;
        int skipped = 0;
        int failed = 0;
        for (Long id : ids) {
            BookEntity book = bookRepository.findByIdWithBookFiles(id)
                    .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(id));
            if (!user.getPermissions().isAdmin()
                    && user.getAssignedLibraries().stream().noneMatch(library -> library.getId().equals(book.getLibrary().getId()))) {
                throw ApiError.FORBIDDEN.createException("You are not authorized to access this book.");
            }
            if (!user.getPermissions().isAdmin() && contentRestrictionService.applyRestrictions(List.of(book), user.getId()).isEmpty()) {
                throw ApiError.FORBIDDEN.createException("You are not authorized to access this book.");
            }

            List<BookFileEntity> cbrFiles = book.getBookFiles().stream()
                    .filter(BookFileEntity::isBookFormat)
                    .filter(file -> file.getFileName() != null && file.getFileName().toLowerCase().endsWith(".cbr"))
                    .toList();
            if (cbrFiles.isEmpty()) {
                skipped++;
                items.add(new BulkCbrConversionResponse.Item(id, null, "SKIPPED", "NO_CBR_FILE"));
                continue;
            }

            for (BookFileEntity file : cbrFiles) {
                String originalName = file.getFileName();
                Path source = null;
                Path target = null;
                Path temp = null;
                Path backup = null;
                String originalHash = file.getCurrentHash();
                Long originalSize = file.getFileSizeKb();
                ArchiveUtils.ArchiveType originalArchiveType = file.getArchiveType();
                try {
                    source = file.getFullFilePath();
                    target = source.resolveSibling(originalName.substring(0, originalName.length() - 4) + ".cbz");
                    if (!Files.isRegularFile(source)) {
                        skipped++;
                        items.add(new BulkCbrConversionResponse.Item(id, originalName, "SKIPPED", "SOURCE_NOT_FOUND"));
                        continue;
                    }
                    if (Files.exists(target)) {
                        skipped++;
                        items.add(new BulkCbrConversionResponse.Item(id, originalName, "SKIPPED", "CBZ_ALREADY_EXISTS"));
                        continue;
                    }

                    temp = source.resolveSibling("." + target.getFileName() + "." + UUID.randomUUID() + ".tmp");
                    backup = source.resolveSibling("." + source.getFileName() + "." + UUID.randomUUID() + ".bak");
                    archiveService.convertRarToZip(source, temp);
                    String convertedHash = FileFingerprint.generateHash(temp);
                    long convertedSizeKb = Math.max(1, Files.size(temp) / 1024);
                    file.setFileName(target.getFileName().toString());
                    file.setArchiveType(ArchiveUtils.ArchiveType.ZIP);
                    file.setCurrentHash(convertedHash);
                    file.setFileSizeKb(convertedSizeKb);
                    bookRepository.save(book);
                    eventSuppression.suppress(source, Duration.ofMinutes(2), false);
                    eventSuppression.suppress(target, Duration.ofMinutes(2), false);
                    eventSuppression.suppress(backup, Duration.ofMinutes(2), false);
                    Files.move(source, backup, StandardCopyOption.ATOMIC_MOVE);
                    try {
                        Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE);
                    } catch (IOException moveFailure) {
                        Files.move(backup, source, StandardCopyOption.ATOMIC_MOVE);
                        throw moveFailure;
                    }

                    Path committedSource = source;
                    Path committedTarget = target;
                    Path committedBackup = backup;
                    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                        @Override
                        public void afterCommit() {
                            try { Files.deleteIfExists(committedBackup); }
                            catch (IOException e) { log.warn("Could not remove CBR conversion backup {}", committedBackup, e); }
                        }

                        @Override
                        public void afterCompletion(int status) {
                            if (status != STATUS_COMMITTED) {
                                try {
                                    Files.deleteIfExists(committedTarget);
                                    Files.move(committedBackup, committedSource, StandardCopyOption.ATOMIC_MOVE);
                                } catch (IOException e) {
                                    log.error("Could not restore CBR archive after database rollback: {}", committedSource, e);
                                }
                            }
                        }
                    });
                    converted++;
                    items.add(new BulkCbrConversionResponse.Item(id, originalName, "CONVERTED", null));
                } catch (Exception e) {
                    try {
                        if (backup != null && Files.exists(backup)) {
                            Files.deleteIfExists(target);
                            Files.move(backup, source, StandardCopyOption.ATOMIC_MOVE);
                        }
                        if (temp != null) Files.deleteIfExists(temp);
                    } catch (IOException restoreFailure) {
                        e.addSuppressed(restoreFailure);
                        log.error("Could not restore CBR file after conversion failure: {}", source, restoreFailure);
                    }
                    file.setFileName(originalName);
                    file.setArchiveType(originalArchiveType);
                    file.setCurrentHash(originalHash);
                    file.setFileSizeKb(originalSize);
                    log.warn("Failed to convert CBR file {} for book {}", originalName, id, e);
                    failed++;
                    items.add(new BulkCbrConversionResponse.Item(id, originalName, "FAILED", "CONVERSION_FAILED"));
                }
            }
        }
        return new BulkCbrConversionResponse(converted, skipped, failed, items);
    }
}
