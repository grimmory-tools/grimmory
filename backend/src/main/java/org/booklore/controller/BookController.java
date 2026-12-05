package org.booklore.controller;

import org.booklore.browse.BrowsePage;
import org.booklore.config.security.annotation.CheckBookAccess;
import org.booklore.exception.ApiError;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookViewerSettings;
import org.booklore.model.dto.request.AttachBookFileRequest;
import org.booklore.model.dto.request.BulkCbrConversionRequest;
import org.booklore.model.dto.request.CreatePhysicalBookRequest;
import org.booklore.model.dto.request.DuplicateDetectionRequest;
import org.booklore.model.dto.request.PersonalRatingUpdateRequest;
import org.booklore.model.dto.request.ReadProgressRequest;
import org.booklore.model.dto.request.ReadStatusUpdateRequest;
import org.booklore.model.dto.request.ShelvesAssignmentRequest;
import org.booklore.model.dto.response.AttachBookFileResponse;
import org.booklore.model.dto.response.BookDeletionResponse;
import org.booklore.model.dto.response.BulkCbrConversionResponse;
import org.booklore.model.dto.response.BookStatusUpdateResponse;
import org.booklore.model.dto.response.DuplicateGroup;
import org.booklore.model.dto.response.PersonalRatingUpdateResponse;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.enums.ResetProgressType;
import org.booklore.service.book.BookFileAttachmentService;
import org.booklore.service.book.CbrConversionService;
import org.booklore.service.book.BookService;
import org.booklore.service.book.BookUpdateService;
import org.booklore.service.book.DuplicateDetectionService;
import org.booklore.service.book.PhysicalBookService;
import org.booklore.service.browse.BookSeriesCollapsePageFetcher;
import org.booklore.service.browse.BrowseService;
import org.booklore.model.dto.browse.FacetGroupsResponse;
import org.booklore.service.metadata.BookMetadataService;
import org.booklore.service.progress.ReadingProgressService;
import org.booklore.service.recommender.BookRecommendationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Set;
import java.io.IOException;

@Tag(name = "Books", description = "Endpoints for managing books, their metadata, progress, and recommendations")
@RequestMapping("/api/v1/books")
@Validated
@RestController
@AllArgsConstructor
public class BookController {

    private final BookService bookService;
    private final BrowseService<BookEntity, Book> bookBrowse;
    private final BookSeriesCollapsePageFetcher bookSeriesCollapsePageFetcher;
    private final BookUpdateService bookUpdateService;
    private final BookRecommendationService bookRecommendationService;
    private final BookFileAttachmentService bookFileAttachmentService;
    private final BookMetadataService bookMetadataService;
    private final ReadingProgressService readingProgressService;
    private final PhysicalBookService physicalBookService;
    private final DuplicateDetectionService duplicateDetectionService;
    private final CbrConversionService cbrConversionService;

    @Operation(summary = "Get all books", description = "Retrieve a list of all books. Optionally include descriptions.")
    @ApiResponse(responseCode = "200", description = "List of books returned successfully")
    @GetMapping
    public ResponseEntity<List<Book>> getBooks(
            @Parameter(description = "Include book descriptions in the response")
            @RequestParam(required = false, defaultValue = "false") boolean withDescription,
            @Parameter(description = "Remove other metadata fields from the response")
            @RequestParam(required = false, defaultValue = "true") boolean stripForListView) {
        return ResponseEntity.ok(bookService.getBookDTOs(withDescription, stripForListView));
    }

    @Operation(summary = "Get books (paginated)", description = "Retrieve a page of books. Supports cursor pagination plus sort, facet, and query parameters; with none of these the legacy page/size behavior is preserved.")
    @ApiResponse(responseCode = "200", description = "Page of books returned successfully")
    @GetMapping("/page")
    public ResponseEntity<BrowsePage<Book>> getBooksPaged(
            @Parameter(hidden = true) Pageable pageable,
            @Parameter(description = "Comma-separated sort keys; prefix a key with '-' for descending (e.g. seriesName,-seriesNumber)")
            @RequestParam(required = false) String sort,
            @Parameter(description = "Facet selection in key:value form; repeatable, with '+' to require or '-' to exclude a value (e.g. genre:Horror, +tag:Dragons, -genre:Romance)")
            @RequestParam(required = false) List<String> facet,
            @Parameter(hidden = true)
            @RequestParam(name = "facet_logic", required = false) String facetLogic,
            @Parameter(description = "Free-text search across title, series, author, genre, tag, ISBN, and ASIN")
            @RequestParam(required = false) String query,
            @Parameter(description = "Opaque pagination cursor from a prior response's links")
            @RequestParam(required = false) String cursor,
            @Parameter(description = "Collapse books in the same series into one item per series")
            @RequestParam(name = "collapse_series", defaultValue = "false") boolean collapseSeries) {
        boolean browseMode = sort != null || facet != null || facetLogic != null || query != null || cursor != null || collapseSeries;
        if (browseMode) {
            return ResponseEntity.ok(collapseSeries
                    ? bookBrowse.browse(sort, facet, facetLogic, query, cursor, pageable, bookSeriesCollapsePageFetcher, "collapse_series=true")
                    : bookBrowse.browse(sort, facet, facetLogic, query, cursor, pageable));
        }
        return ResponseEntity.ok(bookBrowse.wrapLegacy(bookService.getBookDTOsPaged(pageable), pageable));
    }

