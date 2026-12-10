package org.booklore.service.metadata;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.booklore.BookloreApplication;
import org.booklore.mapper.BookMetadataMapper;
import org.booklore.model.MetadataUpdateWrapper;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.entity.*;
import org.booklore.model.enums.ComicCreatorRole;
import org.booklore.model.enums.MetadataReplaceMode;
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
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

@DatabaseTest
@SpringBootTest(classes = BookloreApplication.class)
@Transactional
@TestPropertySource(properties = {
        "app.path-config=build/tmp/test-config",
        "app.bookdrop-folder=build/tmp/test-bookdrop",
        "spring.main.allow-bean-definition-overriding=true",
        "spring.task.scheduling.enabled=false",
        "app.task.scan-library-cron=*/1 * * * * *",
        "app.task.process-bookdrop-cron=*/1 * * * * *",
        "app.features.oidc-enabled=false",
        "spring.jpa.properties.hibernate.connection.provider_disables_autocommit=false"
})
@Import(ComicCreatorUpdateDatabaseTest.TestConfig.class)
class ComicCreatorUpdateDatabaseTest {

    @TestConfiguration
    static class TestConfig {
        @Bean
        @Primary
        public TaskCronService taskCronService() {
            return mock(TaskCronService.class);
        }
    }

    @Autowired
    private BookMetadataService bookMetadataService;

    @Autowired
    private BookMetadataMapper bookMetadataMapper;

    @PersistenceContext
    private EntityManager em;

    private Long bookId;

    @BeforeEach
    void setUp() {
        LibraryEntity library = LibraryEntity.builder().name("Comics").icon("book").watch(false).build();
        em.persist(library);
        LibraryPathEntity libraryPath = LibraryPathEntity.builder().library(library).path("/comics").build();
        em.persist(libraryPath);

        BookEntity book = BookEntity.builder()
                .library(library)
                .libraryPath(libraryPath)
                .addedOn(Instant.now())
                .deleted(false)
                .build();
        em.persist(book);
        em.flush();
        bookId = book.getId();

        BookMetadataEntity metadata = BookMetadataEntity.builder().book(book).bookId(bookId).title("NANA").build();
        em.persist(metadata);
        ComicMetadataEntity comic = ComicMetadataEntity.builder().bookId(bookId).bookMetadata(metadata).build();
        em.persist(comic);

        addMapping(comic, "John Byrne", ComicCreatorRole.PENCILLER);
        addMapping(comic, "John Romita", ComicCreatorRole.PENCILLER);
        addMapping(comic, "Klaus Janson", ComicCreatorRole.INKER);
        em.flush();
        em.clear();
    }

    @Test
    void removingOneCreatorFromRoleDeletesItsRow() {
        update(Set.of("John Romita"), Set.of("Klaus Janson"));

        assertThat(storedCreators()).containsExactlyInAnyOrder(
                "PENCILLER:John Romita",
                "INKER:Klaus Janson");
    }

    @Test
    void replacingCreatorWithSameTotalCountPersists() {
        update(Set.of("Ai Yazawa", "John Romita"), Set.of("Klaus Janson"));

        assertThat(storedCreators()).containsExactlyInAnyOrder(
                "PENCILLER:Ai Yazawa",
                "PENCILLER:John Romita",
                "INKER:Klaus Janson");
    }

    private void addMapping(ComicMetadataEntity comic, String name, ComicCreatorRole role) {
        ComicCreatorEntity creator = ComicCreatorEntity.builder().name(name).build();
        em.persist(creator);
        em.persist(ComicCreatorMappingEntity.builder().comicMetadata(comic).creator(creator).role(role).build());
    }

    private void update(Set<String> pencillers, Set<String> inkers) {
        BookMetadata metadata = bookMetadataMapper.toBookMetadata(em.find(BookMetadataEntity.class, bookId), true);
        metadata.getComicMetadata().setPencillers(pencillers);
        metadata.getComicMetadata().setInkers(inkers);
        bookMetadataService.updateBookMetadata(bookId, MetadataUpdateWrapper.builder().metadata(metadata).build(), false, MetadataReplaceMode.REPLACE_ALL);
        em.flush();
        em.clear();
    }

    private List<String> storedCreators() {
        return em.createQuery("""
                        SELECT CONCAT(CAST(m.role AS string), ':', m.creator.name)
                        FROM ComicCreatorMappingEntity m
                        WHERE m.comicMetadata.bookId = :bookId
                        """, String.class)
                .setParameter("bookId", bookId)
                .getResultList();
    }
}
