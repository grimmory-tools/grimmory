package org.booklore.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.config.JacksonConfig;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.config.security.userdetails.OpdsUserDetails;
import org.booklore.exception.ApiError;
import org.booklore.exception.ErrorResponse;
import org.booklore.mapper.komga.KomgaMapper;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.komga.KomgaAuthorDto;
import org.booklore.model.dto.komga.KomgaBookDto;
import org.booklore.model.dto.komga.KomgaLibraryDto;
import org.booklore.model.dto.komga.KomgaPageableDto;
import org.booklore.model.dto.komga.KomgaSeriesDto;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.service.book.BookService;
import org.booklore.service.komga.KomgaFilter;
import org.booklore.service.komga.KomgaService;
import org.booklore.service.opds.OpdsUserV2Service;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.RememberMeAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.authentication.rememberme.TokenBasedRememberMeServices;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.List;

@Tag(name = "Komga API", description = "Komga-compatible API endpoints. " +
        "All endpoints support a 'clean' query parameter (default: false). " +
        "When present (?clean or ?clean=true), responses exclude fields ending with 'Lock', null values, and empty arrays, " +
        "resulting in smaller and cleaner JSON payloads.")
@Slf4j
@RestController
@RequestMapping(value = "/komga/api", produces = "application/json")
@Deprecated(since="3.6.0", forRemoval = true)
@RequiredArgsConstructor
public class KomgaController {

    private final KomgaService komgaService;
    private final BookService bookService;
    private final AuthenticationService authenticationService;
    private final OpdsUserV2Service opdsUserV2Service;
    private final KomgaMapper komgaMapper;
    private final TokenBasedRememberMeServices komgaRememberMeServices;

    // Inject the dedicated komga mapper bean
    private final @Qualifier(JacksonConfig.KOMGA_CLEAN_OBJECT_MAPPER) ObjectMapper komgaCleanObjectMapper;

    // Helper to serialize using the komga-clean mapper
    private ResponseEntity<String> writeJson(Object body) {
        try {
            String json = komgaCleanObjectMapper.writeValueAsString(body);
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(json);
        } catch (Exception e) {
            log.error("Failed to serialize Komga response", e);
            return ResponseEntity.status(500).build();
        }
    }

    private Long getUserId() {
        BookLoreUser user = authenticationService.getAuthenticatedUser();
        return user == null ? null : user.getId();
    }

    private static List<KomgaFilter.Sort> sortOf(MultiValueMap<String, String> params) {
        return KomgaFilter.Sort.parse(params.get("sort"));
    }

    private static List<Long> orEmpty(List<Long> ids) {
        return ids == null ? List.of() : ids;
    }

    private void validateBookContentAccess(Long bookId) {
        BookLoreUser user = authenticationService.getAuthenticatedUser();

        if (user == null) {
            throw ApiError.FORBIDDEN.createException("Authentication required");
        }

        if (!komgaService.validateBookContentAccess(user, bookId)) {
            throw ApiError.BOOK_NOT_FOUND.createException(bookId);
        }
    }

    // ==================== Libraries ====================
    
    @Operation(summary = "List all libraries")
    @GetMapping("/v1/libraries")
    public ResponseEntity<String> getAllLibraries() {
        List<KomgaLibraryDto> libraries = komgaService.getAllLibraries();
        return writeJson(libraries);
    }

    @Operation(summary = "Get library details")
    @GetMapping("/v1/libraries/{libraryId}")
    public ResponseEntity<String> getLibrary(
            @Parameter(description = "Library ID") @PathVariable Long libraryId) {
        return writeJson(komgaService.getLibraryById(libraryId));
    }

    // ==================== Series ====================
    
    private static final String FILTER_DESCRIPTION = "Supported query parameters: library_id, search, collection_id, "
            + "read_status (UNREAD, IN_PROGRESS, READ), genre, tag, publisher, language, author, sort (e.g. metadata.titleSort,asc).";

    @Operation(summary = "List series", description = FILTER_DESCRIPTION)
    @GetMapping("/v1/series")
    public ResponseEntity<String> getAllSeries(
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all series without paging") @RequestParam(defaultValue = "false") boolean unpaged,
            @RequestParam MultiValueMap<String, String> params) {
        KomgaPageableDto<KomgaSeriesDto> result = komgaService.searchSeries(
                KomgaFilter.fromParams(params), sortOf(params), getUserId(), page, size, unpaged);
        return writeJson(result);
    }

