package org.booklore.service.koreader;

import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.config.security.userdetails.KoreaderUserDetails;
import org.booklore.exception.ApiError;
import org.booklore.model.dto.progress.KoreaderProgress;
import org.booklore.model.entity.*;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.ReadStatus;
import org.booklore.repository.*;
import org.booklore.service.hardcover.HardcoverSyncService;
import org.booklore.util.koreader.EpubCfiService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;

@Slf4j
@AllArgsConstructor
@Service
public class KoreaderService {
    private static final String DEFAULT_DEVICE_NAME = "Grimmory";
    private static final String DEFAULT_DEVICE_ID = "Grimmory";

    private final UserBookProgressRepository progressRepository;
    private final UserBookFileProgressRepository fileProgressRepository;
    private final BookFileRepository bookFileRepository;
    private final UserRepository userRepository;
    private final KoreaderUserRepository koreaderUserRepository;
    private final HardcoverSyncService hardcoverSyncService;
    private final EpubCfiService epubCfiService;

    public ResponseEntity<Map<String, String>> authorizeUser() {
        KoreaderUserDetails authDetails = getAuthDetails();
        KoreaderUserEntity koreaderUser = findKoreaderUser(authDetails.getUsername());
        validatePassword(koreaderUser, authDetails);

        log.info("User '{}' authorized", authDetails.getUsername());
        return ResponseEntity.ok(Map.of("username", authDetails.getUsername()));
    }

    public KoreaderProgress getProgress(String bookHash) {
        KoreaderUserDetails authDetails = getAuthDetailsWithSyncCheck();

        BookFileEntity bookFile = bookFileRepository.findByCurrentHash(bookHash)
                .orElseThrow(() -> ApiError.GENERIC_NOT_FOUND.createException("Book not found for hash " + bookHash));
        BookEntity book = bookFile.getBook();
        if (book == null) {
            throw ApiError.GENERIC_NOT_FOUND.createException("Book not found for hash " + bookHash);
        }

        UserBookProgressEntity progress = findUserProgress(
                authDetails.getBookLoreUserId(),
                bookFile.getBook().getId()
        );

        log.info("getProgress: fetched progress='{}' percentage={} for userId={} bookHash={}",
                progress.getKoreaderProgress(), progress.getKoreaderProgressPercent(),
                authDetails.getBookLoreUserId(), bookHash);

        Long timestamp = progress.getKoreaderLastSyncTime() != null
                ? progress.getKoreaderLastSyncTime().getEpochSecond()
                : null;

        String device = progress.getKoreaderDevice() != null ?
                progress.getKoreaderDevice() :
                DEFAULT_DEVICE_NAME;

        String deviceId = progress.getKoreaderDeviceId() != null ?
                progress.getKoreaderDeviceId() :
                DEFAULT_DEVICE_ID;

        // The koreader sync server should always have the timestamp, percentage, progress, and
        // device fields.  We should fail if timestamp, percentage, or progress is null.
        // We can ignore the device field because `DEFAULT_DEVICE_ID` is used if it's missing.
        //
        // https://github.com/koreader/koreader-sync-server/blob/master/app/controllers/1/syncs_controller.lua#L265C1-L265C47
        if (timestamp == null || progress.getKoreaderProgress() == null || progress.getKoreaderProgressPercent() == null) {
            throw ApiError.GENERIC_NOT_FOUND.createException("No progress found for user and book");
        }

        return KoreaderProgress.builder()
                .timestamp(timestamp)
                .document(bookHash)
                .progress(progress.getKoreaderProgress())
                .percentage(progress.getKoreaderProgressPercent())
                .device(device)
                .device_id(deviceId)
                .build();
    }

    @Transactional
    public void saveProgress(String bookHash, KoreaderProgress koProgress) {
        KoreaderUserDetails authDetails = getAuthDetailsWithSyncCheck();

        BookFileEntity bookFile = bookFileRepository.findByCurrentHash(bookHash)
                .orElseThrow(() -> ApiError.GENERIC_NOT_FOUND.createException("Book not found for hash " + bookHash));

        BookLoreUserEntity user = findBookLoreUser(authDetails.getBookLoreUserId());

        UserBookProgressEntity userProgress = getOrCreateUserProgress(user, bookFile.getBook());
        Float previousProgressPercent = userProgress.getKoreaderProgressPercent();
        ReadStatus previousReadStatus = userProgress.getReadStatus();
        updateProgressData(bookFile, userProgress, koProgress);

        progressRepository.save(userProgress);

        // Also save to file-level progress table (dual-write)
        saveToFileProgress(user, bookFile, userProgress);

        log.info("saveProgress: saved progress='{}' percentage={} for userId={} bookHash={}", koProgress.getProgress(), koProgress.getPercentage(), authDetails.getBookLoreUserId(), bookHash);

        // Sync progress to Hardcover asynchronously (if enabled for this user)
        // But only if the progress percentage has changed from last time, or the read status has changed
        if (koProgress.getPercentage() != null && (!koProgress.getPercentage().equals(previousProgressPercent)
                || userProgress.getReadStatus() != previousReadStatus)) {
            Float progressPercent = normalizeProgressPercent(koProgress.getPercentage());
            hardcoverSyncService.syncProgressToHardcover(bookFile.getBook().getId(), progressPercent, authDetails.getBookLoreUserId());
        }
    }

