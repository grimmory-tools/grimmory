package org.booklore.mapper.komga;

import org.booklore.context.KomgaCleanContext;
import org.booklore.model.dto.MagicShelf;
import org.booklore.model.dto.Shelf;
import org.booklore.model.dto.komga.*;
import org.booklore.model.entity.*;
import org.booklore.model.enums.BookFileType;
import org.booklore.service.appsettings.AppSettingService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

@Component
@RequiredArgsConstructor
public class KomgaMapper {

    private static final Pattern NON_ALPHANUMERIC_PATTERN = Pattern.compile("[^a-z0-9]+");
    private final AppSettingService appSettingService;
    private static final DateTimeFormatter DATE_FORMATTER = DateTimeFormatter.ISO_LOCAL_DATE;
    private static final String UNKNOWN_SERIES = "Unknown Series";
    public static final String SHELF_COLLECTION_PREFIX = "shelf-";

    public KomgaLibraryDto toKomgaLibraryDto(LibraryEntity library) {
        return KomgaLibraryDto.builder()
                .id(library.getId().toString())
                .name(library.getName())
                .root(library.getLibraryPaths() != null && !library.getLibraryPaths().isEmpty() 
                      ? library.getLibraryPaths().getFirst().getPath()
                      : "")
                .unavailable(false)
                .build();
    }

    public KomgaBookDto toKomgaBookDto(BookEntity book) {
        BookMetadataEntity metadata = book.getMetadata();
        BookFileEntity bookFile = book.getPrimaryBookFile();
        String seriesId = generateSeriesId(book);
        
        return KomgaBookDto.builder()
                .id(book.getId().toString())
                .seriesId(seriesId)
                .seriesTitle(getBookSeriesName(book))
                .libraryId(book.getLibrary().getId().toString())
                .name(metadata != null ? metadata.getTitle() : bookFile.getFileName())
                .url("/komga/api/v1/books/" + book.getId())
                .number(metadata != null && metadata.getSeriesNumber() != null 
                       ? metadata.getSeriesNumber().intValue() 
                       : 1)
                .created(book.getAddedOn())
                .lastModified(book.getAddedOn())
                .fileLastModified(book.getAddedOn())
                .sizeBytes(bookFile.getFileSizeKb() != null ? bookFile.getFileSizeKb() * 1024 : 0L)
                .size(formatFileSize(bookFile.getFileSizeKb()))
                .media(toKomgaMediaDto(book, metadata))
                .metadata(toKomgaBookMetadataDto(book, metadata))
                .deleted(book.getDeleted())
                .fileHash(bookFile.getCurrentHash())
                .oneshot(false)
                .build();
    }

    public KomgaSeriesDto toKomgaSeriesDto(String seriesName, Long libraryId, List<BookEntity> books) {
        if (books == null || books.isEmpty()) {
            return null;
        }
        
        BookEntity firstBook = books.getFirst();
        String seriesId = generateSeriesId(firstBook);
        
        // Aggregate metadata from all books
        KomgaSeriesMetadataDto metadata = aggregateSeriesMetadata(seriesName, books);
        KomgaBookMetadataAggregationDto booksMetadata = aggregateBooksMetadata(books);
        
        return KomgaSeriesDto.builder()
                .id(seriesId)
                .libraryId(libraryId.toString())
                .name(seriesName)
                .url("/komga/api/v1/series/" + seriesId)
                .created(firstBook.getAddedOn())
                .lastModified(firstBook.getAddedOn())
                .fileLastModified(firstBook.getAddedOn())
                .booksCount(books.size())
                .booksReadCount(0)
                .booksUnreadCount(books.size())
                .booksInProgressCount(0)
                .metadata(metadata)
                .booksMetadata(booksMetadata)
                .deleted(false)
                .oneshot(books.size() == 1)
                .build();
    }