    @Operation(summary = "Get book facets", description = "Every facet for the current user, without its values, scoped by the same facet and query parameters as the page endpoint, plus the sort options. Each facet's hasItems says whether any matching book has a value for it. Load a facet's values from /facets/{facetName}.")
    @ApiResponse(responseCode = "200", description = "Facet groups returned successfully")
    @GetMapping("/facets")
    public ResponseEntity<FacetGroupsResponse> getBookFacets(
            @Parameter(description = "Facet selection in key:value form; repeatable, with '+' to require or '-' to exclude a value")
            @RequestParam(required = false) List<String> facet,
            @Parameter(hidden = true)
            @RequestParam(name = "facet_logic", required = false) String facetLogic,
            @Parameter(description = "Free-text search applied to the counts")
            @RequestParam(required = false) String query) {
        return ResponseEntity.ok(bookBrowse.getFacets(facet, facetLogic, query));
    }

    @Operation(summary = "Get one book facet", description = "Values and counts for a single facet, scoped by the same facet and query parameters as the page endpoint. When counting a facet, its own unprefixed values are not applied; its '+' and '-' values are.")
    @ApiResponse(responseCode = "200", description = "Facet values returned successfully")
    @GetMapping("/facets/{facetName}")
    public ResponseEntity<FacetGroupsResponse> getBookFacet(
            @Parameter(description = "Facet name (for example author, genre, page_count, or goodreads_rating)")
            @PathVariable String facetName,
            @Parameter(hidden = true) Pageable pageable,
            @Parameter(description = "Facet selection in key:value form; repeatable, with '+' to require or '-' to exclude a value")
            @RequestParam(required = false) List<String> facet,
            @Parameter(hidden = true)
            @RequestParam(name = "facet_logic", required = false) String facetLogic,
            @Parameter(description = "Free-text search applied to the counts")
            @RequestParam(required = false) String query,
            @Parameter(description = "Case-insensitive text the values must contain; author, genre, tag, mood, series, publisher, language, narrator, and comic facets only")
            @RequestParam(required = false) String search) {
        return ResponseEntity.ok(bookBrowse.getFacet(facetName, facet, facetLogic, query, search, pageable));
    }

    @Operation(summary = "Get matching book ids", description = "Returns every book id matching the given sort, facet, and query parameters, in sort order. For select-all over the current filters.")
    @ApiResponse(responseCode = "200", description = "Matching book ids returned successfully")
    @GetMapping("/ids")
    public ResponseEntity<List<Long>> getBookIds(
            @Parameter(description = "Comma-separated sort keys; prefix a key with '-' for descending")
            @RequestParam(required = false) String sort,
            @Parameter(description = "Facet selection in key:value form; repeatable, with '+' to require or '-' to exclude a value")
            @RequestParam(required = false) List<String> facet,
            @Parameter(hidden = true)
            @RequestParam(name = "facet_logic", required = false) String facetLogic,
            @Parameter(description = "Free-text search")
            @RequestParam(required = false) String query) {
        return ResponseEntity.ok(bookBrowse.findAllIds(sort, facet, facetLogic, query));
    }

    @Operation(summary = "Get books by IDs", description = "Retrieve books for the given IDs, returned in request order. Applies the same visibility rules as the browse endpoints; IDs that are not found or not visible to the caller are simply omitted from the response.")
    @ApiResponse(responseCode = "200", description = "Books returned successfully")
    @GetMapping("/batch")
    public ResponseEntity<List<Book>> getBooksBatch(
            @Parameter(description = "Comma-separated book IDs to retrieve, in the desired order (max 500)")
            @RequestParam @Size(max = 500, message = "A maximum of 500 IDs can be requested at once") List<Long> ids) {
        return ResponseEntity.ok(bookBrowse.findByIds(ids));
    }

