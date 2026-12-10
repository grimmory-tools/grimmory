package org.booklore.service.komga;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.booklore.BookloreApplication;
import org.booklore.exception.APIException;
import org.booklore.mapper.komga.KomgaMapper;
import org.booklore.model.dto.komga.KomgaAuthorDto;
import org.booklore.model.dto.komga.KomgaBookDto;
import org.booklore.model.dto.komga.KomgaPageableDto;
import org.booklore.model.dto.komga.KomgaSeriesDto;
import org.booklore.model.entity.*;
import org.booklore.model.enums.BookFileType;
import org.booklore.service.task.TaskCronService;
import org.booklore.test.DatabaseTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.util.FileSystemUtils;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

/**
 * Runs the Komga search, sort and filter endpoints' service layer against a real MariaDB database.
 * <p>
 * Dataset (L1 = library 1, L2 = library 2):
 * <pre>
 * Alpha #1  L1  Fantasy  tag cozy  Pub A  Ann   day 0
 * Alpha #2  L1  Fantasy            Pub A  Ann   day 1
 * Beta      L1  SciFi              Pub B  Bob   day 2
 * Loose     L1  SciFi  (no series)                day 3
 * Gamma     L2  Fantasy                  Cat    day 4
 * </pre>
 */
@DatabaseTest
@SpringBootTest(classes = {BookloreApplication.class})
@Transactional
@TestPropertySource(properties = {
        "app.path-config=build/tmp/test-config",
        "spring.main.allow-bean-definition-overriding=true",
        "spring.task.scheduling.enabled=false",
        "app.task.scan-library-cron=*/1 * * * * *",
        "app.task.process-bookdrop-cron=*/1 * * * * *",
        "app.features.oidc-enabled=false",
        "spring.jpa.properties.hibernate.connection.provider_disables_autocommit=false",
        "spring.jpa.properties.hibernate.enable_lazy_load_no_trans=false"
})
@Import(KomgaSearchDataJpaTest.TestConfig.class)
class KomgaSearchDataJpaTest {

    private static final Path BOOKDROP = temporaryDirectory();
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Instant DAY_0 = Instant.parse("2026-01-01T00:00:00Z");

    /**
     * The bookdrop folder is watched by the application, so every context gets a folder of its own.
     */
    @DynamicPropertySource
    static void bookdropFolder(DynamicPropertyRegistry registry) {
        registry.add("app.bookdrop-folder", BOOKDROP::toString);
    }