    private KomgaMediaDto toKomgaMediaDto(BookEntity book, BookMetadataEntity metadata) {
        BookFileEntity bookFile = book.getPrimaryBookFile();
        String mediaType = getMediaType(bookFile.getBookType());
        Integer pageCount = metadata != null && metadata.getPageCount() != null ? metadata.getPageCount() : 0;
        return KomgaMediaDto.builder()
                .status("READY")
                .mediaType(mediaType)
                .mediaProfile(getMediaProfile(bookFile.getBookType()))
                .pagesCount(pageCount)
                .build();
    }

    private KomgaBookMetadataDto toKomgaBookMetadataDto(BookEntity book, BookMetadataEntity metadata) {
        if (metadata == null) {
            return KomgaBookMetadataDto.builder()
                    .title(nullIfEmptyInCleanMode(null, ""))
                    .summary(nullIfEmptyInCleanMode(null, ""))
                    .number(nullIfEmptyInCleanModeToString(null, 1.0F))
                    .numberSort(nullIfEmptyInCleanMode(null, 1.0F))
                    .isbn(nullIfEmptyInCleanMode(null, ""))
                    .created(book.getAddedOn())
                    .lastModified(book.getAddedOn())
                    .build();
        }
        
        List<KomgaAuthorDto> authors = new ArrayList<>();
        if (metadata.getAuthors() != null) {
            authors = metadata.getAuthors().stream()
                    .map(author -> KomgaAuthorDto.builder()
                            .name(author.getName())
                            .role("writer")
                            .build())
                    .toList();
        }
        
        List<String> tags = new ArrayList<>();
        if (metadata.getTags() != null) {
            tags = metadata.getTags().stream()
                    .map(TagEntity::getName)
                    .toList();
        }
        
        return KomgaBookMetadataDto.builder()
                .title(nullIfEmptyInCleanMode(metadata.getTitle(), ""))
                .titleLock(metadata.getTitleLocked())
                .summary(nullIfEmptyInCleanMode(metadata.getDescription(), ""))
                .summaryLock(metadata.getDescriptionLocked())
                .number(nullIfEmptyInCleanModeToString(metadata.getSeriesNumber(), 1.0F))
                .numberLock(metadata.getSeriesNumberLocked())
                .numberSort(nullIfEmptyInCleanMode(metadata.getSeriesNumber(), 1.0F))
                .numberSortLock(metadata.getSeriesNumberLocked())
                .releaseDate(metadata.getPublishedDate() != null 
                           ? metadata.getPublishedDate().format(DATE_FORMATTER) 
                           : null)
                .releaseDateLock(metadata.getPublishedDateLocked())
                .authors(authors)
                .authorsLock(metadata.getAuthorsLocked())
                .tags(tags)
                .tagsLock(metadata.getTagsLocked())
                .isbn(nullIfEmptyInCleanMode(metadata.getIsbn13() != null ? metadata.getIsbn13() : metadata.getIsbn10(), ""))
                .isbnLock(metadata.getIsbn13Locked())
                .build();
    }

    private KomgaSeriesMetadataDto aggregateSeriesMetadata(String seriesName, List<BookEntity> books) {
        BookEntity firstBook = books.getFirst();
        BookMetadataEntity firstMetadata = firstBook.getMetadata();
        
        List<String> genres = new ArrayList<>();
        List<String> tags = new ArrayList<>();
        
        if (firstMetadata != null) {
            if (firstMetadata.getCategories() != null) {
                genres = firstMetadata.getCategories().stream()
                        .map(CategoryEntity::getName)
                        .toList();
            }
            if (firstMetadata.getTags() != null) {
                tags = firstMetadata.getTags().stream()
                        .map(TagEntity::getName)
                        .toList();
            }
        }
        String language = firstMetadata != null ? firstMetadata.getLanguage() : null;
        String description = firstMetadata != null ? firstMetadata.getDescription() : null;
        String publisher = firstMetadata != null ? firstMetadata.getPublisher() : null;
        
        return KomgaSeriesMetadataDto.builder()
                .status("ONGOING")
                .statusLock(false)
                .title(seriesName)
                .titleLock(false)
                .titleSort(seriesName)
                .titleSortLock(false)
                .summary(nullIfEmptyInCleanMode(description, ""))
                .summaryLock(false)
                .publisher(nullIfEmptyInCleanMode(publisher, ""))
                .publisherLock(false)
                .language(nullIfEmptyInCleanMode(language, "en"))
                .languageLock(false)
                .genres(genres)
                .genresLock(false)
                .tags(tags)
                .tagsLock(false)
                .totalBookCount(books.size())
                .totalBookCountLock(false)
                // not used but required right now by Mihon/komga apps
                .ageRatingLock(false)
                .readingDirection("LEFT_TO_RIGHT")
                .readingDirectionLock(false)
                .build();
    }