    @Operation(summary = "Get a book by ID", description = "Retrieve details of a specific book by its ID.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Book details returned successfully"),
            @ApiResponse(responseCode = "404", description = "Book not found")
    })
    @GetMapping("/{bookId}")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<Book> getBook(
            @Parameter(description = "ID of the book to retrieve") @PathVariable long bookId,
            @Parameter(description = "Include book description in the response") @RequestParam(required = false, defaultValue = "false") boolean withDescription) {
        return ResponseEntity.ok(bookService.getBook(bookId, withDescription));
    }

    @Operation(summary = "Create a physical book", description = "Create a physical book without digital files. Requires library management permission or admin.")
    @ApiResponses({
            @ApiResponse(responseCode = "201", description = "Physical book created successfully"),
            @ApiResponse(responseCode = "400", description = "Invalid request"),
            @ApiResponse(responseCode = "403", description = "Forbidden"),
            @ApiResponse(responseCode = "404", description = "Library not found"),
            @ApiResponse(responseCode = "409", description = "A book with this ISBN is already in the library")
    })
    @PostMapping("/physical")
    @PreAuthorize("@securityUtil.canManageLibrary() or @securityUtil.isAdmin()")
    public ResponseEntity<Book> createPhysicalBook(
            @Parameter(description = "Physical book creation request") @RequestBody @Valid CreatePhysicalBookRequest request) {
        return ResponseEntity.status(201).body(physicalBookService.createPhysicalBook(request));
    }

    @Operation(summary = "Delete books", description = "Delete one or more books by their IDs. Requires admin or delete permission.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Books deleted successfully"),
            @ApiResponse(responseCode = "403", description = "Forbidden")
    })
    @PreAuthorize("@securityUtil.canDeleteBook() or @securityUtil.isAdmin()")
    @DeleteMapping
    public ResponseEntity<BookDeletionResponse> deleteBooks(
            @Parameter(description = "Set of book IDs to delete") @RequestParam Set<Long> ids) {
        return bookService.deleteBooks(ids);
    }

    @Operation(summary = "Get ComicInfo metadata", description = "Retrieve ComicInfo metadata for a specific book.")
    @ApiResponse(responseCode = "200", description = "ComicInfo metadata returned successfully")
    @GetMapping("/{bookId}/cbx/metadata/comicinfo")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<?> getComicInfoMetadata(
            @Parameter(description = "ID of the book") @PathVariable long bookId) {
        return ResponseEntity.ok(bookMetadataService.getComicInfoMetadata(bookId));
    }

    @Operation(summary = "Get file metadata", description = "Extract embedded metadata from the book file.")
    @ApiResponse(responseCode = "200", description = "File metadata returned successfully")
    @GetMapping("/{bookId}/file-metadata")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<?> getFileMetadata(
            @Parameter(description = "ID of the book") @PathVariable long bookId) {
        return ResponseEntity.ok(bookMetadataService.getFileMetadata(bookId));
    }

    @Operation(summary = "Get book content", description = "Retrieve the binary content of a book for reading. Supports HTTP Range requests for partial content streaming.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Full book content returned"),
            @ApiResponse(responseCode = "206", description = "Partial content returned for Range request")
    })
    @GetMapping("/{bookId}/content")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<Resource> getBookContent(
            @Parameter(description = "ID of the book") @PathVariable long bookId,
            @Parameter(description = "Optional book type for alternative format (e.g., EPUB, PDF, MOBI)") @RequestParam(required = false) String bookType
            ) {
        return bookService.getBookContent(bookId, bookType);
    }

    @Operation(summary = "Replace book content", description = "Overwrite the primary PDF file for a book with the uploaded content. Used by the document viewer to persist annotation changes.")
    @ApiResponses({
            @ApiResponse(responseCode = "204", description = "Book content replaced successfully"),
            @ApiResponse(responseCode = "404", description = "Book not found")
    })
    @PutMapping("/{bookId}/content")
    @PreAuthorize("@securityUtil.canEditMetadata() or @securityUtil.isAdmin()")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<Void> replaceBookContent(
            @Parameter(description = "ID of the book") @PathVariable long bookId,
            @Parameter(description = "Optional book type for alternative format") @RequestParam(required = false) String bookType,
            HttpServletRequest request) throws IOException {
        bookService.replaceBookContent(bookId, bookType, request.getInputStream());
        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Download book", description = "Download the book file. Requires download permission or admin.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Book downloaded successfully"),
            @ApiResponse(responseCode = "403", description = "Forbidden")
    })
    @GetMapping("/{bookId}/download")
    @PreAuthorize("@securityUtil.canDownload() or @securityUtil.isAdmin()")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<StreamingResponseBody> downloadBook(@Parameter(description = "ID of the book to download") @PathVariable("bookId") Long bookId) {
        return bookService.downloadBook(bookId);
    }

    @Operation(summary = "Download all book files", description = "Download all files for a book as a ZIP archive. For single-file books, downloads the file directly. Requires download permission or admin.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Files downloaded successfully"),
            @ApiResponse(responseCode = "403", description = "Forbidden"),
            @ApiResponse(responseCode = "404", description = "Book not found")
    })
    @GetMapping("/{bookId}/download-all")
    @PreAuthorize("@securityUtil.canDownload() or @securityUtil.isAdmin()")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<StreamingResponseBody> downloadAllBookFiles(
            @Parameter(description = "ID of the book") @PathVariable("bookId") Long bookId) {
        return bookService.downloadAllBookFiles(bookId);
    }

    @Operation(summary = "Get viewer settings", description = "Retrieve viewer settings for a specific book file.")
    @ApiResponse(responseCode = "200", description = "Viewer settings returned successfully")
    @GetMapping("/{bookId}/viewer-setting")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<BookViewerSettings> getBookViewerSettings(
            @Parameter(description = "ID of the book") @PathVariable long bookId,
            @Parameter(description = "ID of the book file") @RequestParam long bookFileId) {
        return ResponseEntity.ok(bookService.getBookViewerSetting(bookId, bookFileId));
    }

    @Operation(summary = "Update viewer settings", description = "Update viewer settings for a specific book.")
    @ApiResponse(responseCode = "204", description = "Viewer settings updated successfully")
    @PutMapping("/{bookId}/viewer-setting")
    @CheckBookAccess(bookIdParam = "bookId")
    public ResponseEntity<Void> updateBookViewerSettings(
            @Parameter(description = "Viewer settings to update") @RequestBody @Valid BookViewerSettings bookViewerSettings,
            @Parameter(description = "ID of the book") @PathVariable long bookId) {
        bookService.updateBookViewerSetting(bookId, bookViewerSettings);
        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Assign books to shelves", description = "Assign or unassign books to/from shelves.")
    @ApiResponse(responseCode = "200", description = "Books assigned/unassigned to shelves successfully")
    @PostMapping("/shelves")
    public ResponseEntity<List<Book>> addBookToShelf(
            @Parameter(description = "Shelves assignment request") @RequestBody @Valid ShelvesAssignmentRequest request) {
        return ResponseEntity.ok(bookService.assignShelvesToBooks(request.getBookIds(), request.getShelvesToAssign(), request.getShelvesToUnassign()));
    }

    @Operation(summary = "Convert selected CBR archives to CBZ")
    @PostMapping("/bulk-convert-cbr-to-cbz")
    @PreAuthorize("@securityUtil.canMoveOrganizeFiles() or @securityUtil.isAdmin()")
    public ResponseEntity<BulkCbrConversionResponse> convertCbrToCbz(@RequestBody @Valid BulkCbrConversionRequest request) {
        return ResponseEntity.ok(cbrConversionService.convert(request));
    }

    @Operation(summary = "Update read progress", description = "Update the read progress for a book.")
    @ApiResponse(responseCode = "204", description = "Read progress updated successfully")
    @PostMapping("/progress")
    public ResponseEntity<Void> addBookToProgress(
            @Parameter(description = "Read progress request") @RequestBody @Valid ReadProgressRequest request) {
        bookService.updateReadProgress(request);
        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Get book recommendations", description = "Get recommended books based on a specific book.")
    @ApiResponse(responseCode = "200", description = "Recommendations returned successfully")
    @GetMapping("/{id}/recommendations")
    @CheckBookAccess(bookIdParam = "id")
    public ResponseEntity<List<Book>> getRecommendations(
            @Parameter(description = "ID of the book for recommendations") @PathVariable Long id,
            @Parameter(description = "Maximum number of recommendations to return (max 25)") @RequestParam(defaultValue = "25") @Max(25) @Min(1) int limit) {
        return ResponseEntity.ok(bookRecommendationService.getRecommendations(id, limit));
    }

    @Operation(summary = "Update read status", description = "Update the read status for one or more books.")
    @ApiResponse(responseCode = "200", description = "Read status updated successfully")
    @PostMapping("/status")
    public List<BookStatusUpdateResponse> updateReadStatus(@RequestBody @Valid ReadStatusUpdateRequest request) {
        return bookService.updateReadStatus(request.getBookIds(), request.getStatus());
    }

    @Operation(summary = "Reset reading progress", description = "Reset the reading progress for one or more books.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Progress reset successfully"),
            @ApiResponse(responseCode = "400", description = "No book IDs provided")
    })
    @PostMapping("/reset-progress")
    public ResponseEntity<List<BookStatusUpdateResponse>> resetProgress(
            @Parameter(description = "List of book IDs to reset progress for") @RequestBody @Size(max = 500) List<Long> bookIds,
            @Parameter(description = "Type of progress reset") @RequestParam ResetProgressType type) {
        if (bookIds == null || bookIds.isEmpty()) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("No book IDs provided");
        }
        return ResponseEntity.ok(readingProgressService.resetProgress(bookIds, type));
    }

    @Operation(summary = "Update personal rating", description = "Update the personal rating for one or more books.")
    @ApiResponse(responseCode = "200", description = "Personal rating updated successfully")
    @PutMapping("/personal-rating")
    public ResponseEntity<List<PersonalRatingUpdateResponse>> updatePersonalRating(
            @Parameter(description = "Personal rating update request") @RequestBody @Valid PersonalRatingUpdateRequest request) {
        return ResponseEntity.ok(bookUpdateService.updatePersonalRating(request.ids(), request.rating()));
    }

    @Operation(summary = "Reset personal rating", description = "Reset the personal rating for one or more books.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Personal rating reset successfully"),
            @ApiResponse(responseCode = "400", description = "No book IDs provided")
    })
    @PostMapping("/reset-personal-rating")
    public ResponseEntity<List<PersonalRatingUpdateResponse>> resetPersonalRating(
            @Parameter(description = "List of book IDs to reset personal rating for") @RequestBody @Size(max = 500) List<Long> bookIds) {
        if (bookIds == null || bookIds.isEmpty()) {
            throw ApiError.GENERIC_BAD_REQUEST.createException("No book IDs provided");
        }
        List<PersonalRatingUpdateResponse> updatedBooks = bookUpdateService.resetPersonalRating(bookIds);
        return ResponseEntity.ok(updatedBooks);
    }

    @Operation(summary = "Find duplicate books", description = "Detect potential duplicate books in a library using configurable matching strategies.")
    @ApiResponse(responseCode = "200", description = "Duplicate groups returned successfully")
    @PostMapping("/duplicates")
    @PreAuthorize("@securityUtil.canManageLibrary() or @securityUtil.isAdmin()")
    public ResponseEntity<List<DuplicateGroup>> findDuplicates(
            @Parameter(description = "Duplicate detection configuration") @RequestBody @Valid DuplicateDetectionRequest request) {
        return ResponseEntity.ok(duplicateDetectionService.findDuplicates(request));
    }

    @Operation(summary = "Toggle physical book flag", description = "Mark or unmark a book as a physical book.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Physical flag updated successfully"),
            @ApiResponse(responseCode = "404", description = "Book not found")
    })
    @PatchMapping("/{bookId}/physical")
    @CheckBookAccess(bookIdParam = "bookId")
    @PreAuthorize("@securityUtil.canManageLibrary() or @securityUtil.isAdmin()")
    public ResponseEntity<Book> togglePhysicalFlag(
            @Parameter(description = "ID of the book") @PathVariable long bookId,
            @Parameter(description = "Whether the book is physical") @RequestParam boolean physical) {
        return ResponseEntity.ok(physicalBookService.togglePhysicalFlag(bookId, physical));
    }

    @Operation(summary = "Attach book files", description = "Attach book files from single-file source books to a target book as alternative formats.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Book files attached successfully"),
            @ApiResponse(responseCode = "400", description = "Invalid request - books must be in same library, sources must have exactly one file each"),
            @ApiResponse(responseCode = "403", description = "Forbidden - requires library management permission"),
            @ApiResponse(responseCode = "404", description = "Book not found")
    })
    @PostMapping("/{targetBookId}/attach-file")
    @PreAuthorize("@securityUtil.canManageLibrary() or @securityUtil.isAdmin()")
    public ResponseEntity<AttachBookFileResponse> attachBookFiles(
            @Parameter(description = "ID of the target book to attach the files to") @PathVariable Long targetBookId,
            @Parameter(description = "Request containing source book IDs and delete option") @RequestBody @Valid AttachBookFileRequest request) {
        return ResponseEntity.ok(bookFileAttachmentService.attachBookFiles(targetBookId, request.getSourceBookIds(), request.isMoveFiles()));
    }
}
