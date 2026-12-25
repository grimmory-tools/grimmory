package org.booklore.service.book;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.ApiError;
import org.booklore.mapper.BookMapper;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.response.AttachBookFileResponse;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.entity.UserBookFileProgressEntity;
import org.booklore.model.entity.UserBookProgressEntity;
import org.booklore.repository.BookFileRepository;
import org.booklore.repository.BookRepository;
import org.booklore.repository.UserBookProgressRepository;
import org.booklore.service.file.FileMoveHelper;
import org.booklore.service.monitoring.MonitoringRegistrationService;
import org.booklore.service.progress.ReadingProgressService;
import org.booklore.util.FileUtils;
import org.booklore.util.PathPatternResolver;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@RequiredArgsConstructor
@Service
public class BookFileAttachmentService {

    private final BookRepository bookRepository;
    private final BookFileRepository bookFileRepository;
    private final UserBookProgressRepository userBookProgressRepository;
    private final AuthenticationService authenticationService;
    private final ReadingProgressService readingProgressService;
    private final MonitoringRegistrationService monitoringRegistrationService;
    private final FileMoveHelper fileMoveHelper;
    private final BookMapper bookMapper;
    private final BookService bookService;
    private final EntityManager entityManager;

    @Transactional
    public AttachBookFileResponse attachBookFiles(Long targetBookId, List<Long> sourceBookIds, boolean moveFiles) {
        BookEntity targetBook = bookRepository.findByIdWithBookFiles(targetBookId)
                .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(targetBookId));

