package org.booklore.service.komga;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Tuple;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.exception.ApiError;
import org.booklore.mapper.komga.KomgaMapper;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.MagicShelf;
import org.booklore.model.dto.Shelf;
import org.booklore.model.dto.komga.*;
import org.booklore.model.entity.AuthorEntity;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.CategoryEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.TagEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.repository.BookRepository;
import org.booklore.repository.LibraryRepository;
import org.booklore.context.KomgaCleanContext;
import org.booklore.service.MagicShelfService;
import org.booklore.service.ShelfService;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.reader.CbxReaderService;
import org.booklore.service.reader.PdfReaderService;
import org.booklore.service.restriction.ContentRestrictionService;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Slf4j
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class KomgaService {

    private static final Pattern NON_ALPHANUMERIC_PATTERN = Pattern.compile("[^a-z0-9]+");
    private final BookRepository bookRepository;
    private final LibraryRepository libraryRepository;
    private final KomgaMapper komgaMapper;
    private final MagicShelfService magicShelfService;
    private final CbxReaderService cbxReaderService;
    private final PdfReaderService pdfReaderService;
    private final AppSettingService appSettingService;
    private final ContentRestrictionService contentRestrictionService;
    private final ShelfService shelfService;
    private final KomgaSpecificationFactory specificationFactory;
    private final EntityManager entityManager;


    public boolean validateBookContentAccess(BookLoreUser user, Long bookId) {
        if (user == null) {
            return false;
        }

        if (user.getPermissions() != null && user.getPermissions().isAdmin()) {
            return true;
        }

        BookEntity book = bookRepository.findById(bookId)
                .orElse(null);

        if (book == null) {
            return false;
        }

        boolean hasLibraryAccess = user.getAssignedLibraries() != null && user.getAssignedLibraries().stream()
                .anyMatch(library -> library.getId().equals(book.getLibrary().getId()));

        if (!hasLibraryAccess) {
            return false;
        }

        List<BookEntity> filtered = contentRestrictionService.applyRestrictions(List.of(book), user.getId());
        if (filtered.isEmpty()) {
            return false;
        }

        return true;
    }


    public List<KomgaLibraryDto> getAllLibraries() {
        return libraryRepository.findAll().stream()
                .map(komgaMapper::toKomgaLibraryDto)
                .toList();
    }

    public KomgaLibraryDto getLibraryById(Long libraryId) {
        LibraryEntity library = libraryRepository.findById(libraryId)
                .orElseThrow(() -> new RuntimeException("Library not found"));
        return komgaMapper.toKomgaLibraryDto(library);
    }

    public KomgaPageableDto<KomgaSeriesDto> getAllSeries(Long libraryId, int page, int size, boolean unpaged) {
        log.debug("Getting all series for libraryId: {}, page: {}, size: {}", libraryId, page, size);
        
        // Check if we should group unknown series
        boolean groupUnknown = appSettingService.getAppSettings().isKomgaGroupUnknown();
        
        // Get distinct series names directly from database (MUCH faster than loading all books)
        List<String> sortedSeriesNames;
        if (groupUnknown) {
            // Use optimized query that groups books without series as "Unknown Series"
            if (libraryId != null) {
                sortedSeriesNames = bookRepository.findDistinctSeriesNamesGroupedByLibraryId(
                    libraryId, komgaMapper.getUnknownSeriesName());
            } else {
                sortedSeriesNames = bookRepository.findDistinctSeriesNamesGrouped(
                    komgaMapper.getUnknownSeriesName());
            }
        } else {
            // Use query that gives each book without series its own entry
            if (libraryId != null) {
                sortedSeriesNames = bookRepository.findDistinctSeriesNamesUngroupedByLibraryId(libraryId);
            } else {
                sortedSeriesNames = bookRepository.findDistinctSeriesNamesUngrouped();
            }
        }
        
        log.debug("Found {} distinct series names from database (optimized)", sortedSeriesNames.size());

        List<SeriesRef> refs = sortedSeriesNames.stream().map(name -> new SeriesRef(name, libraryId)).toList();
        return pageSeries(refs, groupUnknown, page, size, unpaged);
    }

    /**
     * A virtual series: its name and the library it is read from ({@code null} for all libraries).
     */
    private record SeriesRef(String name, Long libraryId) {
    }

    /**
     * Paginates already sorted series names, then loads the books of the series on the requested page only.
     */
    private KomgaPageableDto<KomgaSeriesDto> pageSeries(List<SeriesRef> sortedSeries, boolean groupUnknown,
                                                        int page, int size, boolean unpaged) {
        requirePaging(page, size, unpaged);
        // Calculate pagination
        int totalElements = sortedSeries.size();
        List<SeriesRef> pageSeriesNames;
        int actualPage;
        int actualSize;
        int totalPages;
        
        if (unpaged) {
            pageSeriesNames = sortedSeries;
            actualPage = 0;
            actualSize = totalElements;
            totalPages = totalElements > 0 ? 1 : 0;
        } else {
            totalPages = (int) Math.ceil((double) totalElements / size);
            int fromIndex = pageStart(page, size, totalElements);
            int toIndex = Math.min(fromIndex + size, totalElements);
            
            pageSeriesNames = sortedSeries.subList(fromIndex, toIndex);
            actualPage = page;
            actualSize = size;
        }
        
        // Now load books only for the series on this page (optimized - only loads what's needed)
        List<KomgaSeriesDto> content = new ArrayList<>();
        for (SeriesRef series : pageSeriesNames) {
            String seriesName = series.name();
            Long libraryId = series.libraryId();
            try {
                // Load only the books for this specific series
                List<BookEntity> seriesBooks;
                if (libraryId != null) {
                    if (groupUnknown) {
                        seriesBooks = bookRepository.findBooksBySeriesNameGroupedByLibraryId(
                            seriesName, libraryId, komgaMapper.getUnknownSeriesName());
                    } else {
                        seriesBooks = bookRepository.findBooksBySeriesNameUngroupedByLibraryId(
                            seriesName, libraryId);
                    }
                } else {
                    // For all libraries without library filter
                    if (groupUnknown) {
                        seriesBooks = bookRepository.findBooksBySeriesNameGrouped(
                            seriesName, komgaMapper.getUnknownSeriesName());
                    } else {
                        seriesBooks = bookRepository.findBooksBySeriesNameUngrouped(seriesName);
                    }
                }
                
                if (!seriesBooks.isEmpty()) {
                    Long libId = seriesBooks.getFirst().getLibrary().getId();
                    KomgaSeriesDto seriesDto = komgaMapper.toKomgaSeriesDto(seriesName, libId, seriesBooks);
                    if (seriesDto != null) {
                        content.add(seriesDto);
                    }
                }
            } catch (Exception e) {
                log.error("Error mapping series: {}", seriesName, e);
            }
        }
        
        log.debug("Mapped {} series DTOs for this page", content.size());
        
        return KomgaPageableDto.<KomgaSeriesDto>builder()
                .content(content)
                .number(actualPage)
                .size(actualSize)
                .numberOfElements(content.size())
                .totalElements(totalElements)
                .totalPages(totalPages)
                .first(actualPage == 0)
                .last(totalElements == 0 || actualPage >= totalPages - 1)
                .empty(content.isEmpty())
                .pageable(pageableOf(actualPage, actualSize, unpaged, true))
                .sort(sortOf(true))
                .build();
    }

    public KomgaSeriesDto getSeriesById(String seriesId) {
        // Parse seriesId to extract library and series name
        String[] parts = seriesId.split("-", 2);
        if (parts.length < 2) {
            throw new RuntimeException("Invalid series ID");
        }
        
        Long libraryId = Long.parseLong(parts[0]);
        String seriesSlug = parts[1];
        
        boolean groupUnknown = appSettingService.getAppSettings().isKomgaGroupUnknown();
        
        // Get distinct series names for this library to find the matching name by slug
        List<String> seriesNames;
        if (groupUnknown) {
            seriesNames = bookRepository.findDistinctSeriesNamesGroupedByLibraryId(libraryId, komgaMapper.getUnknownSeriesName());
        } else {
            seriesNames = bookRepository.findDistinctSeriesNamesUngroupedByLibraryId(libraryId);
        }
        
        // Find the series name that matches this slug
        String matchedSeriesName = seriesNames.stream()
                .filter(name -> {
                    String slug = NON_ALPHANUMERIC_PATTERN.matcher(name.toLowerCase()).replaceAll("-");
                    return slug.equals(seriesSlug);
                })
                .findFirst()
                .orElseThrow(() -> new RuntimeException("Series not found"));
        
        // Load only the books for this specific series
        List<BookEntity> seriesBooks;
        if (groupUnknown) {
            seriesBooks = bookRepository.findBooksBySeriesNameGroupedByLibraryId(
                    matchedSeriesName, libraryId, komgaMapper.getUnknownSeriesName());
        } else {
            seriesBooks = bookRepository.findBooksBySeriesNameUngroupedByLibraryId(
                    matchedSeriesName, libraryId);
        }
        
        if (seriesBooks.isEmpty()) {
            throw new RuntimeException("Series not found");
        }
        
        return komgaMapper.toKomgaSeriesDto(matchedSeriesName, libraryId, seriesBooks);
    }

    public KomgaPageableDto<KomgaBookDto> getBooksBySeries(String seriesId, int page, int size, boolean unpaged) {
        // Parse seriesId to extract library and series name
        String[] parts = seriesId.split("-", 2);
        if (parts.length < 2) {
            throw new RuntimeException("Invalid series ID");
        }
        
        Long libraryId = Long.parseLong(parts[0]);
        String seriesSlug = parts[1];
        
        boolean groupUnknown = appSettingService.getAppSettings().isKomgaGroupUnknown();
        
        // Get distinct series names for this library to find the matching name by slug
        List<String> seriesNames;
        if (groupUnknown) {
            seriesNames = bookRepository.findDistinctSeriesNamesGroupedByLibraryId(libraryId, komgaMapper.getUnknownSeriesName());
        } else {
            seriesNames = bookRepository.findDistinctSeriesNamesUngroupedByLibraryId(libraryId);
        }
        
        // Find the series name that matches this slug
        String matchedSeriesName = seriesNames.stream()
                .filter(name -> {
                    String slug = NON_ALPHANUMERIC_PATTERN.matcher(name.toLowerCase()).replaceAll("-");
                    return slug.equals(seriesSlug);
                })
                .findFirst()
                .orElse(null);
        
        // Load only the books for this specific series (already sorted by seriesNumber via query ORDER BY)
        List<BookEntity> seriesBooks;
        if (matchedSeriesName == null) {
            seriesBooks = List.of();
        } else if (groupUnknown) {
            seriesBooks = bookRepository.findBooksBySeriesNameGroupedByLibraryId(
                    matchedSeriesName, libraryId, komgaMapper.getUnknownSeriesName());
        } else {
            seriesBooks = bookRepository.findBooksBySeriesNameUngroupedByLibraryId(
                    matchedSeriesName, libraryId);
        }
        
        // Handle unpaged mode
        int totalElements = seriesBooks.size();
        List<KomgaBookDto> content;
        int actualPage;
        int actualSize;
        int totalPages;
        
        if (unpaged) {
            // Return all books without pagination
            content = seriesBooks.stream()
                    .map(book -> komgaMapper.toKomgaBookDto(book))
                    .toList();
            actualPage = 0;
            actualSize = totalElements;
            totalPages = totalElements > 0 ? 1 : 0;
        } else {
            // Paginate
            totalPages = (int) Math.ceil((double) totalElements / size);
            int fromIndex = pageStart(page, size, totalElements);
            int toIndex = Math.min(fromIndex + size, totalElements);
            
            content = seriesBooks.subList(fromIndex, toIndex).stream()
                    .map(book -> komgaMapper.toKomgaBookDto(book))
                    .toList();
            actualPage = page;
            actualSize = size;
        }
        
        return KomgaPageableDto.<KomgaBookDto>builder()
                .content(content)
                .number(actualPage)
                .size(actualSize)
                .numberOfElements(content.size())
                .totalElements(totalElements)
                .totalPages(totalPages)
                .first(actualPage == 0)
                .last(totalElements == 0 || actualPage >= totalPages - 1)
                .empty(content.isEmpty())
                .pageable(pageableOf(actualPage, actualSize, unpaged, true))
                .sort(sortOf(true))
                .build();
    }

    public KomgaPageableDto<KomgaBookDto> getAllBooks(Long libraryId, int page, int size) {
        Pageable pageable = PageRequest.of(page, size);
        Page<BookEntity> bookPage;
        
        if (libraryId != null) {
            bookPage = bookRepository.findAllWithMetadataByLibraryIdPaged(libraryId, pageable);
        } else {
            bookPage = bookRepository.findAllWithMetadataPaged(pageable);
        }
        
        List<KomgaBookDto> content = bookPage.getContent().stream()
                .map(book -> komgaMapper.toKomgaBookDto(book))
                .toList();
        
        return KomgaPageableDto.<KomgaBookDto>builder()
                .content(content)
                .number(page)
                .size(size)
                .numberOfElements(content.size())
                .totalElements((int) bookPage.getTotalElements())
                .totalPages(bookPage.getTotalPages())
                .first(page == 0)
                .last(page >= bookPage.getTotalPages() - 1)
                .empty(content.isEmpty())
                .pageable(pageableOf(page, size, false, true))
                .sort(sortOf(true))
                .build();
    }

    public KomgaBookDto getBookById(Long bookId) {
        BookEntity book = bookRepository.findByIdWithBookFiles(bookId)
                .orElseThrow(() -> new RuntimeException("Book not found"));
        return komgaMapper.toKomgaBookDto(book);
    }

    public List<KomgaPageDto> getBookPages(Long bookId) {
        BookEntity book = bookRepository.findByIdWithBookFiles(bookId)
                .orElseThrow(() -> new RuntimeException("Book not found"));
        
        BookMetadataEntity metadata = book.getMetadata();
        Integer pageCount = metadata != null && metadata.getPageCount() != null ? metadata.getPageCount() : 0;
        
        List<KomgaPageDto> pages = new ArrayList<>();
        if (pageCount > 0) {
            for (int i = 1; i <= pageCount; i++) {
                pages.add(KomgaPageDto.builder()
                        .number(i)
                        .fileName("page-" + i)
                        .mediaType("image/jpeg")
                        .build());
            }
        }
        
        return pages;
    }

    private Map<String, List<BookEntity>> groupBooksBySeries(List<BookEntity> books) {
        Map<String, List<BookEntity>> seriesMap = new HashMap<>();
        
        for (BookEntity book : books) {
            String seriesName = komgaMapper.getBookSeriesName(book);
            seriesMap.computeIfAbsent(seriesName, k -> new ArrayList<>()).add(book);
        }
        
        return seriesMap;
    }
    
    public KomgaPageableDto<KomgaCollectionDto> getCollections(int page, int size, boolean unpaged) {
        log.debug("Getting collections, page: {}, size: {}, unpaged: {}", page, size, unpaged);
        
        List<MagicShelf> magicShelves = magicShelfService.getUserShelves();
        List<Shelf> shelves = shelfService.getShelves();
        log.debug("Found {} magic shelves and {} shelves", magicShelves.size(), shelves.size());

        List<KomgaCollectionDto> allCollections = new ArrayList<>();
        magicShelves.stream().map(komgaMapper::toKomgaCollectionDto).forEach(allCollections::add);
        shelves.stream().map(komgaMapper::toKomgaCollectionDto).forEach(allCollections::add);
        allCollections.sort(Comparator.comparing(KomgaCollectionDto::getName, String.CASE_INSENSITIVE_ORDER));

        log.debug("Mapped to {} collection DTOs", allCollections.size());
        
        // Handle unpaged mode
        int totalElements = allCollections.size();
        List<KomgaCollectionDto> content;
        int actualPage;
        int actualSize;
        int totalPages;
        
        if (unpaged) {
            content = allCollections;
            actualPage = 0;
            actualSize = totalElements;
            totalPages = totalElements > 0 ? 1 : 0;
        } else {
            // Paginate
            totalPages = (int) Math.ceil((double) totalElements / size);
            int fromIndex = pageStart(page, size, totalElements);
            int toIndex = Math.min(fromIndex + size, totalElements);
            
            content = allCollections.subList(fromIndex, toIndex);
            actualPage = page;
            actualSize = size;
        }
        
        return KomgaPageableDto.<KomgaCollectionDto>builder()
                .content(content)
                .number(actualPage)
                .size(actualSize)
                .numberOfElements(content.size())
                .totalElements(totalElements)
                .totalPages(totalPages)
                .first(actualPage == 0)
                .last(totalElements == 0 || actualPage >= totalPages - 1)
                .empty(content.isEmpty())
                .pageable(pageableOf(actualPage, actualSize, unpaged, true))
                .sort(sortOf(true))
                .build();
    }
    
    // ==================== Search, sort and filters ====================

    private record SeriesRow(String name, Long libraryId, Instant added, java.time.LocalDate published) {
    }

    private static final class SeriesAggregate {
        private final SeriesRef ref;
        private Instant created;
        private Instant modified;
        private java.time.LocalDate published;
        private int bookCount;

        private SeriesAggregate(SeriesRef ref) {
            this.ref = ref;
        }

        private void add(SeriesRow row) {
            bookCount++;
            Instant added = row.added();
            if (added != null) {
                if (created == null || added.isBefore(created)) {
                    created = added;
                }
                if (modified == null || added.isAfter(modified)) {
                    modified = added;
                }
            }
            if (row.published() != null && (published == null || row.published().isAfter(published))) {
                published = row.published();
            }
        }
    }

    private Map<SeriesRef, SeriesAggregate> aggregate(List<SeriesRow> rows) {
        Map<SeriesRef, SeriesAggregate> aggregates = new LinkedHashMap<>();
        for (SeriesRow row : rows) {
            aggregates.computeIfAbsent(new SeriesRef(row.name(), row.libraryId()), SeriesAggregate::new).add(row);
        }
        return aggregates;
    }

    /**
     * Lists series matching the filter. The series are virtual: a series is returned when at least
     * one of its books matches. Only the plain, name sorted listing is served by the optimised
     * distinct-name queries of {@link #getAllSeries}.
     */
    public KomgaPageableDto<KomgaSeriesDto> searchSeries(KomgaFilter filter, List<KomgaFilter.Sort> sorts, Long userId,
                                                         int page, int size, boolean unpaged) {
        if (filter.isEmpty() && sortsByNameOnly(sorts) && (sorts.isEmpty() || sorts.getFirst().ascending())) {
            return getAllSeries(null, page, size, unpaged);
        }

        boolean groupUnknown = appSettingService.getAppSettings().isKomgaGroupUnknown();
        Specification<BookEntity> spec = specificationFactory.create(filter, userId, true);

        // the matching books only select the series, a series is then sorted and counted with all of its books
        Map<SeriesRef, SeriesAggregate> aggregates = aggregate(findSeriesRows(spec, groupUnknown));
        if (!filter.withLibraryIds(List.of()).isEmpty() && !sortsByNameOnly(sorts) && !aggregates.isEmpty()) {
            List<Long> libraryIds = aggregates.keySet().stream().map(SeriesRef::libraryId).distinct().toList();
            Specification<BookEntity> wholeSeries = specificationFactory.create(KomgaFilter.NONE.withLibraryIds(libraryIds), userId, true);
            Map<SeriesRef, SeriesAggregate> complete = aggregate(findSeriesRows(wholeSeries, groupUnknown));
            aggregates.replaceAll((ref, matching) -> complete.getOrDefault(ref, matching));
        }

        List<SeriesAggregate> ordered = new ArrayList<>(aggregates.values());
        ordered.sort(seriesComparator(sorts));

        return pageSeries(ordered.stream().map(aggregate -> aggregate.ref).toList(), groupUnknown, page, size, unpaged);
    }

    public KomgaPageableDto<KomgaSeriesDto> getNewSeries(List<Long> libraryIds, Long userId, int page, int size, boolean unpaged) {
        return searchSeries(KomgaFilter.NONE.withLibraryIds(libraryIds), List.of(new KomgaFilter.Sort("createdDate", false)),
                userId, page, size, unpaged);
    }

    public KomgaPageableDto<KomgaSeriesDto> getUpdatedSeries(List<Long> libraryIds, Long userId, int page, int size, boolean unpaged) {
        return searchSeries(KomgaFilter.NONE.withLibraryIds(libraryIds), List.of(new KomgaFilter.Sort("lastModifiedDate", false)),
                userId, page, size, unpaged);
    }

    /**
     * Lists books matching the filter.
     */
    public KomgaPageableDto<KomgaBookDto> searchBooks(KomgaFilter filter, List<KomgaFilter.Sort> sorts, Long userId,
                                                      int page, int size, boolean unpaged) {
        if (filter.isEmpty() && sorts.isEmpty() && !unpaged) {
            return getAllBooks(filter.libraryIds().size() == 1 ? filter.libraryIds().getFirst() : null, page, size);
        }

        Specification<BookEntity> spec = specificationFactory.create(filter, userId, false);
        Sort sort = bookSort(sorts);
        Pageable pageable = unpaged ? Pageable.unpaged(sort) : PageRequest.of(page, size, sort);
        Page<BookEntity> bookPage = bookRepository.findAll(spec, pageable);

        List<KomgaBookDto> content = bookPage.getContent().stream()
                .map(komgaMapper::toKomgaBookDto)
                .toList();

        int totalPages = unpaged ? (content.isEmpty() ? 0 : 1) : bookPage.getTotalPages();
        int number = unpaged ? 0 : page;
        return KomgaPageableDto.<KomgaBookDto>builder()
                .content(content)
                .number(number)
                .size(unpaged ? content.size() : size)
                .numberOfElements(content.size())
                .totalElements((int) bookPage.getTotalElements())
                .totalPages(totalPages)
                .first(number == 0)
                .last(totalPages == 0 || number >= totalPages - 1)
                .empty(content.isEmpty())
                .pageable(pageableOf(number, unpaged ? content.size() : size, unpaged, true))
                .sort(sortOf(true))
                .build();
    }

    /**
     * Reading lists have no Grimmory equivalent yet: always an empty page, which is what
     * clients expect from a server without any reading list.
     */
    public <T> KomgaPageableDto<T> getEmptyPage() {
        return KomgaPageableDto.<T>builder()
                .content(List.of())
                .number(0)
                .size(0)
                .numberOfElements(0)
                .totalElements(0)
                .totalPages(0)
                .first(true)
                .last(true)
                .empty(true)
                .pageable(pageableOf(0, 0, true, false))
                .sort(sortOf(false))
                .build();
    }

    public List<String> getGenres(List<Long> libraryIds, String collectionId, Long userId) {
        if (hasCollection(collectionId)) {
            return distinctFromBooks(booksOf(libraryIds, collectionId, userId),
                    metadata -> metadata.getCategories() == null ? Stream.empty() : metadata.getCategories().stream().map(CategoryEntity::getName));
        }
        return bookRepository.findDistinctCategoryNames(libraryIds.isEmpty(), libraryIdsOrPlaceholder(libraryIds));
    }

    public List<String> getTags(List<Long> libraryIds, String collectionId, Long userId) {
        if (hasCollection(collectionId)) {
            return distinctFromBooks(booksOf(libraryIds, collectionId, userId),
                    metadata -> metadata.getTags() == null ? Stream.empty() : metadata.getTags().stream().map(TagEntity::getName));
        }
        return bookRepository.findDistinctTagNames(libraryIds.isEmpty(), libraryIdsOrPlaceholder(libraryIds));
    }

    public List<String> getPublishers(List<Long> libraryIds, String collectionId, Long userId) {
        if (hasCollection(collectionId)) {
            return distinctFromBooks(booksOf(libraryIds, collectionId, userId),
                    metadata -> metadata.getPublisher() == null || metadata.getPublisher().isBlank() ? Stream.empty() : Stream.of(metadata.getPublisher()));
        }
        return bookRepository.findDistinctPublishers(libraryIds.isEmpty(), libraryIdsOrPlaceholder(libraryIds));
    }

    public KomgaPageableDto<KomgaAuthorDto> getAuthors(String search, String role, List<Long> libraryIds, String collectionId,
                                                       String seriesId, Long userId, int page, int size, boolean unpaged) {
        List<String> names;
        if (role != null && !role.isBlank() && !"writer".equalsIgnoreCase(role)) {
            // Grimmory only keeps writers
            names = List.of();
        } else if (seriesId != null && !seriesId.isBlank()) {
            // the library and collection restrictions narrow the books of the series
            List<BookEntity> seriesBooks = resolveSeriesBooks(seriesId).stream()
                    .filter(book -> libraryIds.isEmpty() || libraryIds.contains(book.getLibrary().getId()))
                    .toList();
            if (hasCollection(collectionId)) {
                Set<Long> inCollection = booksOf(libraryIds, collectionId, userId).stream().map(BookEntity::getId).collect(Collectors.toSet());
                seriesBooks = seriesBooks.stream().filter(book -> inCollection.contains(book.getId())).toList();
            }
            names = distinctFromBooks(seriesBooks,
                    metadata -> metadata.getAuthors() == null ? Stream.empty() : metadata.getAuthors().stream().map(AuthorEntity::getName));
        } else if (hasCollection(collectionId)) {
            names = distinctFromBooks(booksOf(libraryIds, collectionId, userId),
                    metadata -> metadata.getAuthors() == null ? Stream.empty() : metadata.getAuthors().stream().map(AuthorEntity::getName));
        } else {
            names = bookRepository.findDistinctAuthorNames("%", libraryIds.isEmpty(), libraryIdsOrPlaceholder(libraryIds));
        }

        String needle = search == null ? "" : search.toLowerCase();
        List<KomgaAuthorDto> authors = names.stream()
                .filter(name -> needle.isEmpty() || name.toLowerCase().contains(needle))
                .map(name -> KomgaAuthorDto.builder().name(name).role("writer").build())
                .toList();
        return toPage(authors, page, size, unpaged);
    }

    private boolean hasCollection(String collectionId) {
        return collectionId != null && !collectionId.isBlank();
    }

    private List<BookEntity> booksOf(List<Long> libraryIds, String collectionId, Long userId) {
        KomgaFilter filter = new KomgaFilter(libraryIds, null, collectionId, List.of(), List.of(), List.of(), List.of(),
                List.of(), List.of(), null);
        return bookRepository.findAll(specificationFactory.create(filter, userId, false));
    }

    private List<String> distinctFromBooks(List<BookEntity> books, java.util.function.Function<BookMetadataEntity, Stream<String>> values) {
        return books.stream()
                .map(BookEntity::getMetadata)
                .filter(Objects::nonNull)
                .flatMap(values)
                .filter(Objects::nonNull)
                .distinct()
                .sorted(String.CASE_INSENSITIVE_ORDER)
                .toList();
    }

    /**
     * An empty IN list is invalid in JPQL, the queries skip the restriction via a flag instead.
     */
    private List<Long> libraryIdsOrPlaceholder(List<Long> libraryIds) {
        return libraryIds.isEmpty() ? List.of(-1L) : libraryIds;
    }

    private <T> KomgaPageableDto<T> toPage(List<T> all, int page, int size, boolean unpaged) {
        requirePaging(page, size, unpaged);
        int totalElements = all.size();
        List<T> content;
        int actualPage;
        int actualSize;
        int totalPages;

        if (unpaged) {
            content = all;
            actualPage = 0;
            actualSize = totalElements;
            totalPages = totalElements > 0 ? 1 : 0;
        } else {
            totalPages = (int) Math.ceil((double) totalElements / size);
            int fromIndex = pageStart(page, size, totalElements);
            int toIndex = Math.min(fromIndex + size, totalElements);
            content = all.subList(fromIndex, toIndex);
            actualPage = page;
            actualSize = size;
        }

        return KomgaPageableDto.<T>builder()
                .content(content)
                .number(actualPage)
                .size(actualSize)
                .numberOfElements(content.size())
                .totalElements(totalElements)
                .totalPages(totalPages)
                .first(actualPage == 0)
                .last(totalElements == 0 || actualPage >= totalPages - 1)
                .empty(content.isEmpty())
                .pageable(pageableOf(actualPage, actualSize, unpaged, true))
                .sort(sortOf(true))
                .build();
    }

    /**
     * Paging metadata of the Spring {@code Pageable} that Komga embeds in every page, omitted in clean mode.
     */
    private KomgaPageableDto.Pageable pageableOf(int page, int size, boolean unpaged, boolean sorted) {
        if (KomgaCleanContext.isCleanMode()) {
            return null;
        }
        return KomgaPageableDto.Pageable.builder()
                .sort(sortOf(sorted))
                .pageNumber(page)
                .pageSize(size)
                .offset(unpaged ? 0 : (int) Math.min((long) page * size, Integer.MAX_VALUE))
                .paged(!unpaged)
                .unpaged(unpaged)
                .build();
    }

    private KomgaPageableDto.Sort sortOf(boolean sorted) {
        if (KomgaCleanContext.isCleanMode()) {
            return null;
        }
        return KomgaPageableDto.Sort.builder().sorted(sorted).unsorted(!sorted).empty(!sorted).build();
    }

    private static void requirePaging(int page, int size, boolean unpaged) {
        if (!unpaged && (page < 0 || size <= 0)) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("page must not be negative and size must be positive");
        }
    }

    /**
     * Index of the first element of a page, clamped to the list so that out-of-range pages are empty.
     */
    private static int pageStart(int page, int size, int total) {
        return (int) Math.min((long) page * size, total);
    }

    /**
     * Books of a virtual series id ({@code <libraryId>-<slug>}), sorted by series number.
     */
    private List<BookEntity> resolveSeriesBooks(String seriesId) {
        String[] parts = seriesId.split("-", 2);
        if (parts.length < 2) {
            return List.of();
        }
        long libraryId;
        try {
            libraryId = Long.parseLong(parts[0]);
        } catch (NumberFormatException e) {
            return List.of();
        }
        boolean groupUnknown = appSettingService.getAppSettings().isKomgaGroupUnknown();
        List<String> seriesNames = groupUnknown
                ? bookRepository.findDistinctSeriesNamesGroupedByLibraryId(libraryId, komgaMapper.getUnknownSeriesName())
                : bookRepository.findDistinctSeriesNamesUngroupedByLibraryId(libraryId);

        return seriesNames.stream()
                .filter(name -> NON_ALPHANUMERIC_PATTERN.matcher(name.toLowerCase()).replaceAll("-").equals(parts[1]))
                .findFirst()
                .map(name -> groupUnknown
                        ? bookRepository.findBooksBySeriesNameGroupedByLibraryId(name, libraryId, komgaMapper.getUnknownSeriesName())
                        : bookRepository.findBooksBySeriesNameUngroupedByLibraryId(name, libraryId))
                .orElse(List.of());
    }

    /**
     * Light projection (no entity loading) of the books matching the specification, as the
     * series they belong to.
     */
    private List<SeriesRow> findSeriesRows(Specification<BookEntity> spec, boolean groupUnknown) {
        CriteriaBuilder cb = entityManager.getCriteriaBuilder();
        CriteriaQuery<Tuple> query = cb.createTupleQuery();
        Root<BookEntity> root = query.from(BookEntity.class);
        Join<BookEntity, BookMetadataEntity> metadata = root.join("metadata", JoinType.LEFT);
        query.multiselect(
                root.get("id"),
                metadata.get("seriesName"),
                metadata.get("title"),
                root.get("addedOn"),
                root.get("library").get("id"),
                metadata.get("publishedDate"));
        Predicate predicate = spec.toPredicate(root, query, cb);
        if (predicate != null) {
            query.where(predicate);
        }

        List<Tuple> tuples = entityManager.createQuery(query).getResultList();

        // books named after their file (no series, no title, series not grouped) need the file entity
        Set<Long> needingFileName = new HashSet<>();
        for (Tuple tuple : tuples) {
            if (!groupUnknown && tuple.get(1, String.class) == null && tuple.get(2, String.class) == null) {
                needingFileName.add(tuple.get(0, Long.class));
            }
        }
        Map<Long, String> fileNameSeries = new HashMap<>();
        if (!needingFileName.isEmpty()) {
            bookRepository.findAllById(needingFileName)
                    .forEach(book -> fileNameSeries.put(book.getId(), komgaMapper.getBookSeriesName(book, false)));
        }

        List<SeriesRow> rows = new ArrayList<>(tuples.size());
        for (Tuple tuple : tuples) {
            String seriesName = tuple.get(1, String.class);
            String name;
            if (seriesName != null) {
                name = seriesName;
            } else if (groupUnknown) {
                name = komgaMapper.getUnknownSeriesName();
            } else if (tuple.get(2, String.class) != null) {
                name = tuple.get(2, String.class);
            } else {
                name = fileNameSeries.get(tuple.get(0, Long.class));
            }
            if (name != null) {
                rows.add(new SeriesRow(name, tuple.get(4, Long.class), tuple.get(3, Instant.class), tuple.get(5, java.time.LocalDate.class)));
            }
        }
        return rows;
    }

    private boolean sortsByNameOnly(List<KomgaFilter.Sort> sorts) {
        return sorts.stream().allMatch(sort -> isNameProperty(sort.property()));
    }

    private boolean isNameProperty(String property) {
        return switch (property) {
            case "metadata.titleSort", "metadata.title", "name", "titleSort" -> true;
            default -> false;
        };
    }

    private Comparator<SeriesAggregate> seriesComparator(List<KomgaFilter.Sort> sorts) {
        Comparator<SeriesAggregate> byName = Comparator.comparing(aggregate -> aggregate.ref.name(), String.CASE_INSENSITIVE_ORDER);
        Comparator<SeriesAggregate> comparator = null;
        for (KomgaFilter.Sort sort : sorts) {
            Comparator<SeriesAggregate> next = switch (sort.property()) {
                case "createdDate", "booksMetadata.created" ->
                        Comparator.comparing((SeriesAggregate aggregate) -> aggregate.created, Comparator.nullsLast(Comparator.naturalOrder()));
                case "lastModifiedDate", "booksMetadata.lastModified" ->
                        Comparator.comparing((SeriesAggregate aggregate) -> aggregate.modified, Comparator.nullsLast(Comparator.naturalOrder()));
                case "booksMetadata.releaseDate" ->
                        Comparator.comparing((SeriesAggregate aggregate) -> aggregate.published, Comparator.nullsLast(Comparator.naturalOrder()));
                case "booksCount" -> Comparator.comparingInt((SeriesAggregate aggregate) -> aggregate.bookCount);
                default -> isNameProperty(sort.property()) ? byName : null;
            };
            if (next == null) {
                continue;
            }
            if (!sort.ascending()) {
                next = next.reversed();
            }
            comparator = comparator == null ? next : comparator.thenComparing(next);
        }
        return comparator == null ? byName : comparator.thenComparing(byName);
    }

    private Sort bookSort(List<KomgaFilter.Sort> sorts) {
        List<Sort.Order> orders = new ArrayList<>();
        for (KomgaFilter.Sort sort : sorts) {
            String property = switch (sort.property()) {
                case "metadata.numberSort", "metadata.number" -> "metadata.seriesNumber";
                case "createdDate", "lastModifiedDate", "fileLastModified" -> "addedOn";
                case "name", "metadata.title", "metadata.titleSort" -> "metadata.title";
                case "media.pagesCount" -> "metadata.pageCount";
                case "metadata.releaseDate" -> "metadata.publishedDate";
                default -> null;
            };
            if (property != null) {
                orders.add(sort.ascending() ? Sort.Order.asc(property) : Sort.Order.desc(property));
            }
        }
        // stable paging
        orders.add(Sort.Order.asc("id"));
        return Sort.by(orders);
    }

    public Resource getBookPageImage(Long bookId, Integer pageNumber, boolean convertToPng) throws IOException {
        log.debug("Getting page {} from book {} (convert to PNG: {})", pageNumber, bookId, convertToPng);
        
        BookEntity book = bookRepository.findByIdWithBookFiles(bookId)
                .orElseThrow(() -> new RuntimeException("Book not found: " + bookId));

        boolean isPDF = book.getPrimaryBookFile().getBookType() == BookFileType.PDF;
     
        // Stream the page to a ByteArrayOutputStream
        // streamPageImage will throw if page does not exist
        ByteArrayOutputStream outputStream = new ByteArrayOutputStream();

        // Make sure pages are cached
        if (isPDF) {
            pdfReaderService.getAvailablePages(bookId);
            pdfReaderService.streamPageImage(bookId, pageNumber, outputStream);
        } else {
            cbxReaderService.getAvailablePages(bookId);
            cbxReaderService.streamPageImage(bookId, pageNumber, outputStream);
        }
        
        byte[] imageData = outputStream.toByteArray();
        
        // If conversion to PNG is requested, convert the image
        if (convertToPng) {
            imageData = convertImageToPng(imageData);
        }
        
        return new ByteArrayResource(imageData);
    }
    
    private byte[] convertImageToPng(byte[] imageData) throws IOException {
        try (ByteArrayInputStream inputStream = new ByteArrayInputStream(imageData);
             ByteArrayOutputStream outputStream = new ByteArrayOutputStream()) {
            BufferedImage image = ImageIO.read(inputStream);
            if (image == null) {
                throw new IOException("Failed to read image data");
            }
            
            ImageIO.write(image, "png", outputStream);
            return outputStream.toByteArray();
        }
    }
}