    @Operation(summary = "List series (POST with search condition)",
            description = "Body: {\"condition\": {...}, \"fullTextSearch\": \"...\"} as defined by Komga. "
                    + "Supported conditions: libraryId, collectionId, readStatus, genre, tag, publisher, language, author, title; "
                    + "grouped with allOf / anyOf.")
    @PostMapping("/v1/series/list")
    public ResponseEntity<String> getAllSeriesPost(
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all series without paging") @RequestParam(defaultValue = "false") boolean unpaged,
            @RequestParam MultiValueMap<String, String> params,
            @Parameter(description = "Series search criteria") @RequestBody(required = false) JsonNode searchCriteria) {
        KomgaFilter filter = KomgaFilter.fromBody(KomgaFilter.fromParams(params).libraryIds(), searchCriteria);
        return writeJson(komgaService.searchSeries(filter, sortOf(params), getUserId(), page, size, unpaged));
    }

    @Operation(summary = "List recently added series")
    @GetMapping("/v1/series/new")
    public ResponseEntity<String> getNewSeries(
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all series without paging") @RequestParam(defaultValue = "false") boolean unpaged,
            @RequestParam MultiValueMap<String, String> params) {
        return writeJson(komgaService.getNewSeries(KomgaFilter.fromParams(params).libraryIds(), getUserId(), page, size, unpaged));
    }

    @Operation(summary = "List recently updated series")
    @GetMapping({"/v1/series/updated", "/v1/series/latest"})
    public ResponseEntity<String> getUpdatedSeries(
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all series without paging") @RequestParam(defaultValue = "false") boolean unpaged,
            @RequestParam MultiValueMap<String, String> params) {
        return writeJson(komgaService.getUpdatedSeries(KomgaFilter.fromParams(params).libraryIds(), getUserId(), page, size, unpaged));
    }

    @Operation(summary = "Get series details")
    @GetMapping("/v1/series/{seriesId}")
    public ResponseEntity<String> getSeries(
            @Parameter(description = "Series ID") @PathVariable String seriesId)  {
        return writeJson(komgaService.getSeriesById(seriesId));
    }

    @Operation(summary = "List books in series")
    @GetMapping("/v1/series/{seriesId}/books")
    public ResponseEntity<String> getSeriesBooks(
            @Parameter(description = "Series ID") @PathVariable String seriesId,
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all books without paging") @RequestParam(defaultValue = "false") boolean unpaged) {
        return writeJson(komgaService.getBooksBySeries(seriesId, page, size, unpaged));
    }