    @Transactional
    public void syncProgressToKoreader(BookFileEntity bookFile, float percentage, long userId) {
        if (bookFile == null) {
            log.warn("KOReader sync skipped: book file was not passed");
            return;
        }

        BookEntity book = bookFile.getBook();

        try {
            koreaderUserRepository.findByBookLoreUserId(userId)
                    .filter(KoreaderUserEntity::isSyncEnabled)
                    .ifPresent(koreaderUser -> {
                        BookLoreUserEntity user = userRepository.findById(userId).orElse(null);
                        if (user == null) {
                            log.warn("KOReader sync skipped: userId={} was not found", userId);
                            return;
                        }

                        UserBookProgressEntity progress = getOrCreateUserProgress(user, book);

                        float koreaderPercent = percentage / 100.0f;
                        progress.setKoreaderProgressPercent(koreaderPercent);
                        progress.setKoreaderLastSyncTime(Instant.now());
                        progress.setKoreaderProgress(null);

                        progress.setKoreaderDevice(DEFAULT_DEVICE_NAME);
                        progress.setKoreaderDeviceId(DEFAULT_DEVICE_ID);

                        BookFileType bookType = bookFile != null ? bookFile.getBookType() : null;
                        if (bookType == BookFileType.EPUB && progress.getEpubProgress() != null) {
                            try {
                                String xpointer = epubCfiService.convertCfiToProgressXPointer(
                                        bookFile.getFullFilePath(), progress.getEpubProgress());
                                progress.setKoreaderProgress(xpointer);
                            } catch (Exception e) {
                                progress.setKoreaderProgress(null);
                                log.warn("Failed to convert CFI to XPointer for KOReader sync", e);
                            }
                        } else if (bookType == BookFileType.PDF && progress.getPdfProgress() != null) {
                            progress.setKoreaderProgress(progress.getPdfProgress().toString());
                        } else if (bookType == BookFileType.CBX && progress.getCbxProgress() != null) {
                            progress.setKoreaderProgress(progress.getCbxProgress().toString());
                        }

                        progressRepository.save(progress);
                    });
        } catch (Exception e) {
            log.warn("Failed to sync progress to KOReader for userId={} bookId={}", userId, book.getId(), e);
        }
    }

    private void saveToFileProgress(BookLoreUserEntity user, BookFileEntity bookFile, UserBookProgressEntity progress) {
        try {
            UserBookFileProgressEntity fileProgress = fileProgressRepository
                    .findByUserIdAndBookFileId(user.getId(), bookFile.getId())
                    .orElseGet(UserBookFileProgressEntity::new);

            fileProgress.setUser(user);
            fileProgress.setBookFile(bookFile);
            fileProgress.setLastReadTime(progress.getLastReadTime());

            // Map progress based on book type
            switch (bookFile.getBookType()) {
                case null -> {
                    // Null has to be first to prevent a NPE
                }
                case EPUB, FB2, MOBI, AZW3 -> {
                    fileProgress.setPositionData(progress.getEpubProgress());
                    fileProgress.setPositionHref(progress.getEpubProgressHref());
                    fileProgress.setProgressPercent(progress.getEpubProgressPercent());
                }
                case PDF -> {
                    fileProgress.setPositionData(progress.getPdfProgress() != null ?
                            String.valueOf(progress.getPdfProgress()) : null);
                    fileProgress.setProgressPercent(progress.getPdfProgressPercent());
                }
                case CBX -> {
                    fileProgress.setPositionData(progress.getCbxProgress() != null ?
                            String.valueOf(progress.getCbxProgress()) : null);
                    fileProgress.setProgressPercent(progress.getCbxProgressPercent());
                }
                default -> {
                    // Do nothing.
                }
            }

            fileProgressRepository.save(fileProgress);
        } catch (Exception e) {
            log.warn("Failed to save file-level progress for book file {}: {}", bookFile.getId(), e.getMessage());
        }
    }

    private String parseXpointer(String progress, Path path) {
        try {
            return epubCfiService.convertXPointerToCfi(path, progress);
        } catch (Exception e) {
            log.warn("Failed to convert xpointer to CFI: {}", e.getMessage());
        }

        return null;
    }

    private Integer parsePage(String progress) {
        try {
            int page = Integer.parseInt(progress);

            if (page > 0) {
                return page;
            }
        } catch (NumberFormatException e) {
            log.warn("Failed to convert koreader progress to page: {}", e.getMessage());
        }

        return null;
    }