    private KomgaBookMetadataAggregationDto aggregateBooksMetadata(List<BookEntity> books) {
        Set<String> authorNames = new HashSet<>();
        Set<String> allTags = new HashSet<>();
        String releaseDate = null;
        String summary = null;
        
        BookEntity firstBook = books.getFirst();
            for (BookEntity book : books) {
            BookMetadataEntity metadata = book.getMetadata();
            if (metadata != null) {
                if (metadata.getAuthors() != null) {
                    metadata.getAuthors().forEach(author -> authorNames.add(author.getName()));
                }
                
                if (metadata.getTags() != null) {
                    metadata.getTags().forEach(tag -> allTags.add(tag.getName()));
                }
                
                if (releaseDate == null && metadata.getPublishedDate() != null) {
                    releaseDate = metadata.getPublishedDate().format(DATE_FORMATTER);
                }
                
                if (summary == null && metadata.getDescription() != null) {
                    summary = metadata.getDescription();
                }
            }
        }
        
        List<KomgaAuthorDto> authors = authorNames.stream()
                .map(name -> KomgaAuthorDto.builder().name(name).role("writer").build())
                .toList();
        
        return KomgaBookMetadataAggregationDto.builder()
                .authors(authors)
                .tags(new ArrayList<>(allTags))
                .created(firstBook.getAddedOn())
                .lastModified(firstBook.getAddedOn())
                .releaseDate(releaseDate)
                .summary(nullIfEmptyInCleanMode(summary, ""))
                // summaryNumber is typically empty, but in clean mode should be null to be filtered
                .summaryNumber(nullIfEmptyInCleanMode(null, ""))
                .summaryLock(false)
                .build();
    }

    public String getBookSeriesName(BookEntity book) {
        return getBookSeriesName(book, appSettingService.getAppSettings().isKomgaGroupUnknown());
    }

    public String getBookSeriesName(BookEntity book, boolean groupUnknown) {
        BookMetadataEntity metadata = book.getMetadata();
        if (metadata != null && metadata.getSeriesName() != null) {
            return metadata.getSeriesName();
        }
        if (groupUnknown) {
            return UNKNOWN_SERIES;
        }
        return metadata != null && metadata.getTitle() != null
                ? metadata.getTitle()
                : seriesFileName(book);
    }

    /**
     * The file name that stands for a book without series and title. It is the file the repository lookup of
     * a series by name matches (the book-format file with the lowest id), not the one preferred by the library.
     */
    private String seriesFileName(BookEntity book) {
        return book.getBookFiles().stream()
                .filter(BookFileEntity::isBookFormat)
                .min(Comparator.comparingLong(BookFileEntity::getId))
                .orElseGet(book::getPrimaryBookFile)
                .getFileName();
    }

    /**
     * Slug used in the virtual series id ({@code <libraryId>-<slug>}).
     */
    public String toSeriesSlug(String seriesName) {
        return NON_ALPHANUMERIC_PATTERN.matcher(seriesName.toLowerCase()).replaceAll("-");
    }

    public String getUnknownSeriesName() {
        return UNKNOWN_SERIES;
    }

    private String generateSeriesId(BookEntity book) {
        String seriesName = getBookSeriesName(book);
        Long libraryId = book.getLibrary().getId();
        
        // Generate a pseudo-ID based on library and series name
        return libraryId + "-" + toSeriesSlug(seriesName);
    }