    @Operation(summary = "Get series thumbnail")
    @GetMapping("/v1/series/{seriesId}/thumbnail")
    public ResponseEntity<Resource> getSeriesThumbnail(
            @Parameter(description = "Series ID") @PathVariable String seriesId) {
        KomgaPageableDto<KomgaBookDto> books = komgaService.getBooksBySeries(seriesId, 0, 1, false);
        if (books.getContent().isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        
        Long firstBookId = Long.parseLong(books.getContent().getFirst().getId());
        Resource coverImage = bookService.getBookThumbnail(firstBookId);
        if (coverImage == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok()
                .header("Content-Type", "image/jpeg")
                .body(coverImage);
    }

    // ==================== Books ====================
    
    @Operation(summary = "List books", description = FILTER_DESCRIPTION)
    @GetMapping("/v1/books")
    public ResponseEntity<String> getAllBooks(
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all books without paging") @RequestParam(defaultValue = "false") boolean unpaged,
            @RequestParam MultiValueMap<String, String> params) {
        KomgaPageableDto<KomgaBookDto> result = komgaService.searchBooks(
                KomgaFilter.fromParams(params), sortOf(params), getUserId(), page, size, unpaged);
        return writeJson(result);
    }

    @Operation(summary = "List books (POST with search condition)",
            description = "Same body as the series search, the title condition targets the book title.")
    @PostMapping("/v1/books/list")
    public ResponseEntity<String> getAllBooksPost(
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all books without paging") @RequestParam(defaultValue = "false") boolean unpaged,
            @RequestParam MultiValueMap<String, String> params,
            @Parameter(description = "Book search criteria") @RequestBody(required = false) JsonNode searchCriteria) {
        KomgaFilter filter = KomgaFilter.fromBody(KomgaFilter.fromParams(params).libraryIds(), searchCriteria);
        return writeJson(komgaService.searchBooks(filter, sortOf(params), getUserId(), page, size, unpaged));
    }

    @Operation(summary = "List books to continue reading", description = "Not implemented yet: always empty.")
    @GetMapping("/v1/books/ondeck")
    public ResponseEntity<String> getOnDeckBooks() {
        return writeJson(komgaService.getEmptyPage());
    }

    @Operation(summary = "List reading lists of a book", description = "Reading lists are not implemented yet: always empty.")
    @GetMapping("/v1/books/{bookId}/readlists")
    public ResponseEntity<String> getBookReadlists(
            @Parameter(description = "Book ID") @PathVariable Long bookId) {
        return writeJson(List.of());
    }

    @Operation(summary = "Get book details")
    @GetMapping("/v1/books/{bookId}")
    public ResponseEntity<String> getBook(
            @Parameter(description = "Book ID") @PathVariable Long bookId) {
        return writeJson(komgaService.getBookById(bookId));
    }

    @Operation(summary = "Get book pages metadata")
    @GetMapping("/v1/books/{bookId}/pages")
    public ResponseEntity<String> getBookPages(
            @Parameter(description = "Book ID") @PathVariable Long bookId) {
        return writeJson(komgaService.getBookPages(bookId));
    }

    @Operation(summary = "Get book page image")
    @GetMapping("/v1/books/{bookId}/pages/{pageNumber}")
    public ResponseEntity<Resource> getBookPage(
            @Parameter(description = "Book ID") @PathVariable Long bookId,
            @Parameter(description = "Page number") @PathVariable Integer pageNumber,
            @Parameter(description = "Convert image format (e.g., 'png')") @RequestParam(required = false) String convert) {
        validateBookContentAccess(bookId);

        try {
            boolean convertToPng = "png".equalsIgnoreCase(convert);
            Resource pageImage = komgaService.getBookPageImage(bookId, pageNumber, convertToPng);
            // Note: When not converting, we assume JPEG as most CBZ files contain JPEG images,
            // but the actual format may vary (PNG, WebP, etc.)
            String contentType = convertToPng ? "image/png" : "image/jpeg";
            return ResponseEntity.ok()
                    .header("Content-Type", contentType)
                    .body(pageImage);
        } catch (Exception e) {
            log.error("Failed to get page {} from book {}", pageNumber, bookId, e);
            return ResponseEntity.notFound().build();
        }
    }

    @Operation(summary = "Download book file")
    @GetMapping("/v1/books/{bookId}/file")
    public ResponseEntity<StreamingResponseBody> downloadBook(
            @Parameter(description = "Book ID") @PathVariable Long bookId) {
        validateBookContentAccess(bookId);

        return bookService.downloadBook(bookId);
    }

    @Operation(summary = "Get book thumbnail")
    @GetMapping("/v1/books/{bookId}/thumbnail")
    public ResponseEntity<Resource> getBookThumbnail(
            @Parameter(description = "Book ID") @PathVariable Long bookId) {
        validateBookContentAccess(bookId);

        Resource coverImage = bookService.getBookThumbnail(bookId);
        if (coverImage == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok()
                .header("Content-Type", "image/jpeg")
                .body(coverImage);
    }

    // ==================== Users ====================
    
    @Operation(summary = "Get current user details")
    @GetMapping("/v2/users/me")
    public ResponseEntity<String> getCurrentUser(
            Authentication authentication,
            @Parameter(description = "Set a remember-me cookie") @RequestParam(name = "remember-me", defaultValue = "false") boolean rememberMe,
            HttpServletRequest request,
            HttpServletResponse response) {
        if (authentication == null || authentication.getName() == null) {
            return ResponseEntity.status(401).build();
        }
        
        String username = authentication.getName();
        var opdsUser = opdsUserV2Service.findByUsername(username);
        
        if (opdsUser == null) {
            return ResponseEntity.notFound().build();
        }

        // a cookie only renews with a fresh login, otherwise it could be extended forever
        if (rememberMe && !(authentication instanceof RememberMeAuthenticationToken)) {
            komgaRememberMeServices.loginSuccess(request, response, authentication);
        }

        return writeJson(komgaMapper.toKomgaUserDto(opdsUser));
    }
    
    // ==================== Collections ====================
    
    @Operation(summary = "List collections")
    @GetMapping("/v1/collections")
    public ResponseEntity<String> getCollections(
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all collections without paging") @RequestParam(defaultValue = "false") boolean unpaged) {
        return writeJson(komgaService.getCollections(page, size, unpaged));
    }

    // ==================== Readlists ====================

    @Operation(summary = "List reading lists", description = "Reading lists are not implemented yet: always empty.")
    @GetMapping("/v1/readlists")
    public ResponseEntity<String> getReadlists() {
        return writeJson(komgaService.getEmptyPage());
    }

    // ==================== Genres, tags, publishers, authors ====================

    @Operation(summary = "List genres")
    @GetMapping("/v1/genres")
    public ResponseEntity<String> getGenres(
            @Parameter(description = "Library ID filter") @RequestParam(name = "library_id", required = false) List<Long> libraryIds,
            @Parameter(description = "Collection ID filter") @RequestParam(name = "collection_id", required = false) String collectionId) {
        return writeJson(komgaService.getGenres(orEmpty(libraryIds), collectionId, getUserId()));
    }

    @Operation(summary = "List tags")
    @GetMapping({"/v1/tags", "/v1/tags/series"})
    public ResponseEntity<String> getTags(
            @Parameter(description = "Library ID filter") @RequestParam(name = "library_id", required = false) List<Long> libraryIds,
            @Parameter(description = "Collection ID filter") @RequestParam(name = "collection_id", required = false) String collectionId) {
        return writeJson(komgaService.getTags(orEmpty(libraryIds), collectionId, getUserId()));
    }

    @Operation(summary = "List publishers")
    @GetMapping("/v1/publishers")
    public ResponseEntity<String> getPublishers(
            @Parameter(description = "Library ID filter") @RequestParam(name = "library_id", required = false) List<Long> libraryIds,
            @Parameter(description = "Collection ID filter") @RequestParam(name = "collection_id", required = false) String collectionId) {
        return writeJson(komgaService.getPublishers(orEmpty(libraryIds), collectionId, getUserId()));
    }

    @Operation(summary = "List authors", description = "Unpaged by default, as in Komga v1.")
    @GetMapping("/v1/authors")
    public ResponseEntity<String> getAuthorsV1(
            @Parameter(description = "Search query") @RequestParam(required = false) String search,
            @Parameter(description = "Author role filter") @RequestParam(required = false) String role,
            @Parameter(description = "Library ID filter") @RequestParam(name = "library_id", required = false) List<Long> libraryIds,
            @Parameter(description = "Collection ID filter") @RequestParam(name = "collection_id", required = false) String collectionId,
            @Parameter(description = "Series ID filter") @RequestParam(name = "series_id", required = false) String seriesId,
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all authors without paging") @RequestParam(defaultValue = "true") boolean unpaged) {
        KomgaPageableDto<KomgaAuthorDto> result = komgaService.getAuthors(
                search, role, orEmpty(libraryIds), collectionId, seriesId, getUserId(), page, size, unpaged);
        // Komga v1 returns a bare list when unpaged
        return writeJson(unpaged ? result.getContent() : result);
    }

    @Operation(summary = "List authors (v2)", description = "Always returns a page.")
    @GetMapping("/v2/authors")
    public ResponseEntity<String> getAuthorsV2(
            @Parameter(description = "Search query") @RequestParam(required = false) String search,
            @Parameter(description = "Author role filter") @RequestParam(required = false) String role,
            @Parameter(description = "Library ID filter") @RequestParam(name = "library_id", required = false) List<Long> libraryIds,
            @Parameter(description = "Collection ID filter") @RequestParam(name = "collection_id", required = false) String collectionId,
            @Parameter(description = "Series ID filter") @RequestParam(name = "series_id", required = false) String seriesId,
            @Parameter(description = "Page number") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Page size") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "Return all authors without paging") @RequestParam(defaultValue = "false") boolean unpaged) {
        return writeJson(komgaService.getAuthors(
                search, role, orEmpty(libraryIds), collectionId, seriesId, getUserId(), page, size, unpaged));
    }

    @Operation(summary = "Unimplemented Komga API Endpoints")
    @ApiResponse(responseCode = "501", description = "Not Implemented")
    @RequestMapping(
            value={
                    "/v1/series/genres",
                    "/v1/books/*/manifest",
            },
            method = {RequestMethod.GET, RequestMethod.POST, RequestMethod.PUT, RequestMethod.DELETE, RequestMethod.PATCH}
    )
    public ResponseEntity<ErrorResponse> notImplemented() {
        return ResponseEntity
                .status(HttpStatus.NOT_IMPLEMENTED)
                .body(
                        new ErrorResponse(
                            HttpStatus.NOT_IMPLEMENTED.value(),
                            "Not Implemented"
                        )
                );
    }

    @Operation(summary = "Catch-all for Komga API", description = "Catch-all endpoint for unhandled Komga API requests.")
    @ApiResponse(responseCode = "404", description = "Not Found")
    @RequestMapping(value = "/**", method = {RequestMethod.GET, RequestMethod.POST, RequestMethod.PUT, RequestMethod.DELETE, RequestMethod.PATCH})
    public ResponseEntity<?> catchAll() {
        return ResponseEntity
                .status(HttpStatus.NOT_FOUND)
                .body(
                        new ErrorResponse(
                                HttpStatus.NOT_FOUND.value(),
                                "Not Found"
                        )
                );
    }
}