        Set<Long> uniqueSourceBookIds = new LinkedHashSet<>(sourceBookIds);
        if (uniqueSourceBookIds.contains(targetBookId)) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("Cannot attach a book to itself");
        }

        List<BookEntity> sourceBooks = new ArrayList<>();
        for (Long sourceBookId : uniqueSourceBookIds) {
            BookEntity sourceBook = bookRepository.findByIdWithBookFiles(sourceBookId)
                    .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(sourceBookId));
            sourceBooks.add(sourceBook);
        }

        BookFileEntity targetPrimaryFile = targetBook.getPrimaryBookFile();
        if (targetPrimaryFile == null || !targetPrimaryFile.isBook()) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("Target book has no primary book file");
        }

        for (BookEntity sourceBook : sourceBooks) {
            if (!targetBook.getLibrary().getId().equals(sourceBook.getLibrary().getId())) {
                throw ApiError.GENERIC_BAD_REQUEST.createException("Source book " + sourceBook.getId() + " must be in the same library as target");
            }

            List<BookFileEntity> sourceBookFiles = sourceBook.getBookFiles().stream()
                    .filter(BookFileEntity::isBookFormat)
                    .toList();

            if (sourceBookFiles.isEmpty()) {
                throw ApiError.GENERIC_BAD_REQUEST.createException("Source book " + sourceBook.getId() + " has no book format files to attach");
            }
            if (!moveFiles && !Objects.equals(targetBook.getLibraryPath().getId(), sourceBook.getLibraryPath().getId())) {
                throw ApiError.CONFLICT.createException(
                        "These books are in different library folders. Tick \"Move all files to match your file naming pattern\" to combine them.");
            }

            for (BookFileEntity fileToMove : sourceBookFiles) {
                if (fileToMove.isFolderBased()) {
                    throw ApiError.GENERIC_BAD_REQUEST.createException("Source book " + sourceBook.getId() + " contains a folder-based audiobook. Folder-based books cannot be attached.");
                }

                Path sourceFilePath = fileToMove.getFullFilePath();
                if (!Files.exists(sourceFilePath)) {
                    throw ApiError.GENERIC_BAD_REQUEST.createException(
                            "Source file not found at expected location: " + sourceFilePath +
                            ". The file may have been moved, deleted, or the database record is out of sync.");
                }
            }
        }

        List<Long> deletedSourceBookIds;
        if (moveFiles) {
            deletedSourceBookIds = attachWithFileMove(targetBook, sourceBooks, targetPrimaryFile);
        } else {
            deletedSourceBookIds = attachWithoutFileMove(targetBook, sourceBooks);
        }

        return new AttachBookFileResponse(getUpdatedBook(targetBookId), deletedSourceBookIds);
    }

    private List<Long> attachWithoutFileMove(BookEntity targetBook, List<BookEntity> sourceBooks) {
        List<Long> sourceBooksToDeleteIds = new ArrayList<>();

        for (BookEntity sourceBook : sourceBooks) {
            List<BookFileEntity> bookFormatFiles = sourceBook.getBookFiles().stream()
                    .filter(BookFileEntity::isBookFormat)
                    .toList();

            if (!bookFormatFiles.isEmpty()) {
                List<Long> bookFileIds = bookFormatFiles.stream()
                        .map(BookFileEntity::getId)
                        .toList();
                bookFileRepository.reassignFilesToBook(targetBook.getId(), bookFileIds);
            }

            long remainingBookFiles = sourceBook.getBookFiles().size() - bookFormatFiles.size();
            if (remainingBookFiles == 0) {
                sourceBooksToDeleteIds.add(sourceBook.getId());
            }
        }

        entityManager.flush();
        entityManager.clear();

        if (!sourceBooksToDeleteIds.isEmpty()) {
            List<BookEntity> booksToDelete = bookRepository.findAllById(sourceBooksToDeleteIds);
            bookRepository.deleteAll(booksToDelete);
        }

        return sourceBooksToDeleteIds;
    }

    private boolean isSameFile(Path a, Path b) {
        try {
            return Files.isSameFile(a, b);
        } catch (NoSuchFileException e) {
            return false;
        } catch (IOException e) {
            log.error("Unable to check if same file", e);
            return false;
        }
    }

    private List<Long> attachWithFileMove(BookEntity targetBook, List<BookEntity> sourceBooks,
                                          BookFileEntity targetPrimaryFile) {
        String fileNamingPattern = fileMoveHelper.getFileNamingPattern(targetBook.getLibrary());
        String patternResolvedPath = PathPatternResolver.resolvePattern(targetBook, targetPrimaryFile, fileNamingPattern);
        Path libraryRootPath = Paths.get(targetBook.getLibraryPath().getPath()).toAbsolutePath();
        Path patternFullPath = FileUtils.resolvePathWithinBase(
                libraryRootPath,
                patternResolvedPath
        );

        Path actualPrimaryFilePath = targetPrimaryFile.getFullFilePath().toAbsolutePath();
        boolean primaryFileAtPatternLocation = Files.exists(patternFullPath) &&
                patternFullPath.normalize().equals(actualPrimaryFilePath.normalize());

        Path targetDirectory = patternFullPath.getParent();
        if (targetDirectory == null) {
            targetDirectory = libraryRootPath;
        }
        String targetFileSubPath = libraryRootPath.equals(targetDirectory)
                ? ""
                : libraryRootPath.relativize(targetDirectory).toString();

        String patternFileName = Paths.get(patternResolvedPath).getFileName().toString();
        int lastDot = patternFileName.lastIndexOf('.');
        String baseFileName = lastDot > 0 ? patternFileName.substring(0, lastDot) : patternFileName;

        if (!primaryFileAtPatternLocation && !Files.exists(actualPrimaryFilePath)) {
            throw ApiError.GENERIC_BAD_REQUEST.createException(
                    "Target book's primary file not found at expected location: " + actualPrimaryFilePath +
                    ". Please ensure the target book's files exist before attaching files.");
        }

        Long libraryId = targetBook.getLibrary().getId();
        List<BookEntity> sourceBooksToDelete = new ArrayList<>();
        List<Path> sourceDirectoriesToCleanup = new ArrayList<>();
        Set<Path> pathsToReregister = new HashSet<>();
        List<CompletedMove> completedMoves = new ArrayList<>();
        boolean syncActive = TransactionSynchronizationManager.isSynchronizationActive();
        if (syncActive) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status == STATUS_ROLLED_BACK) {
                        rollbackCompletedMoves(completedMoves);
                    }
                }
            });
        }

        try {
            try {
                monitoringRegistrationService.unregisterSpecificPath(targetDirectory);
            } catch (Exception ex) {
                log.warn("Failed to unregister target directory from monitoring: {}", targetDirectory, ex);
            }
            pathsToReregister.add(targetDirectory);

            if (!primaryFileAtPatternLocation) {
                log.info("Primary file not at pattern location, organizing target book files first");

                for (BookFileEntity existingFile : targetBook.getBookFiles()) {
                    Path currentPath = existingFile.getFullFilePath();
                    if (Files.exists(currentPath)) {
                        Path sourceDir = currentPath.getParent();
                        if (sourceDir != null) {
                            try {
                                monitoringRegistrationService.unregisterSpecificPath(sourceDir);
                            } catch (Exception ex) {
                                log.warn("Failed to unregister source directory from monitoring: {}", sourceDir, ex);
                            }
                            pathsToReregister.add(sourceDir);
                            sourceDirectoriesToCleanup.add(sourceDir);
                        }
                    }
                }

                try {
                    Files.createDirectories(targetDirectory);
                } catch (IOException e) {
                    throw ApiError.INTERNAL_SERVER_ERROR.createException("Failed to create target directory: " + e.getMessage());
                }

                for (BookFileEntity existingFile : targetBook.getBookFiles()) {
                    Path currentPath = existingFile.getFullFilePath();
                    if (!Files.exists(currentPath)) {
                        log.warn("Skipping missing file during organization: {}", currentPath);
                        continue;
                    }

                    String resolvedPath = PathPatternResolver.resolvePattern(targetBook, existingFile, fileNamingPattern);
                    String newFileName = Paths.get(resolvedPath).getFileName().toString();
                    newFileName = resolveFilenameConflict(targetDirectory, newFileName);

                    Path destinationPath = FileUtils.requirePathWithinBase(
                            targetDirectory.resolve(newFileName),
                            libraryRootPath
                    );


                    if (!isSameFile(currentPath, destinationPath.normalize())) {
                        try {
                            Files.move(currentPath, destinationPath);
                            completedMoves.add(new CompletedMove(currentPath, destinationPath));
                            log.info("Organized file from {} to {}", currentPath, destinationPath);
                            existingFile.setFileSubPath(targetFileSubPath);
                            existingFile.setFileName(newFileName);
                        } catch (IOException e) {
                            throw ApiError.INTERNAL_SERVER_ERROR.createException(
                                    "Failed to organize file " + currentPath + ": " + e.getMessage());
                        }
                    }
                }
            }

            Map<String, Integer> extensionCounts = new HashMap<>();
            for (BookFileEntity existingFile : targetBook.getBookFiles()) {
                if (existingFile.isBookFormat()) {
                    String ext = getFileExtension(existingFile.getFileName()).toLowerCase();
                    extensionCounts.merge(ext, 1, Integer::sum);
                }
            }

            for (BookEntity sourceBook : sourceBooks) {
                List<BookFileEntity> filesToMove = sourceBook.getBookFiles().stream()
                        .filter(BookFileEntity::isBookFormat)
                        .toList();

                Set<Path> sourceDirectories = new HashSet<>();

                for (BookFileEntity fileToMove : filesToMove) {
                    Path sourceFilePath = fileToMove.getFullFilePath();
                    Path sourceDirectory = sourceFilePath.getParent();

                    if (sourceDirectory != null && sourceDirectories.add(sourceDirectory)) {
                        try {
                            monitoringRegistrationService.unregisterSpecificPath(sourceDirectory);
                        } catch (Exception ex) {
                            log.warn("Failed to unregister source directory from monitoring: {}", sourceDirectory, ex);
                        }
                        pathsToReregister.add(sourceDirectory);
                    }

                    String extension = getFileExtension(fileToMove.getFileName()).toLowerCase();
                    int existingCount = extensionCounts.getOrDefault(extension, 0);
                    String targetFileName;
                    if (extension.isEmpty()) {
                        targetFileName = existingCount > 0
                                ? baseFileName + "_" + existingCount
                                : baseFileName;
                    } else {
                        targetFileName = existingCount > 0
                                ? baseFileName + "_" + existingCount + "." + extension
                                : baseFileName + "." + extension;
                    }
                    extensionCounts.merge(extension, 1, Integer::sum);

                    Path targetFilePath = FileUtils.requirePathWithinBase(
                            targetDirectory.resolve(targetFileName),
                            libraryRootPath
                    );

                    if (!isSameFile(sourceFilePath, targetFilePath)) {
                        targetFileName = resolveFilenameConflict(targetDirectory, targetFileName);

                        targetFilePath = FileUtils.requirePathWithinBase(
                                targetDirectory.resolve(targetFileName),
                                libraryRootPath
                        );

                        try {
                            Files.move(sourceFilePath, targetFilePath);
                            log.info("Moved file from {} to {}", sourceFilePath, targetFilePath);
                        } catch (IOException e) {
                            log.error("Failed to move file from {} to {}", sourceFilePath, targetFilePath, e);
                            throw ApiError.INTERNAL_SERVER_ERROR.createException("Failed to move file: " + e.getMessage());
                        }
                    }

                    completedMoves.add(new CompletedMove(sourceFilePath, targetFilePath));

                    fileToMove.setFileSubPath(targetFileSubPath);
                    fileToMove.setFileName(targetFileName);

                    sourceBook.getBookFiles().remove(fileToMove);
                    fileToMove.setBook(targetBook);
                    targetBook.getBookFiles().add(fileToMove);
                }

                sourceDirectoriesToCleanup.addAll(sourceDirectories);

                if (sourceBook.getBookFiles().isEmpty()) {
                    sourceBooksToDelete.add(sourceBook);
                }
            }

            List<Long> deletedSourceBookIds = sourceBooksToDelete.stream()
                    .map(BookEntity::getId)
                    .toList();

            if (!sourceBooksToDelete.isEmpty()) {
                bookRepository.deleteAll(sourceBooksToDelete);
            }

            Set<Path> libraryRoots = targetBook.getLibrary().getLibraryPaths().stream()
                    .map(LibraryPathEntity::getPath)
                    .map(Paths::get)
                    .map(Path::normalize)
                    .collect(Collectors.toSet());

            for (Path sourceDir : sourceDirectoriesToCleanup) {
                bookService.deleteEmptyParentDirsUpToLibraryFolders(sourceDir, libraryRoots);
            }

            return deletedSourceBookIds;
        } catch (RuntimeException e) {
            if (!syncActive) {
                rollbackCompletedMoves(completedMoves);
            }
            throw e;
        } finally {
            for (Path path : pathsToReregister) {
                if (Files.exists(path) && Files.isDirectory(path)) {
                    try {
                        monitoringRegistrationService.registerSpecificPath(path, libraryId);
                    } catch (Exception ex) {
                        log.warn("Failed to re-register path for monitoring: {}", path, ex);
                    }
                }
            }
        }
    }

    private record CompletedMove(Path from, Path to) {
    }

    private void rollbackCompletedMoves(List<CompletedMove> completedMoves) {
        for (int i = completedMoves.size() - 1; i >= 0; i--) {
            CompletedMove move = completedMoves.get(i);
            try {
                if (Files.exists(move.to())) {
                    if (move.from().getParent() != null) {
                        Files.createDirectories(move.from().getParent());
                    }
                    Files.move(move.to(), move.from());
                }
            } catch (IOException ex) {
                log.error("Failed to restore moved file from {} back to {}", move.to(), move.from(), ex);
            }
        }
    }

    private Book getUpdatedBook(Long bookId) {
        BookLoreUser user = authenticationService.getAuthenticatedUser();
        BookEntity refreshedTarget = bookRepository.findByIdWithBookFiles(bookId)
                .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(bookId));

        UserBookProgressEntity userProgress = userBookProgressRepository.findByUserIdAndBookId(user.getId(), bookId)
                .orElse(new UserBookProgressEntity());
        UserBookFileProgressEntity fileProgress = readingProgressService
                .fetchUserFileProgress(user.getId(), Set.of(bookId))
                .get(bookId);

        Book book = bookMapper.toBook(refreshedTarget);
        book.setShelves(bookService.filterShelvesByUserId(book.getShelves(), user.getId()));
        readingProgressService.enrichBookWithProgress(book, userProgress, fileProgress);

        return book;
    }

    private String resolveFilenameConflict(Path targetDirectory, String originalFileName) {
        Path targetPath = targetDirectory.resolve(originalFileName);
        if (!Files.exists(targetPath)) {
            return originalFileName;
        }

        String baseName;
        String extension;
        int lastDotIndex = originalFileName.lastIndexOf('.');
        if (lastDotIndex > 0) {
            baseName = originalFileName.substring(0, lastDotIndex);
            extension = originalFileName.substring(lastDotIndex);
        } else {
            baseName = originalFileName;
            extension = "";
        }

        int counter = 1;
        String newFileName;
        do {
            newFileName = baseName + "_" + counter + extension;
            targetPath = targetDirectory.resolve(newFileName);
            counter++;
        } while (Files.exists(targetPath) && counter < 1000);

        if (counter >= 1000) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("Could not resolve filename conflict for: " + originalFileName);
        }

        return newFileName;
    }

    private String getFileExtension(String fileName) {
        if (fileName == null || fileName.isEmpty()) {
            return "";
        }
        int lastDotIndex = fileName.lastIndexOf('.');
        if (lastDotIndex > 0 && lastDotIndex < fileName.length() - 1) {
            return fileName.substring(lastDotIndex + 1);
        }
        return "";
    }
}
