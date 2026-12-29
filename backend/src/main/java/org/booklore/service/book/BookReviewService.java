package org.booklore.service.book;

import lombok.AllArgsConstructor;
import org.booklore.exception.ApiError;
import org.booklore.mapper.BookReviewMapper;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.BookReview;
import org.booklore.model.dto.settings.MetadataPublicReviewsSettings;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.repository.BookRepository;
import org.booklore.repository.BookReviewRepository;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.metadata.BookReviewUpdateService;
import org.booklore.service.metadata.MetadataRefreshService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collections;
import java.util.List;
import java.util.Map;

@Service
@AllArgsConstructor
public class BookReviewService {
    private final BookAccessService bookAccessService;
    private final BookReviewRepository bookReviewRepository;
    private final BookReviewMapper mapper;
    private final BookReviewUpdateService bookReviewUpdateService;
    private final BookRepository bookRepository;
    private final AppSettingService appSettingService;
    private final MetadataRefreshService metadataRefreshService;

    public List<BookReview> getByBookId(Long bookId) {
        if (bookRepository.findByIdWithMetadata(bookId).isEmpty()) {
            throw ApiError.BOOK_NOT_FOUND.createException(bookId);
        }

        return bookReviewRepository.findByBookMetadataBookId(bookId).stream()
                .map(mapper::toDto)
                .toList();
    }

    public List<BookReview> fetchBookReviews(BookEntity bookEntity) {

        MetadataPublicReviewsSettings settings = appSettingService.getAppSettings().getMetadataPublicReviewsSettings();
        if (!settings.isDownloadEnabled()) {
            return Collections.emptyList();
        }

        List<MetadataProvider> providers = settings.getProviders().stream()
                .filter(MetadataPublicReviewsSettings.ReviewProviderConfig::isEnabled)
                .map(MetadataPublicReviewsSettings.ReviewProviderConfig::getProvider)
                .toList();

        Map<MetadataProvider, BookMetadata> metadataMap = metadataRefreshService.fetchMetadataForBook(providers, bookEntity);

        return metadataMap.values().stream()
                .filter(meta -> meta.getBookReviews() != null)
                .flatMap(meta -> meta.getBookReviews().stream())
                .toList();
    }

    @Transactional
    public void delete(BookLoreUser user, Long id) {
        var bookReview = bookReviewRepository.findById(id);

        if (bookReview.isEmpty()) {
            throw ApiError.RESOURCE_NOT_FOUND.createException("Review", id);
        }

        long bookId = bookReview.map(r -> r.getBookMetadata().getBookId())
                .orElseThrow(() -> ApiError.RESOURCE_NOT_FOUND.createException("Review", id));

        if (!bookAccessService.isAccessible(user, bookId)) {
            throw ApiError.RESOURCE_NOT_FOUND.createException("Review", id);
        }

        bookReviewRepository.deleteById(id);
    }

    @Transactional
    public List<BookReview> refreshReviews(Long bookId) {
        BookEntity bookEntity = bookRepository.findByIdWithMetadata(bookId)
                .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(bookId));

        if (!Boolean.TRUE.equals(bookEntity.getMetadata().getReviewsLocked())) {
            List<BookReview> freshReviews = fetchBookReviews(bookEntity);
            if (!freshReviews.isEmpty()) {
                bookEntity.getMetadata().getReviews().clear();
                bookRepository.save(bookEntity);

                bookReviewRepository.deleteByBookMetadataBookId(bookId);

                bookReviewUpdateService.addReviewsToBook(freshReviews, bookEntity.getMetadata());
                bookRepository.save(bookEntity);
            }
        }

        return bookReviewRepository.findByBookMetadataBookId(bookId).stream()
                .map(mapper::toDto)
                .toList();
    }

    @Transactional
    public void deleteAllByBookId(Long bookId) {
        if (!bookRepository.existsById(bookId)) {
            throw ApiError.BOOK_NOT_FOUND.createException(bookId);
        }
        bookReviewRepository.deleteByBookMetadataBookId(bookId);
    }
}