    private static Path temporaryDirectory() {
        try {
            Path directory = Files.createTempDirectory("komga-bookdrop");
            Runtime.getRuntime().addShutdownHook(new Thread(() -> FileSystemUtils.deleteRecursively(directory.toFile())));
            return directory;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Autowired
    private KomgaService komgaService;

    @Autowired
    private KomgaMapper komgaMapper;

    @PersistenceContext
    private EntityManager entityManager;

    private LibraryEntity library1;
    private LibraryEntity library2;

    @TestConfiguration
    public static class TestConfig {
        @Bean
        @Primary
        public TaskCronService taskCronService() {
            return mock(TaskCronService.class);
        }
    }

    @BeforeEach
    void setUp() {
        library1 = persistLibrary("L1");
        library2 = persistLibrary("L2");

        CategoryEntity fantasy = persist(CategoryEntity.builder().name("Fantasy").build());
        CategoryEntity scifi = persist(CategoryEntity.builder().name("SciFi").build());
        TagEntity cozy = persist(TagEntity.builder().name("cozy").build());
        AuthorEntity ann = persist(AuthorEntity.builder().name("Ann").build());
        AuthorEntity bob = persist(AuthorEntity.builder().name("Bob").build());
        AuthorEntity cat = persist(AuthorEntity.builder().name("Cat").build());

        persistBook(library1, 0, "Alpha 1", "Alpha", 1f, "Pub A", fantasy, cozy, ann);
        persistBook(library1, 1, "Alpha 2", "Alpha", 2f, "Pub A", fantasy, null, ann);
        persistBook(library1, 2, "Beta 1", "Beta", 1f, "Pub B", scifi, null, bob);
        persistBook(library1, 3, "Loose", null, null, null, scifi, null, null);
        persistBook(library2, 4, "Gamma 1", "Gamma", 1f, null, fantasy, null, cat);

        entityManager.flush();
        entityManager.clear();
    }

    // ==================== series ====================

    @Test
    void searchSeries_withoutFilter_listsEverySeriesByName() {
        assertThat(seriesNames(komgaService.searchSeries(KomgaFilter.NONE, List.of(), null, 0, 20, false)))
                .containsExactly("Alpha", "Beta", "Gamma", "Unknown Series");
    }

    @Test
    void searchSeries_filtersByGenre() {
        KomgaFilter filter = filter("genre", "SciFi");

        KomgaPageableDto<KomgaSeriesDto> result = komgaService.searchSeries(filter, List.of(), null, 0, 20, false);

        assertThat(seriesNames(result)).containsExactly("Beta", "Unknown Series");
        assertThat(result.getTotalElements()).isEqualTo(2);
    }

    @Test
    void searchSeries_filtersBySearchTermOnSeriesNameAndAuthor() {
        assertThat(seriesNames(komgaService.searchSeries(filter("search", "alp"), List.of(), null, 0, 20, false)))
                .containsExactly("Alpha");
        assertThat(seriesNames(komgaService.searchSeries(filter("search", "bob"), List.of(), null, 0, 20, false)))
                .containsExactly("Beta");
    }

    @Test
    void searchSeries_filtersByLibrary() {
        KomgaFilter filter = filter("library_id", String.valueOf(library2.getId()));

        assertThat(seriesNames(komgaService.searchSeries(filter, List.of(), null, 0, 20, false)))
                .containsExactly("Gamma");
    }

    @Test
    void searchSeries_filtersByTagPublisherAndAuthor() {
        assertThat(seriesNames(komgaService.searchSeries(filter("tag", "cozy"), List.of(), null, 0, 20, false)))
                .containsExactly("Alpha");
        assertThat(seriesNames(komgaService.searchSeries(filter("publisher", "Pub B"), List.of(), null, 0, 20, false)))
                .containsExactly("Beta");
        assertThat(seriesNames(komgaService.searchSeries(filter("author", "Cat,writer"), List.of(), null, 0, 20, false)))
                .containsExactly("Gamma");
    }

    @Test
    void searchSeries_sortsByCreatedDateDescending() {
        List<KomgaFilter.Sort> sorts = KomgaFilter.Sort.parse(List.of("createdDate,desc"));

        assertThat(seriesNames(komgaService.searchSeries(KomgaFilter.NONE, sorts, null, 0, 20, false)))
                .containsExactly("Gamma", "Unknown Series", "Beta", "Alpha");
    }

    @Test
    void searchSeries_sortsByNameDescending() {
        List<KomgaFilter.Sort> sorts = KomgaFilter.Sort.parse(List.of("metadata.titleSort,desc"));

        assertThat(seriesNames(komgaService.searchSeries(KomgaFilter.NONE, sorts, null, 0, 20, false)))
                .containsExactly("Unknown Series", "Gamma", "Beta", "Alpha");
    }

    @Test
    void searchSeries_paginatesFilteredResults() {
        KomgaFilter filter = filter("genre", "Fantasy");

        KomgaPageableDto<KomgaSeriesDto> secondPage = komgaService.searchSeries(filter, List.of(), null, 1, 1, false);

        assertThat(secondPage.getTotalElements()).isEqualTo(2);
        assertThat(secondPage.getTotalPages()).isEqualTo(2);
        assertThat(secondPage.getLast()).isTrue();
        assertThat(seriesNames(secondPage)).containsExactly("Gamma");
    }

    @Test
    void searchSeries_appliesAllOfAndAnyOfConditions() throws Exception {
        KomgaFilter allOf = body("""
                {"condition": {"allOf": [
                    {"libraryId": {"operator": "is", "value": "%d"}},
                    {"genre": {"operator": "is", "value": "Fantasy"}}
                ]}}""".formatted(library1.getId()));
        assertThat(seriesNames(komgaService.searchSeries(allOf, List.of(), null, 0, 20, false)))
                .containsExactly("Alpha");

        KomgaFilter anyOf = body("""
                {"condition": {"anyOf": [
                    {"publisher": {"operator": "is", "value": "Pub B"}},
                    {"tag": {"operator": "is", "value": "cozy"}}
                ]}}""");
        assertThat(seriesNames(komgaService.searchSeries(anyOf, List.of(), null, 0, 20, false)))
                .containsExactly("Alpha", "Beta");
    }

    @Test
    void searchSeries_appliesNegatedConditionsAndFullTextSearch() throws Exception {
        KomgaFilter notScifi = body("""
                {"condition": {"genre": {"operator": "isNot", "value": "SciFi"}}}""");
        assertThat(seriesNames(komgaService.searchSeries(notScifi, List.of(), null, 0, 20, false)))
                .containsExactly("Alpha", "Gamma");

        KomgaFilter fullText = body("""
                {"fullTextSearch": "gamma"}""");
        assertThat(seriesNames(komgaService.searchSeries(fullText, List.of(), null, 0, 20, false)))
                .containsExactly("Gamma");

        KomgaFilter titleBeginsWith = body("""
                {"condition": {"title": {"operator": "beginsWith", "value": "al"}}}""");
        assertThat(seriesNames(komgaService.searchSeries(titleBeginsWith, List.of(), null, 0, 20, false)))
                .containsExactly("Alpha");
    }

    @Test
    void searchSeries_ignoresUnsupportedConditions() throws Exception {
        KomgaFilter unsupported = body("""
                {"condition": {"deleted": {"operator": "is", "value": "false"}, "oneShot": {"operator": "is", "value": "true"}}}""");

        assertThat(seriesNames(komgaService.searchSeries(unsupported, List.of(), null, 0, 20, false)))
                .containsExactly("Alpha", "Beta", "Gamma", "Unknown Series");
    }

    @Test
    void getNewSeries_listsMostRecentlyAddedFirst() {
        assertThat(seriesNames(komgaService.getNewSeries(List.of(), null, 0, 2, false)))
                .containsExactly("Gamma", "Unknown Series");
    }

    // ==================== books ====================

    @Test
    void searchBooks_filtersAndSorts() {
        KomgaFilter filter = filter("genre", "Fantasy");
        List<KomgaFilter.Sort> sorts = KomgaFilter.Sort.parse(List.of("metadata.numberSort,desc", "createdDate"));

        KomgaPageableDto<KomgaBookDto> result = komgaService.searchBooks(filter, sorts, null, 0, 20, false);

        assertThat(result.getTotalElements()).isEqualTo(3);
        assertThat(result.getContent()).extracting(KomgaBookDto::getName)
                .containsExactly("Alpha 2", "Alpha 1", "Gamma 1");
    }

    @Test
    void searchBooks_supportsUnpagedAndBookTitleCondition() throws Exception {
        KomgaFilter byTitle = body("""
                {"condition": {"title": {"operator": "contains", "value": "alpha"}}}""");

        KomgaPageableDto<KomgaBookDto> result = komgaService.searchBooks(byTitle, List.of(), null, 0, 1, true);

        assertThat(result.getContent()).extracting(KomgaBookDto::getName).containsExactlyInAnyOrder("Alpha 1", "Alpha 2");
        assertThat(result.getTotalPages()).isEqualTo(1);
    }

    @Test
    void searchBooks_withoutFilterKeepsTheOptimisedListing() {
        KomgaPageableDto<KomgaBookDto> result = komgaService.searchBooks(KomgaFilter.NONE, List.of(), null, 0, 20, false);

        assertThat(result.getTotalElements()).isEqualTo(5);
    }

    // ==================== genres, tags, publishers, authors ====================

    @Test
    void getGenres_tags_publishers_listDistinctValues() {
        assertThat(komgaService.getGenres(List.of(), null, null)).containsExactly("Fantasy", "SciFi");
        assertThat(komgaService.getGenres(List.of(library2.getId()), null, null)).containsExactly("Fantasy");
        assertThat(komgaService.getTags(List.of(), null, null)).containsExactly("cozy");
        assertThat(komgaService.getPublishers(List.of(), null, null)).containsExactly("Pub A", "Pub B");
    }

    @Test
    void getAuthors_searchesAndPaginates() {
        List<String> all = authorNames(komgaService.getAuthors(null, null, List.of(), null, null, null, 0, 20, true));
        assertThat(all).containsExactly("Ann", "Bob", "Cat");

        assertThat(authorNames(komgaService.getAuthors("an", null, List.of(), null, null, null, 0, 20, false)))
                .containsExactly("Ann");
        assertThat(authorNames(komgaService.getAuthors(null, null, List.of(library2.getId()), null, null, null, 0, 20, false)))
                .containsExactly("Cat");
        assertThat(authorNames(komgaService.getAuthors(null, "penciller", List.of(), null, null, null, 0, 20, false)))
                .isEmpty();
    }

    @Test
    void getAuthors_restrictedToASeries() {
        String alphaSeriesId = library1.getId() + "-alpha";

        assertThat(authorNames(komgaService.getAuthors(null, null, List.of(), null, alphaSeriesId, null, 0, 20, true)))
                .containsExactly("Ann");
    }

    // ==================== review regressions ====================

    @Test
    void searchSeries_keepsSeriesOfTheSameNameInOtherLibrariesApart() {
        CategoryEntity fantasy = category("Fantasy");
        persistBook(library2, 5, "Alpha 3", "Alpha", 3f, null, fantasy, null, null);
        flushAndClear();

        KomgaPageableDto<KomgaSeriesDto> inLibrary1 = komgaService.searchSeries(
                filter("library_id", String.valueOf(library1.getId())), List.of(), null, 0, 20, false);
        KomgaSeriesDto alpha = inLibrary1.getContent().stream().filter(series -> series.getName().equals("Alpha")).findFirst().orElseThrow();
        assertThat(alpha.getId()).isEqualTo(library1.getId() + "-alpha");
        assertThat(alpha.getBooksCount()).isEqualTo(2);

        KomgaPageableDto<KomgaSeriesDto> inLibrary2 = komgaService.searchSeries(
                filter("library_id", String.valueOf(library2.getId())), List.of(), null, 0, 20, false);
        KomgaSeriesDto otherAlpha = inLibrary2.getContent().stream().filter(series -> series.getName().equals("Alpha")).findFirst().orElseThrow();
        assertThat(otherAlpha.getId()).isEqualTo(library2.getId() + "-alpha");
        assertThat(otherAlpha.getBooksCount()).isEqualTo(1);
    }

    @Test
    void searchSeries_leavesUnsupportedConditionsOutOfAnyOf() throws Exception {
        KomgaFilter filter = body("""
                {"condition": {"anyOf": [
                    {"genre": {"operator": "is", "value": "SciFi"}},
                    {"deleted": {"operator": "is", "value": "false"}}
                ]}}""");

        assertThat(seriesNames(komgaService.searchSeries(filter, List.of(), null, 0, 20, false)))
                .containsExactly("Beta", "Unknown Series");
    }

    @Test
    void searchSeries_sortsByTheWholeSeriesNotOnlyTheMatchingBooks() {
        CategoryEntity fantasy = category("Fantasy");
        TagEntity cozy = tag("cozy");
        persistBook(library1, 5, "Alpha 3", "Alpha", 3f, null, fantasy, null, null);
        persistBook(library1, 6, "Alpha 4", "Alpha", 4f, null, fantasy, null, null);
        persistBook(library1, 7, "Beta 2", "Beta", 2f, null, fantasy, cozy, null);
        persistBook(library1, 8, "Beta 3", "Beta", 3f, null, fantasy, cozy, null);
        flushAndClear();

        // Alpha matches with 1 book of 4, Beta with 2 books of 3
        KomgaPageableDto<KomgaSeriesDto> result = komgaService.searchSeries(filter("tag", "cozy"),
                KomgaFilter.Sort.parse(List.of("booksCount,desc")), null, 0, 20, false);

        assertThat(result.getContent()).extracting(KomgaSeriesDto::getName).containsExactly("Alpha", "Beta");
        assertThat(result.getContent()).extracting(KomgaSeriesDto::getBooksCount).containsExactly(4, 3);
    }

    @Test
    void searchSeries_sortsByReleaseDateNotByDateAdded() {
        entityManager.createQuery("update BookMetadataEntity m set m.publishedDate = :date where m.title = :title")
                .setParameter("date", java.time.LocalDate.of(2025, 1, 1)).setParameter("title", "Alpha 1").executeUpdate();
        entityManager.createQuery("update BookMetadataEntity m set m.publishedDate = :date where m.title = :title")
                .setParameter("date", java.time.LocalDate.of(2019, 1, 1)).setParameter("title", "Gamma 1").executeUpdate();
        flushAndClear();

        // Alpha was added before Gamma, but published after it
        KomgaPageableDto<KomgaSeriesDto> result = komgaService.searchSeries(filter("genre", "Fantasy"),
                KomgaFilter.Sort.parse(List.of("booksMetadata.releaseDate,asc")), null, 0, 20, false);

        assertThat(seriesNames(result)).containsExactly("Gamma", "Alpha");
    }

    @Test
    void searchSeries_describesTheRequestedPageAndSort() {
        KomgaPageableDto<KomgaSeriesDto> result = komgaService.searchSeries(KomgaFilter.NONE, List.of(), null, 1, 2, false);

        assertThat(result.getPageable().getPageNumber()).isEqualTo(1);
        assertThat(result.getPageable().getPageSize()).isEqualTo(2);
        assertThat(result.getPageable().getOffset()).isEqualTo(2);
        assertThat(result.getPageable().getPaged()).isTrue();
        assertThat(result.getSort().getSorted()).isTrue();
    }

    @Test
    void searchSeries_ignoresBooksOfAnOtherUsersPrivateShelf() {
        BookLoreUserEntity owner = user("shelf-owner");
        BookLoreUserEntity other = user("shelf-other");
        BookEntity shelved = persistBook(library1, 5, "Shelved", "Shelf series", 1f, null, category("Fantasy"), null, null);
        ShelfEntity privateShelf = persist(ShelfEntity.builder().user(owner).name("Private").build());
        privateShelf.getBookEntities().add(shelved);
        ShelfEntity publicShelf = persist(ShelfEntity.builder().user(owner).name("Public").isPublic(true).build());
        publicShelf.getBookEntities().add(shelved);
        flushAndClear();

        assertThat(seriesNames(komgaService.searchSeries(filter("collection_id", "shelf-" + privateShelf.getId()),
                List.of(), owner.getId(), 0, 20, false))).containsExactly("Shelf series");
        assertThat(seriesNames(komgaService.searchSeries(filter("collection_id", "shelf-" + privateShelf.getId()),
                List.of(), other.getId(), 0, 20, false))).isEmpty();
        assertThat(seriesNames(komgaService.searchSeries(filter("collection_id", "shelf-" + publicShelf.getId()),
                List.of(), other.getId(), 0, 20, false))).containsExactly("Shelf series");
    }

    @Test
    void searchBooks_negatedShelfKeepsBooksOnNoShelfAndOnOtherShelves() throws Exception {
        BookLoreUserEntity owner = user("shelf-owner");
        BookEntity both = persistBook(library1, 5, "On both", "Shelf series", 1f, null, category("Fantasy"), null, null);
        BookEntity onlyOther = persistBook(library1, 6, "On other", "Shelf series", 2f, null, category("Fantasy"), null, null);
        ShelfEntity first = persist(ShelfEntity.builder().user(owner).name("First").build());
        ShelfEntity second = persist(ShelfEntity.builder().user(owner).name("Second").build());
        first.getBookEntities().add(both);
        second.getBookEntities().add(both);
        second.getBookEntities().add(onlyOther);
        flushAndClear();

        KomgaFilter notFirst = body("""
                {"condition": {"collectionId": {"operator": "isNot", "value": "shelf-%d"}}}""".formatted(first.getId()));
        assertThat(komgaService.searchBooks(notFirst, List.of(), owner.getId(), 0, 50, false).getContent())
                .extracting(KomgaBookDto::getName)
                .doesNotContain("On both")
                .contains("On other", "Alpha 1", "Loose");

        KomgaFilter shelfOrTitle = body("""
                {"condition": {"anyOf": [
                    {"collectionId": {"operator": "is", "value": "shelf-%d"}},
                    {"title": {"operator": "contains", "value": "Loose"}}
                ]}}""".formatted(first.getId()));
        assertThat(komgaService.searchBooks(shelfOrTitle, List.of(), owner.getId(), 0, 50, false).getContent())
                .extracting(KomgaBookDto::getName)
                .containsExactlyInAnyOrder("On both", "Loose");
    }

    @Test
    void seriesNameOfABookWithoutSeriesAndTitleIsTheFileTheLookupUses() {
        // the lookup of a series by name matches the lowest-id book-format file, not the one the library prefers
        LibraryEntity library = persistLibrary("Files");
        BookEntity book = persist(BookEntity.builder().library(library).libraryPath(library.getLibraryPaths().getFirst())
                .addedOn(DAY_0).deleted(false).build());
        persist(bookFile(book, "first.pdf", BookFileType.PDF));
        persist(bookFile(book, "preferred.epub", BookFileType.EPUB));
        flushAndClear();

        BookEntity loaded = entityManager.find(BookEntity.class, book.getId());

        assertThat(komgaMapper.getBookSeriesName(loaded, false)).isEqualTo("first.pdf");
    }

    @Test
    void getAuthors_outOfRangePageIsEmpty() {
        assertThat(komgaService.getAuthors(null, null, List.of(), null, null, null, Integer.MAX_VALUE, 2, false).getContent())
                .isEmpty();
    }

    @Test
    void getAuthors_ofASeriesHonoursTheLibraryRestriction() {
        String alphaSeriesId = library1.getId() + "-alpha";

        assertThat(authorNames(komgaService.getAuthors(null, null, List.of(library1.getId()), null, alphaSeriesId, null, 0, 20, true)))
                .containsExactly("Ann");
        assertThat(authorNames(komgaService.getAuthors(null, null, List.of(library2.getId()), null, alphaSeriesId, null, 0, 20, true)))
                .isEmpty();
    }

    @Test
    void filter_rejectsMalformedLibraryIds() {
        assertThatThrownBy(() -> filter("library_id", "not-a-number")).isInstanceOf(APIException.class);
    }

    @Test
    void filter_keepsCommasInAuthorNamesUnlessFollowedByARole() {
        assertThat(filter("author", "Doe, Jane").authors()).containsExactly("Doe, Jane");
        assertThat(filter("author", "Doe, Jane,writer").authors()).containsExactly("Doe, Jane");
        assertThat(filter("author", "Ann,writer").authors()).containsExactly("Ann");
    }

    // ==================== helpers ====================

    private static KomgaFilter filter(String name, String value) {
        var params = new org.springframework.util.LinkedMultiValueMap<String, String>();
        params.add(name, value);
        return KomgaFilter.fromParams(params);
    }

    private static KomgaFilter body(String json) throws Exception {
        JsonNode node = JSON.readTree(json);
        return KomgaFilter.fromBody(List.of(), node);
    }

    private static List<String> seriesNames(KomgaPageableDto<KomgaSeriesDto> page) {
        return page.getContent().stream().map(KomgaSeriesDto::getName).toList();
    }

    private static List<String> authorNames(KomgaPageableDto<KomgaAuthorDto> page) {
        return page.getContent().stream().map(KomgaAuthorDto::getName).toList();
    }

    private CategoryEntity category(String name) {
        return entityManager.createQuery("select c from CategoryEntity c where c.name = :name", CategoryEntity.class)
                .setParameter("name", name).getResultStream().findFirst()
                .orElseGet(() -> persist(CategoryEntity.builder().name(name).build()));
    }

    private TagEntity tag(String name) {
        return entityManager.createQuery("select t from TagEntity t where t.name = :name", TagEntity.class)
                .setParameter("name", name).getResultStream().findFirst()
                .orElseGet(() -> persist(TagEntity.builder().name(name).build()));
    }

    private BookLoreUserEntity user(String username) {
        return persist(BookLoreUserEntity.builder()
                .username(username)
                .passwordHash("hash")
                .name(username)
                .email(username + "@example.org")
                .isDefaultPassword(false)
                .build());
    }

    private BookFileEntity bookFile(BookEntity book, String fileName, BookFileType type) {
        return BookFileEntity.builder()
                .book(book)
                .fileName(fileName)
                .fileSubPath("")
                .isBookFormat(true)
                .bookType(type)
                .fileSizeKb(10L)
                .initialHash("hash-" + fileName)
                .currentHash("hash-" + fileName)
                .addedOn(DAY_0)
                .build();
    }

    private void flushAndClear() {
        entityManager.flush();
        entityManager.clear();
    }

    private <T> T persist(T entity) {
        entityManager.persist(entity);
        return entity;
    }

    private LibraryEntity persistLibrary(String name) {
        LibraryEntity library = persist(LibraryEntity.builder()
                .name(name)
                .icon("book")
                .watch(false)
                .formatPriority(List.of(BookFileType.EPUB, BookFileType.PDF))
                .build());
        LibraryPathEntity path = persist(LibraryPathEntity.builder().library(library).path("/test/" + name).build());
        library.setLibraryPaths(new ArrayList<>(List.of(path)));
        return library;
    }

    private BookEntity persistBook(LibraryEntity library, int dayOffset, String title, String seriesName, Float seriesNumber,
                                   String publisher, CategoryEntity category, TagEntity tag, AuthorEntity author) {
        Instant added = DAY_0.plus(dayOffset, ChronoUnit.DAYS);
        BookEntity book = persist(BookEntity.builder()
                .library(library)
                .libraryPath(library.getLibraryPaths().getFirst())
                .addedOn(added)
                .deleted(false)
                .build());

        persist(BookFileEntity.builder()
                .book(book)
                .fileName(title + ".epub")
                .fileSubPath("")
                .isBookFormat(true)
                .bookType(BookFileType.EPUB)
                .fileSizeKb(10L)
                .initialHash("hash-" + title)
                .currentHash("hash-" + title)
                .addedOn(added)
                .build());

        BookMetadataEntity metadata = BookMetadataEntity.builder()
                .book(book)
                .title(title)
                .seriesName(seriesName)
                .seriesNumber(seriesNumber)
                .publisher(publisher)
                .categories(Set.of(category))
                .tags(tag == null ? Set.of() : Set.of(tag))
                .authors(author == null ? List.of() : List.of(author))
                .build();
        persist(metadata);
        book.setMetadata(metadata);
        return book;
    }
}