    private void updateProgressData(BookFileEntity bookFile, UserBookProgressEntity userProgress, KoreaderProgress koProgress) {
        userProgress.setKoreaderProgress(koProgress.getProgress());
        userProgress.setKoreaderProgressPercent(koProgress.getPercentage());
        userProgress.setKoreaderDevice(koProgress.getDevice());
        userProgress.setKoreaderDeviceId(koProgress.getDevice_id());
        userProgress.setKoreaderLastSyncTime(Instant.now());
        userProgress.setLastReadTime(Instant.now());

        String progress = koProgress.getProgress() == null ? null : koProgress.getProgress().trim();
        Float percent = koProgress.getPercentage() == null ? null : BigDecimal
                .valueOf(koProgress.getPercentage() * 100f)
                .setScale(1, RoundingMode.HALF_UP)
                .floatValue();;

        switch (bookFile.getBookType()) {
            case null -> {
                // Null has to be first to prevent a NPE
            }
            case EPUB -> {
                userProgress.setEpubProgress(parseXpointer(progress, bookFile.getFullFilePath()));
                userProgress.setEpubProgressHref(null);
                userProgress.setEpubProgressPercent(percent);
            }
            case FB2, MOBI, AZW3 -> {
                userProgress.setEpubProgress(null);
                userProgress.setEpubProgressHref(null);
                userProgress.setEpubProgressPercent(percent);
            }
            case PDF -> {
                userProgress.setPdfProgress(parsePage(progress));
                userProgress.setPdfProgressPercent(percent);
            }
            case CBX -> {
                userProgress.setCbxProgress(parsePage(progress));
                userProgress.setCbxProgressPercent(percent);
            }
            default -> {
                // Do nothing
            }
        }

        updateReadStatus(userProgress, koProgress.getPercentage());
    }

    private void updateReadStatus(UserBookProgressEntity userProgress, Float progressFraction) {
        if (progressFraction == null) {
            return;
        }
        double progressPercent = progressFraction * 100.0;
        if (progressPercent >= 99.5) {
            userProgress.setReadStatus(ReadStatus.READ);
            userProgress.setDateFinished(Instant.now());
        } else if (progressPercent >= 0.25) {
            userProgress.setReadStatus(ReadStatus.READING);
        } else {
            userProgress.setReadStatus(ReadStatus.UNREAD);
        }
    }

    private Float normalizeProgressPercent(Float progress) {
        if (progress == null) {
            return null;
        }
        if (progress <= 1.0f) {
            return progress * 100.0f;
        }
        return progress;
    }

    private KoreaderUserDetails getAuthDetails() {
        Object principal = SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        if (!(principal instanceof KoreaderUserDetails details)) {
            log.warn("Authentication failed: invalid principal type");
            throw ApiError.GENERIC_UNAUTHORIZED.createException("User not authenticated");
        }
        return details;
    }

    private KoreaderUserDetails getAuthDetailsWithSyncCheck() {
        KoreaderUserDetails authDetails = getAuthDetails();
        ensureSyncEnabled(authDetails);
        return authDetails;
    }

    private KoreaderUserEntity findKoreaderUser(String username) {
        return koreaderUserRepository.findByUsername(username)
                .orElseThrow(() -> {
                    log.warn("KOReader user '{}' not found", username);
                    return ApiError.GENERIC_NOT_FOUND.createException("KOReader user not found");
                });
    }

    private void validatePassword(KoreaderUserEntity koreaderUser, KoreaderUserDetails authDetails) {
        if (koreaderUser.getPasswordMD5() == null ||
                !koreaderUser.getPasswordMD5().equalsIgnoreCase(authDetails.getPassword())) {
            log.warn("Password mismatch for user '{}'", authDetails.getUsername());
            throw ApiError.GENERIC_UNAUTHORIZED.createException("Invalid credentials");
        }
    }

    private BookLoreUserEntity findBookLoreUser(long userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> ApiError.GENERIC_NOT_FOUND.createException("User not found with id " + userId));
    }

    private UserBookProgressEntity findUserProgress(long userId, Long bookId) {
        return progressRepository.findByUserIdAndBookId(userId, bookId)
                .orElseThrow(() -> ApiError.GENERIC_NOT_FOUND.createException("No progress found for user and book"));
    }

    private UserBookProgressEntity getOrCreateUserProgress(BookLoreUserEntity user, BookEntity book) {
        return progressRepository.findByUserIdAndBookId(user.getId(), book.getId())
                .orElseGet(() -> {
                    UserBookProgressEntity newProgress = new UserBookProgressEntity();
                    newProgress.setUser(user);
                    newProgress.setBook(book);
                    return newProgress;
                });
    }

    private void ensureSyncEnabled(KoreaderUserDetails details) {
        if (!details.isSyncEnabled()) {
            log.warn("Sync is disabled for user '{}'", details.getUsername());
            throw ApiError.GENERIC_UNAUTHORIZED.createException("Sync is disabled for this user");
        }
    }
}
