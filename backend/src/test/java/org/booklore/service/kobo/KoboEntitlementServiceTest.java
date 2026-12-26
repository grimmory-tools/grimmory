package org.booklore.service.kobo;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.MagicShelf;
import org.booklore.model.dto.Shelf;
import org.booklore.model.dto.settings.AppSettings;
import org.booklore.model.dto.kobo.KoboBookMetadata;
import org.booklore.model.dto.kobo.KoboTag;
import org.booklore.model.dto.kobo.KoboTagWrapper;
import org.booklore.model.dto.settings.KoboSettings;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.ShelfEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.KoboBookFormat;
import org.booklore.service.MagicShelfService;
import org.booklore.service.ShelfService;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.mapper.KoboReadingStateMapper;
import org.booklore.model.dto.KoboSyncSettings;
import org.booklore.model.dto.kobo.*;
import org.booklore.model.entity.KoboReadingStateEntity;
import org.booklore.model.entity.UserBookFileProgressEntity;
import org.booklore.model.entity.UserBookProgressEntity;
import org.booklore.model.enums.KoboReadStatus;
import org.booklore.model.enums.ReadStatus;
import org.booklore.repository.KoboReadingStateRepository;
import org.booklore.repository.UserBookFileProgressRepository;
import org.booklore.repository.UserBookProgressRepository;
import org.booklore.service.opds.MagicShelfBookService;
import org.booklore.util.kobo.KoboUrlBuilder;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class KoboEntitlementServiceTest {

    @Mock
    private KoboUrlBuilder koboUrlBuilder;

    @Mock
    private KoboBookService koboBookService;

    @Mock
    private AppSettingService appSettingService;

    @Mock
    private AuthenticationService authenticationService;

    @Mock
    private ShelfService shelfService;

    @Mock
    private MagicShelfService magicShelfService;

    @Mock
    private MagicShelfBookService magicShelfBookService;

    @Mock
    private UserBookProgressRepository progressRepository;

    @Mock
    private UserBookFileProgressRepository fileProgressRepository;

    @Mock
    private KoboReadingStateRepository readingStateRepository;

    @Mock
    private KoboReadingStateMapper readingStateMapper;

    @Mock
    private KoboReadingStateBuilder readingStateBuilder;

    @Mock
    private KoboSettingsService koboSettingsService;

    @Mock
    private KoboSpanMapService koboSpanMapService;

    @InjectMocks
    private KoboEntitlementService koboEntitlementService;

    private BookLoreUser user;

    @BeforeEach
    void setUp() {
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();
        user = BookLoreUser.builder().id(1L).permissions(permissions).build();
        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(koboSpanMapService.getValidMaps(anyMap())).thenReturn(Map.of());
        when(progressRepository.findByUserIdAndBookIdForKoboSync(anyLong(), anyLong()))
                .thenAnswer(invocation -> progressRepository.findByUserIdAndBookId(
                        invocation.getArgument(0),
                        invocation.getArgument(1)));
    }

    @Test
    void getMetadataForBook_shouldReturnNullWhenNoBook() {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        String token = "test-token";

        BookEntity cbxBook = createCbxBookEntity(bookId);
        when(koboBookService.getBook(user, bookId)).thenReturn(Optional.empty());
        when(koboUrlBuilder.downloadUrl(token, bookId))
                .thenReturn("http://test.com/download/" + bookId);
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNull(result);
    }

    @Test
    void mapToKoboMetadata_cbxBookWithConversionEnabled_shouldReturnEpubFormat() {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        BookEntity cbxBook = createCbxBookEntity(bookId);
        String token = "test-token";

        when(koboBookService.getBook(user, bookId)).thenReturn(Optional.of(cbxBook));
        when(koboUrlBuilder.downloadUrl(token, cbxBook.getId()))
                .thenReturn("http://test.com/download/" + cbxBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertEquals(1, result.getDownloadUrls().size());
        assertEquals(KoboBookFormat.EPUB3.toString(), result.getDownloadUrls().getFirst().getFormat());
    }

    @Test
    void mapToKoboMetadata_epubBookShouldReturnKepubFormatEvenWhenToggleIsOff() {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        BookEntity epubBook = createEpubBookEntity(bookId);
        String token = "test-token";

        when(koboBookService.getBook(user, bookId)).thenReturn(Optional.of(epubBook));
        when(koboUrlBuilder.downloadUrl(token, epubBook.getId()))
                .thenReturn("http://test.com/download/" + epubBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertEquals(1, result.getDownloadUrls().size());
        assertEquals(KoboBookFormat.KEPUB.toString(), result.getDownloadUrls().getFirst().getFormat());
    }

    @Test
    void mapToKoboMetadata_subtitleNull() {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        BookEntity epubBook = createEpubBookEntity(bookId);
        epubBook.getMetadata().setSubtitle(null);
        String token = "test-token";

        when(koboBookService.getBook(user, bookId)).thenReturn(Optional.of(epubBook));
        when(koboUrlBuilder.downloadUrl(token, epubBook.getId()))
                .thenReturn("http://test.com/download/" + epubBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertNull(result.getSubtitle());
    }

    @Test
    void mapToKoboMetadata_shouldIncludeSubtitleWhenNotNull() {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        String subtitle = "A test subtitle";
        BookEntity epubBook = createEpubBookEntity(bookId);
        epubBook.getMetadata().setSubtitle(subtitle);
        String token = "test-token";

        when(koboBookService.getBook(user, bookId)).thenReturn(Optional.of(epubBook));
        when(koboUrlBuilder.downloadUrl(token, epubBook.getId()))
                .thenReturn("http://test.com/download/" + epubBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertEquals(subtitle, result.getSubtitle());
    }

    @ParameterizedTest
    @CsvSource({
            "1.4, 1.4, 1.4",
            "5.1, 5.1, 5.1",
            "5.2, 5.2, 5.2",
            "5.3, 5.3, 5.3",
            "1.0, 1, 1.0",
            "10.0, 10, 10.0",
            "0.0, 0, 0.0",
            "2.25, 2.25, 2.25"
    })
    void mapToKoboMetadata_shouldPreserveSeriesNumberPrecision(
            float seriesNumber,
            String expectedNumber,
            double expectedNumberFloat
    ) {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        String token = "test-token";
        BookEntity epubBook = createEpubBookEntity(bookId);
        epubBook.getMetadata().setSeriesName("The Expanse");
        epubBook.getMetadata().setSeriesNumber(seriesNumber);

        when(bookQueryService.findAllWithMetadataByIds(Set.of(bookId)))
                .thenReturn(List.of(epubBook));
        when(koboCompatibilityService.isBookSupportedForKobo(epubBook))
                .thenReturn(true);
        when(koboUrlBuilder.downloadUrl(token, epubBook.getId()))
                .thenReturn("http://test.com/download/" + epubBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());
        when(bookAccessService.isAccessible(user, epubBook)).thenReturn(true);

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertNotNull(result.getSeries());
        assertEquals("The Expanse", result.getSeries().getName());
        assertEquals(expectedNumber, result.getSeries().getNumber());
        assertEquals(expectedNumberFloat, result.getSeries().getNumberFloat());

        ObjectMapper objectMapper = JsonMapper.shared();
        String json = objectMapper.writeValueAsString(result.getSeries());
        Map<?, ?> serialized = objectMapper.readValue(json, Map.class);
        assertEquals(expectedNumber, serialized.get("Number"));
        assertEquals(expectedNumberFloat, serialized.get("NumberFloat"));
    }

    @Test
    void mapToKoboMetadata_shouldDefaultSeriesNumberToOneWhenNull() {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        String token = "test-token";
        BookEntity epubBook = createEpubBookEntity(bookId);
        epubBook.getMetadata().setSeriesName("Dune");
        epubBook.getMetadata().setSeriesNumber(null);

        when(bookQueryService.findAllWithMetadataByIds(Set.of(bookId)))
                .thenReturn(List.of(epubBook));
        when(koboCompatibilityService.isBookSupportedForKobo(epubBook))
                .thenReturn(true);
        when(koboUrlBuilder.downloadUrl(token, epubBook.getId()))
                .thenReturn("http://test.com/download/" + epubBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());
        when(bookAccessService.isAccessible(user, epubBook)).thenReturn(true);

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertNotNull(result.getSeries());
        assertEquals("1", result.getSeries().getNumber());
        assertEquals(1.0, result.getSeries().getNumberFloat());
    }

    @ParameterizedTest
    @ValueSource(floats = {Float.NaN, Float.POSITIVE_INFINITY, Float.NEGATIVE_INFINITY})
    void mapToKoboMetadata_shouldDefaultSeriesNumberToOneWhenNonFinite(float nonFiniteSeriesNumber) {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        String token = "test-token";
        BookEntity epubBook = createEpubBookEntity(bookId);
        epubBook.getMetadata().setSeriesName("Dune");
        epubBook.getMetadata().setSeriesNumber(nonFiniteSeriesNumber);

        when(bookQueryService.findAllWithMetadataByIds(Set.of(bookId)))
                .thenReturn(List.of(epubBook));
        when(koboCompatibilityService.isBookSupportedForKobo(epubBook))
                .thenReturn(true);
        when(koboUrlBuilder.downloadUrl(token, epubBook.getId()))
                .thenReturn("http://test.com/download/" + epubBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());
        when(bookAccessService.isAccessible(user, epubBook)).thenReturn(true);

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertNotNull(result.getSeries());
        assertEquals("1", result.getSeries().getNumber());
        assertEquals(1.0, result.getSeries().getNumberFloat());
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "\t"})
    void mapToKoboMetadata_shouldReturnEmptySeriesWhenSeriesNameMissingOrBlank(String seriesName) {
        BookLoreUser user = BookLoreUser.builder().build();
        long bookId = 1L;
        String token = "test-token";
        BookEntity epubBook = createEpubBookEntity(bookId);
        epubBook.getMetadata().setSeriesName(seriesName);
        epubBook.getMetadata().setSeriesNumber(1.4f);

        when(bookQueryService.findAllWithMetadataByIds(Set.of(bookId)))
                .thenReturn(List.of(epubBook));
        when(koboCompatibilityService.isBookSupportedForKobo(epubBook))
                .thenReturn(true);
        when(koboUrlBuilder.downloadUrl(token, epubBook.getId()))
                .thenReturn("http://test.com/download/" + epubBook.getId());
        when(appSettingService.getAppSettings())
                .thenReturn(createAppSettingsWithKoboSettings());
        when(bookAccessService.isAccessible(user, epubBook)).thenReturn(true);

        KoboBookMetadata result = koboEntitlementService.getMetadataForBook(user, bookId, token);

        assertNotNull(result);
        assertNotNull(result.getSeries());
        assertEquals("", result.getSeries().getId());
        assertEquals("", result.getSeries().getName());
        assertEquals("", result.getSeries().getNumber());
        assertEquals(0.0, result.getSeries().getNumberFloat());
    }

    private BookEntity createCbxBookEntity(Long id) {
        BookEntity book = new BookEntity();
        book.setId(id);

        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBook(book);
        primaryFile.setBookType(BookFileType.CBX);
        primaryFile.setFileSizeKb(1024L);
        book.setBookFiles(Set.of(primaryFile));

        BookMetadataEntity metadata = new BookMetadataEntity();
        metadata.setTitle("Test CBX Book");
        metadata.setDescription("A test CBX comic book");
        metadata.setBookId(id);
        book.setMetadata(metadata);

        return book;
    }

    private AppSettings createAppSettingsWithKoboSettings() {
        var appSettings = new AppSettings();
        KoboSettings koboSettings = KoboSettings.builder()
                .convertCbxToEpub(true)
                .conversionLimitInMbForCbx(50)
                .conversionLimitInMb(50)
                .build();
        appSettings.setKoboSettings(koboSettings);
        return appSettings;
    }

    private BookEntity createEpubBookEntity(Long id) {
        return createEpubBookEntity(id, Set.of());
    }

    private BookEntity createEpubBookEntity(Long id, Set<Long> shelfIds) {
        BookEntity book = new BookEntity();
        book.setShelves(
                shelfIds
                        .stream()
                        .map(shelfId -> ShelfEntity.builder().id(shelfId).build())
                        .collect(Collectors.toSet())
        );
        book.setId(id);
        book.setBookFiles(new HashSet<>());

        BookFileEntity bookFile = BookFileEntity.builder()
                .book(book)
                .fileName("test-book-" + id + ".epub")
                .fileSubPath("")
                .isBookFormat(true)
                .bookType(BookFileType.EPUB)
                .fileSizeKb(1024L)
                .build();
        book.getBookFiles().add(bookFile);

        BookMetadataEntity metadata = new BookMetadataEntity();
        metadata.setTitle("Test EPUB Book " + id);
        metadata.setDescription("A test EPUB book");
        metadata.setBookId(id);
        book.setMetadata(metadata);

        return book;
    }

    private MagicShelf createMagicShelf(Long id, String name) {
        var shelf = new MagicShelf();
        shelf.setId(id);
        shelf.setName(name);
        return shelf;
    }

    @Nested
    @DisplayName("Generate Tags")
    class GenerateTags {
        @Test
        void shouldReturnTagsForShelvesAndMagicShelves() {
            BookEntity book1 = createEpubBookEntity(1L, Set.of(100L, 101L));
            BookEntity book2 = createEpubBookEntity(2L, Set.of(100L));

            Shelf koboShelf = Shelf.builder().id(100L).name("Example 1").build();
            Shelf userShelf = Shelf.builder().id(101L).name("Example 2").build();

            MagicShelf magicShelf = createMagicShelf(201L, "Example 3");

            when(koboBookService.getBooks(user)).thenReturn(List.of(book1, book2));
            when(shelfService.getUserKoboShelf()).thenReturn(koboShelf);
            when(shelfService.getShelves()).thenReturn(List.of(koboShelf, userShelf));
            when(magicShelfService.getUserShelves()).thenReturn(List.of(magicShelf));
            when(magicShelfBookService.getBookIdsByMagicShelfId(eq(user.getId()), eq(201L), anyInt()))
                    .thenReturn(List.of(2L));

            List<KoboTagWrapper> tags = koboEntitlementService.generateTags();

            System.out.println(tags);

            assertEquals(2, tags.size());

            // Verify shelf tag
            KoboTagWrapper shelfTag = tags.stream()
                    .filter(t -> t.getChangedTag() != null && t.getChangedTag().getTag().getId().equals("BL-S-101"))
                    .findFirst()
                    .orElseThrow();
            assertEquals("Example 2", shelfTag.getChangedTag().getTag().getName());
            assertEquals("UserTag", shelfTag.getChangedTag().getTag().getType());
            assertEquals(1, shelfTag.getChangedTag().getTag().getItems().size());
            assertEquals("1", shelfTag.getChangedTag().getTag().getItems().getFirst().getRevisionId());

            // Verify magic shelf tag
            KoboTagWrapper magicShelfTag = tags.stream()
                    .filter(t -> t.getChangedTag() != null && t.getChangedTag().getTag().getId().equals("BL-MS-201"))
                    .findFirst()
                    .orElseThrow();
            assertEquals("Example 3", magicShelfTag.getChangedTag().getTag().getName());
            assertEquals(1, magicShelfTag.getChangedTag().getTag().getItems().size());
        }

        @Test
        void shouldExcludeKoboShelfFromTags() {
            BookEntity book1 = createEpubBookEntity(1L, Set.of(100L));
            Shelf koboShelf = Shelf.builder().id(100L).build();

            when(koboBookService.getBooks(user)).thenReturn(List.of(book1));
            when(shelfService.getUserKoboShelf()).thenReturn(koboShelf);
            when(shelfService.getShelves()).thenReturn(List.of(koboShelf));
            when(magicShelfService.getUserShelves()).thenReturn(List.of());

            List<KoboTagWrapper> tags = koboEntitlementService.generateTags();

            assertTrue(tags.isEmpty());
        }

        @Test
        void shouldReturnDeletedTagWhenNoMatchingBooks() {
            BookEntity book1 = createEpubBookEntity(1L, Set.of(100L));
            BookEntity book2 = createEpubBookEntity(2L, Set.of(101L));

            // Kobo shelf only has book1
            Shelf koboShelf = Shelf.builder().id(100L).build();
            // User shelf only has book2, which is not in Kobo shelf
            Shelf userShelf = Shelf.builder().id(101L).build();

            when(authenticationService.getAuthenticatedUser()).thenReturn(user);
            when(koboBookService.getBooks(user)).thenReturn(List.of(book1));
            when(shelfService.getUserKoboShelf()).thenReturn(koboShelf);
            when(shelfService.getShelves()).thenReturn(List.of(koboShelf, userShelf));
            when(magicShelfService.getUserShelves()).thenReturn(List.of());

            List<KoboTagWrapper> tags = koboEntitlementService.generateTags();

            System.out.println(tags);

            assertEquals(1, tags.size());

            // Should be a deleted tag since book2 is not in Kobo shelf
            KoboTagWrapper deletedTag = tags.getFirst();
            assertNotNull(deletedTag.getDeletedTag());
            assertNull(deletedTag.getChangedTag());
            assertEquals("BL-S-101", deletedTag.getDeletedTag().getTag().getId());
        }

        @Test
        void shouldSetCorrectTagItemType() {
            BookEntity book1 = createEpubBookEntity(1L, Set.of(100L, 101L));
            Shelf koboShelf = Shelf.builder().id(100L).build();
            Shelf userShelf = Shelf.builder().id(101L).build();

            when(authenticationService.getAuthenticatedUser()).thenReturn(user);
            when(koboBookService.getBooks(user)).thenReturn(List.of(book1));
            when(shelfService.getUserKoboShelf()).thenReturn(koboShelf);
            when(shelfService.getShelves()).thenReturn(List.of(koboShelf, userShelf));
            when(magicShelfService.getUserShelves()).thenReturn(List.of());

            List<KoboTagWrapper> tags = koboEntitlementService.generateTags();

            assertEquals(1, tags.size());

            KoboTag.KoboTagItem item = tags.getFirst().getChangedTag().getTag().getItems().getFirst();
            assertEquals("ProductRevisionTagItem", item.getType());
        }

        @Test
        void shouldHandleEmptyShelvesAndMagicShelves() {
            BookEntity book1 = createEpubBookEntity(1L, Set.of(100L));
            Shelf koboShelf = Shelf.builder().id(100L).build();

            when(authenticationService.getAuthenticatedUser()).thenReturn(user);
            when(koboBookService.getBooks(user)).thenReturn(List.of(book1));
            when(shelfService.getUserKoboShelf()).thenReturn(koboShelf);
            when(shelfService.getShelves()).thenReturn(List.of(koboShelf));
            when(magicShelfService.getUserShelves()).thenReturn(List.of());

            List<KoboTagWrapper> tags = koboEntitlementService.generateTags();

            assertTrue(tags.isEmpty());
        }

        @Test
        void shouldIncludeMultipleBooksInSingleTag() {
            BookEntity book1 = createEpubBookEntity(1L, Set.of(100L, 101L));
            BookEntity book2 = createEpubBookEntity(2L, Set.of(100L, 101L));
            BookEntity book3 = createEpubBookEntity(3L, Set.of(100L, 101L));

            Shelf koboShelf = Shelf.builder().id(100L).build();
            Shelf userShelf = Shelf.builder().id(101L).build();

            when(koboBookService.getBooks(user)).thenReturn(List.of(book1, book2, book3));
            when(authenticationService.getAuthenticatedUser()).thenReturn(user);
            when(shelfService.getUserKoboShelf()).thenReturn(koboShelf);
            when(shelfService.getShelves()).thenReturn(List.of(koboShelf, userShelf));
            when(magicShelfService.getUserShelves()).thenReturn(List.of());

            List<KoboTagWrapper> tags = koboEntitlementService.generateTags();

            assertEquals(1, tags.size());

            KoboTag tag = tags.getFirst().getChangedTag().getTag();
            assertEquals(3, tag.getItems().size());

            Set<String> revisionIds = new HashSet<>();
            tag.getItems().forEach(item -> revisionIds.add(item.getRevisionId()));
            assertTrue(revisionIds.contains("1"));
            assertTrue(revisionIds.contains("2"));
            assertTrue(revisionIds.contains("3"));
        }
    }

    @Nested
    @DisplayName("Generate New Entitlements")
    class GenerateNewEntitlements {

        @Test
        @DisplayName("Should generate new entitlements for supported books")
        void generateNewEntitlements_supportedBooks() {
            BookEntity book = createEpubBookEntity(1L);
            book.setAddedOn(Instant.parse("2025-01-01T00:00:00Z"));

            when(koboBookService.getBooks(user, Set.of(1L))).thenReturn(List.of(book));
            when(koboUrlBuilder.downloadUrl("token1", 1L)).thenReturn("http://test.com/download/1");
            when(appSettingService.getAppSettings()).thenReturn(createAppSettingsWithKoboSettings());
            when(authenticationService.getAuthenticatedUser()).thenReturn(user);
            when(progressRepository.findByUserIdAndBookId(any(), eq(1L))).thenReturn(Optional.empty());
            when(readingStateRepository.findByEntitlementIdAndUserId(anyString(), any())).thenReturn(Optional.empty());
            when(readingStateRepository.findFirstByEntitlementIdAndUserIdIsNullOrderByPriorityTimestampDescLastModifiedStringDescIdDesc(anyString()))
                    .thenReturn(Optional.empty());

            KoboSyncSettings settings = new KoboSyncSettings();
            when(koboSettingsService.getCurrentUserSettings()).thenReturn(settings);
            when(readingStateBuilder.buildEmptyBookmark(any(OffsetDateTime.class)))
                    .thenReturn(KoboReadingState.CurrentBookmark.builder().build());

            List<NewEntitlement> result = koboEntitlementService.generateNewEntitlements(Set.of(1L), "token1");

            assertEquals(1, result.size());
            assertNotNull(result.getFirst().getNewEntitlement());
            assertNotNull(result.getFirst().getNewEntitlement().getBookMetadata());
            assertEquals("Test EPUB Book 1", result.getFirst().getNewEntitlement().getBookMetadata().getTitle());
        }

        @Test
        @DisplayName("Should prefer href-only web reader bookmark over existing state when two-way sync is on")
        void generateNewEntitlements_prefersHrefOnlyWebReaderBookmark() {
            BookEntity book = createEpubBookEntity(1L);
            book.setAddedOn(Instant.parse("2025-01-01T00:00:00Z"));
            book.getPrimaryBookFile().setId(10L);

            UserBookProgressEntity progress = new UserBookProgressEntity();
            progress.setBook(book);
            progress.setEpubProgressHref("OPS/chapter3.xhtml");
            progress.setEpubProgressPercent(54.6f);

            KoboReadingState.CurrentBookmark existingBookmark = KoboReadingState.CurrentBookmark.builder()
                    .progressPercent(12)
                    .build();
            KoboReadingState existingState = KoboReadingState.builder()
                    .entitlementId("1")
                    .currentBookmark(existingBookmark)
                    .build();
            KoboReadingStateEntity existingEntity = new KoboReadingStateEntity();

            KoboReadingState.CurrentBookmark webReaderBookmark = KoboReadingState.CurrentBookmark.builder()
                    .progressPercent(55)
                    .build();

            KoboSyncSettings settings = new KoboSyncSettings();

            when(koboBookService.getBooks(user, Set.of(1L))).thenReturn(List.of(book));
            when(koboUrlBuilder.downloadUrl("token1", 1L)).thenReturn("http://test.com/download/1");
            when(appSettingService.getAppSettings()).thenReturn(createAppSettingsWithKoboSettings());
            when(koboSettingsService.getCurrentUserSettings()).thenReturn(settings);
            when(progressRepository.findByUserIdAndBookId(user.getId(), 1L)).thenReturn(Optional.of(progress));
            when(fileProgressRepository.findByUserIdAndBookFileId(user.getId(), 10L)).thenReturn(Optional.empty());
            when(readingStateRepository.findByEntitlementIdAndUserId("1", user.getId()))
                    .thenReturn(Optional.of(existingEntity));
            when(readingStateMapper.toDto(existingEntity)).thenReturn(existingState);
            when(readingStateBuilder.shouldUseWebReaderProgress(progress)).thenReturn(true);
            when(readingStateBuilder.buildBookmarkFromProgress(eq(progress), isNull(), any(OffsetDateTime.class)))
                    .thenReturn(webReaderBookmark);
            when(readingStateBuilder.buildStatusInfoFromProgress(eq(progress), anyString()))
                    .thenReturn(KoboReadingState.StatusInfo.builder()
                            .status(KoboReadStatus.READING)
                            .timesStartedReading(1)
                            .build());

            List<NewEntitlement> result = koboEntitlementService.generateNewEntitlements(Set.of(1L), "token1");

            assertEquals(1, result.size());
            assertEquals(55, result.getFirst().getNewEntitlement().getReadingState().getCurrentBookmark().getProgressPercent());
            verify(readingStateBuilder).buildBookmarkFromProgress(eq(progress), isNull(), any(OffsetDateTime.class));
        }

        @Test
        @DisplayName("Should keep stored Kobo bookmark when mirrored EPUB progress is not newer")
        void generateNewEntitlements_preservesStoredKoboBookmarkWhenKoboIsFreshest() {
            BookEntity book = createEpubBookEntity(1L);
            book.setAddedOn(Instant.parse("2025-01-01T00:00:00Z"));
            book.getPrimaryBookFile().setId(10L);

            UserBookProgressEntity progress = new UserBookProgressEntity();
            progress.setBook(book);
            progress.setKoboProgressPercent(55f);
            progress.setKoboLocation("kobo.12.18");
            progress.setKoboLocationType("KoboSpan");
            progress.setKoboLocationSource("OPS/chapter3.xhtml");
            progress.setKoboProgressReceivedTime(Instant.parse("2025-06-15T12:00:00Z"));
            progress.setEpubProgressPercent(55f);
            progress.setLastReadTime(Instant.parse("2025-06-15T12:00:00Z"));
            progress.setReadStatus(ReadStatus.READING);

            KoboReadingState.CurrentBookmark existingBookmark = KoboReadingState.CurrentBookmark.builder()
                    .progressPercent(55)
                    .contentSourceProgressPercent(23)
                    .location(KoboReadingState.CurrentBookmark.Location.builder()
                            .value("kobo.12.18")
                            .type("KoboSpan")
                            .source("OPS/chapter3.xhtml")
                            .build())
                    .lastModified("2025-06-15T12:00:00Z")
                    .build();
            KoboReadingState existingState = KoboReadingState.builder()
                    .entitlementId("1")
                    .currentBookmark(existingBookmark)
                    .build();
            KoboReadingStateEntity existingEntity = new KoboReadingStateEntity();

            KoboSyncSettings settings = new KoboSyncSettings();

            when(koboBookService.getBooks(user, Set.of(1L))).thenReturn(List.of(book));
            when(koboUrlBuilder.downloadUrl("token1", 1L)).thenReturn("http://test.com/download/1");
            when(appSettingService.getAppSettings()).thenReturn(createAppSettingsWithKoboSettings());
            when(koboSettingsService.getCurrentUserSettings()).thenReturn(settings);
            when(progressRepository.findByUserIdAndBookId(user.getId(), 1L)).thenReturn(Optional.of(progress));
            when(fileProgressRepository.findByUserIdAndBookFileId(user.getId(), 10L)).thenReturn(Optional.empty());
            when(readingStateRepository.findByEntitlementIdAndUserId("1", user.getId()))
                    .thenReturn(Optional.of(existingEntity));
            when(readingStateMapper.toDto(existingEntity)).thenReturn(existingState);
            when(readingStateBuilder.shouldUseWebReaderProgress(progress)).thenReturn(false);
            when(readingStateBuilder.buildStatusInfoFromProgress(eq(progress), anyString()))
                    .thenReturn(KoboReadingState.StatusInfo.builder()
                            .status(KoboReadStatus.READING)
                            .timesStartedReading(1)
                            .build());

            List<NewEntitlement> result = koboEntitlementService.generateNewEntitlements(Set.of(1L), "token1");

            assertEquals(1, result.size());
            KoboReadingState.CurrentBookmark bookmark = result.getFirst().getNewEntitlement().getReadingState().getCurrentBookmark();
            assertEquals(55, bookmark.getProgressPercent());
            assertEquals(23, bookmark.getContentSourceProgressPercent());
            assertNotNull(bookmark.getLocation());
            assertEquals("kobo.12.18", bookmark.getLocation().getValue());
            assertEquals("OPS/chapter3.xhtml", bookmark.getLocation().getSource());
            verify(readingStateBuilder).shouldUseWebReaderProgress(progress);
            verify(readingStateBuilder, never()).buildBookmarkFromProgress(eq(progress), isNull(), any(OffsetDateTime.class));
        }

        @Test
        @DisplayName("Should handle empty book IDs")
        void generateNewEntitlements_emptyIds() {
            when(koboBookService.getBooks(user, Set.of())).thenReturn(List.of());

            List<NewEntitlement> result = koboEntitlementService.generateNewEntitlements(Set.of(), "token1");

            assertTrue(result.isEmpty());
        }
    }

    @Nested
    @DisplayName("Generate Removed Entitlements")
    class GenerateRemovedEntitlements {

        @Test
        @DisplayName("Should generate removed entitlements with minimal metadata")
        void generateRemovedEntitlements_basic() {
            var result = koboEntitlementService.generateRemovedEntitlements(Set.of(1L));

            assertEquals(1, result.size());
            ChangedEntitlement changed = result.getFirst();
            assertTrue(changed.getChangedEntitlement().getBookEntitlement().getRemoved());
            assertEquals("1", changed.getChangedEntitlement().getBookEntitlement().getId());

            verify(koboBookService, never()).getBooks(any());
            verify(koboBookService, never()).getBooks(any(), any());
        }

        @Test
        @DisplayName("Should generate empty list for empty set of books.")
        void generateChangedEntitlements_empty() {
            when(appSettingService.getAppSettings()).thenReturn(createAppSettingsWithKoboSettings());

            var result = koboEntitlementService.generateRemovedEntitlements(Set.of());

            assertEquals(0, result.size());
            verify(koboBookService, never()).getBooks(any());
            verify(koboBookService, never()).getBooks(any(), any());
        }
    }

    @Nested
    @DisplayName("Generate Changed Entitlements")
    class GenerateChangedEntitlements {

        @Test
        @DisplayName("Should generate changed product metadata for EPUB books")
        void generateChangedEntitlements_changed() {
            BookEntity book = createEpubBookEntity(1L);

            when(koboBookService.getBooks(user, Set.of(1L))).thenReturn(List.of(book));
            when(koboUrlBuilder.downloadUrl("token1", 1L)).thenReturn("http://test.com/download/1");
            when(appSettingService.getAppSettings()).thenReturn(createAppSettingsWithKoboSettings());

            var result = koboEntitlementService.generateChangedEntitlements(Set.of(1L), "token1");

            assertEquals(1, result.size());
            ChangedProductMetadata changed = result.getFirst();
            assertEquals("1", changed.getChangedProductMetadata().getBookEntitlement().getId());
        }

        @Test
        @DisplayName("Should generate partial changed product metadata for EPUB books")
        void generateChangedEntitlements_partial() {
            BookEntity book = createEpubBookEntity(1L);

            when(koboBookService.getBooks(user, Set.of(1L, 2L))).thenReturn(List.of(book));
            when(koboUrlBuilder.downloadUrl("token1", 1L)).thenReturn("http://test.com/download/1");
            when(appSettingService.getAppSettings()).thenReturn(createAppSettingsWithKoboSettings());

            var result = koboEntitlementService.generateChangedEntitlements(Set.of(1L, 2L), "token1");

            assertEquals(1, result.size());
            ChangedProductMetadata changed = result.getFirst();
            assertEquals("1", changed.getChangedProductMetadata().getBookEntitlement().getId());
        }

        @Test
        @DisplayName("Should generate empty list for empty result set of books")
        void generateChangedEntitlements_empty() {
            when(koboBookService.getBooks(user, Set.of())).thenReturn(List.of());
            when(appSettingService.getAppSettings()).thenReturn(createAppSettingsWithKoboSettings());

            var result = koboEntitlementService.generateChangedEntitlements(Set.of(), "token1");

            assertEquals(0, result.size());
        }
    }

    @Nested
    @DisplayName("Generate Changed Reading States")
    class GenerateChangedReadingStates {

        @Test
        @DisplayName("Should generate changed reading states from progress entries")
        void generateChangedReadingStates_fromProgress() {
            BookEntity book = new BookEntity();
            book.setId(1L);
            BookFileEntity primaryFile = new BookFileEntity();
            primaryFile.setId(10L);
            primaryFile.setBook(book);
            primaryFile.setBookType(BookFileType.EPUB);
            book.setBookFiles(Set.of(primaryFile));

            UserBookProgressEntity progress = new UserBookProgressEntity();
            progress.setBook(book);
            progress.setKoboProgressPercent(50f);
            progress.setReadStatus(ReadStatus.READING);

            KoboSyncSettings settings = new KoboSyncSettings();
            when(koboSettingsService.getCurrentUserSettings()).thenReturn(settings);

            UserBookFileProgressEntity fileProgress = new UserBookFileProgressEntity();
            fileProgress.setBookFile(primaryFile);
            fileProgress.setContentSourceProgressPercent(20f);
            when(fileProgressRepository.findByUserIdAndBookFileIdIn(eq(1L), any())).thenReturn(List.of(fileProgress));

            KoboReadingState.CurrentBookmark bookmark = KoboReadingState.CurrentBookmark.builder()
                    .progressPercent(50)
                    .contentSourceProgressPercent(20)
                    .build();
            when(readingStateBuilder.buildBookmarkFromProgress(eq(progress), eq(fileProgress), any(OffsetDateTime.class), anyMap()))
                    .thenReturn(bookmark);
            when(readingStateBuilder.buildStatusInfoFromProgress(eq(progress), anyString()))
                    .thenReturn(KoboReadingState.StatusInfo.builder()
                            .status(KoboReadStatus.READING)
                            .timesStartedReading(1)
                            .build());

            List<ChangedReadingState> result = koboEntitlementService.generateChangedReadingStates(List.of(progress));

            assertEquals(1, result.size());
            assertNotNull(result.getFirst().getChangedReadingState());
            KoboReadingState state = result.getFirst().getChangedReadingState().getReadingState();
            assertEquals("1", state.getEntitlementId());
            assertNotNull(state.getCurrentBookmark());
            assertEquals(20, state.getCurrentBookmark().getContentSourceProgressPercent());
            assertNotNull(state.getStatusInfo());
        }

        @Test
        @DisplayName("Should use synced EPUB file progress when book has multiple files")
        void generateChangedReadingStates_usesSyncedEpubFileProgress() {
            BookEntity book = new BookEntity();
            book.setId(1L);

            BookFileEntity primaryEpub = new BookFileEntity();
            primaryEpub.setId(10L);
            primaryEpub.setBook(book);
            primaryEpub.setBookType(BookFileType.EPUB);

            BookFileEntity alternateAudiobook = new BookFileEntity();
            alternateAudiobook.setId(20L);
            alternateAudiobook.setBook(book);
            alternateAudiobook.setBookType(BookFileType.AUDIOBOOK);

            book.setBookFiles(Set.of(primaryEpub, alternateAudiobook));

            UserBookProgressEntity progress = new UserBookProgressEntity();
            progress.setBook(book);
            progress.setEpubProgressPercent(70f);
            progress.setReadStatus(ReadStatus.READING);

            KoboSyncSettings settings = new KoboSyncSettings();
            when(koboSettingsService.getCurrentUserSettings()).thenReturn(settings);

            UserBookFileProgressEntity epubFileProgress = new UserBookFileProgressEntity();
            epubFileProgress.setBookFile(primaryEpub);
            epubFileProgress.setContentSourceProgressPercent(21f);

            UserBookFileProgressEntity audiobookProgress = new UserBookFileProgressEntity();
            audiobookProgress.setBookFile(alternateAudiobook);
            audiobookProgress.setContentSourceProgressPercent(99f);

            when(fileProgressRepository.findByUserIdAndBookFileIdIn(eq(1L), any()))
                    .thenReturn(List.of(epubFileProgress, audiobookProgress));

            KoboReadingState.CurrentBookmark bookmark = KoboReadingState.CurrentBookmark.builder()
                    .progressPercent(70)
                    .contentSourceProgressPercent(21)
                    .build();
            when(readingStateBuilder.buildBookmarkFromProgress(eq(progress), eq(epubFileProgress), any(OffsetDateTime.class), anyMap()))
                    .thenReturn(bookmark);
            when(readingStateBuilder.buildStatusInfoFromProgress(eq(progress), anyString()))
                    .thenReturn(KoboReadingState.StatusInfo.builder()
                            .status(KoboReadStatus.READING)
                            .timesStartedReading(1)
                            .build());

            List<ChangedReadingState> result = koboEntitlementService.generateChangedReadingStates(List.of(progress));

            assertEquals(1, result.size());
            assertEquals(21, result.getFirst().getChangedReadingState().getReadingState()
                    .getCurrentBookmark().getContentSourceProgressPercent());
            verify(readingStateBuilder).buildBookmarkFromProgress(eq(progress), eq(epubFileProgress), any(OffsetDateTime.class), anyMap());
        }

        @Test
        @DisplayName("Should use empty bookmark when no progress data exists")
        void generateChangedReadingStates_emptyBookmark() {
            BookEntity book = new BookEntity();
            book.setId(1L);

            UserBookProgressEntity progress = new UserBookProgressEntity();
            progress.setBook(book);
            progress.setReadStatus(ReadStatus.UNREAD);

            KoboSyncSettings settings = new KoboSyncSettings();
            when(koboSettingsService.getCurrentUserSettings()).thenReturn(settings);

            KoboReadingState.CurrentBookmark emptyBookmark = KoboReadingState.CurrentBookmark.builder().build();
            when(readingStateBuilder.buildEmptyBookmark(any(OffsetDateTime.class))).thenReturn(emptyBookmark);
            when(readingStateBuilder.buildStatusInfoFromProgress(eq(progress), anyString()))
                    .thenReturn(KoboReadingState.StatusInfo.builder()
                            .status(KoboReadStatus.READY_TO_READ)
                            .timesStartedReading(0)
                            .build());

            List<ChangedReadingState> result = koboEntitlementService.generateChangedReadingStates(List.of(progress));

            assertEquals(1, result.size());
        }

        @Test
        @DisplayName("Should include epub progress in bookmark")
        void generateChangedReadingStates_twoWaySync() {
            BookEntity book = new BookEntity();
            book.setId(1L);

            UserBookProgressEntity progress = new UserBookProgressEntity();
            progress.setBook(book);
            progress.setEpubProgressPercent(70f);
            progress.setReadStatus(ReadStatus.READING);

            KoboSyncSettings settings = new KoboSyncSettings();
            when(koboSettingsService.getCurrentUserSettings()).thenReturn(settings);

            KoboReadingState.CurrentBookmark bookmark = KoboReadingState.CurrentBookmark.builder()
                    .progressPercent(70)
                    .build();
            when(readingStateBuilder.buildBookmarkFromProgress(eq(progress), isNull(), any(OffsetDateTime.class), anyMap()))
                    .thenReturn(bookmark);
            when(readingStateBuilder.buildStatusInfoFromProgress(eq(progress), anyString()))
                    .thenReturn(KoboReadingState.StatusInfo.builder()
                            .status(KoboReadStatus.READING)
                            .timesStartedReading(1)
                            .build());

            List<ChangedReadingState> result = koboEntitlementService.generateChangedReadingStates(List.of(progress));

            assertEquals(1, result.size());
            assertEquals(70, result.getFirst().getChangedReadingState().getReadingState()
                    .getCurrentBookmark().getProgressPercent());
        }
    }
}