    private String getMediaType(BookFileType bookType) {
        if (bookType == null) {
            return "application/zip";
        }
        
        return switch (bookType) {
            case PDF -> "application/pdf";
            case EPUB -> "application/epub+zip";
            case CBX -> "application/x-cbz";
            case FB2 -> "application/fictionbook2+zip";
            case MOBI -> "application/x-mobipocket-ebook";
            case AZW3 -> "application/vnd.amazon.ebook";
            case AUDIOBOOK -> "audio/*";
        };
    }

    private String getMediaProfile(BookFileType bookType) {
        if (bookType == null) {
            return "UNKNOWN";
        }
        
        return switch (bookType) {
            case PDF -> "PDF";
            case MOBI -> "EPUB";
            case AZW3 -> "EPUB";
            case EPUB -> "EPUB";
            case CBX -> "DIVINA"; // DIVINA is for comic books
            case FB2 -> "DIVINA";
            case AUDIOBOOK -> "AUDIOBOOK";
        };
    }

    private String formatFileSize(Long fileSizeKb) {
        if (fileSizeKb == null || fileSizeKb == 0) {
            return "0 B";
        }
        
        long bytes = fileSizeKb * 1024;
        if (bytes < 1024) {
            return bytes + " B";
        } else if (bytes < 1024 * 1024) {
            return (bytes / 1024) + " KB";
        } else if (bytes < 1024 * 1024 * 1024) {
            return (bytes / (1024 * 1024)) + " MB";
        } else {
            return (bytes / (1024 * 1024 * 1024)) + " GB";
        }
    }
    
    /**
     * Helper method to return null for empty strings in clean mode.
     * In clean mode, we want to allow null values so they can be filtered out.
     */
    private String nullIfEmptyInCleanMode(String value, String defaultValue) {
        if (KomgaCleanContext.isCleanMode()) {
            return (value != null && !value.isEmpty()) ? value : null;
        }
        return value != null ? value : defaultValue;
    }
    /**
     * Helper method to return null for empty integer in clean mode.
     * In clean mode, we want to allow null values so they can be filtered out.
     */
    private Integer nullIfEmptyInCleanMode(Integer value, Integer defaultValue) {
        if (KomgaCleanContext.isCleanMode()) {
            return (value != null) ? value : null;
        }
        return value != null ? value : defaultValue;
    }

    /**
     * Helper method to return null for empty float in clean mode.
     * In clean mode, we want to allow null values so they can be filtered out.
     */
    private Float nullIfEmptyInCleanMode(Float value, Float defaultValue) {
        if (KomgaCleanContext.isCleanMode()) {
            return (value != null) ? value : null;
        }
        return value != null ? value : defaultValue;
    }

    private String nullIfEmptyInCleanModeToString(Float value, Float defaultValue) {
        if (KomgaCleanContext.isCleanMode()) {
            return value != null ? value.toString() : null;
        }
        return (value != null ? value : defaultValue).toString();
    }

    public KomgaUserDto toKomgaUserDto(OpdsUserV2Entity opdsUser) {
        return KomgaUserDto.builder()
                .id(opdsUser.getId().toString())
                .email(opdsUser.getUsername() + "@grimmory.local")
                .roles(List.of("USER"))
                .sharedAllLibraries(true)
                .build();
    }
    
    public KomgaCollectionDto toKomgaCollectionDto(MagicShelf magicShelf) {
        return toKomgaCollectionDto(magicShelf.getId().toString(), magicShelf.getName());
    }

    public KomgaCollectionDto toKomgaCollectionDto(Shelf shelf) {
        return toKomgaCollectionDto(SHELF_COLLECTION_PREFIX + shelf.getId(), shelf.getName());
    }

    private KomgaCollectionDto toKomgaCollectionDto(String id, String name) {
        String now = Instant.now()
                .atZone(ZoneId.systemDefault())
                .format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);

        return KomgaCollectionDto.builder()
                .id(id)
                .name(name)
                .ordered(false)
                .filtered(false)
                .createdDate(now)
                .lastModifiedDate(now)
                .build();
    }
}
