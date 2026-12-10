package org.booklore.service.komga;

import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.app.specification.AppBookSpecification;
import org.booklore.mapper.komga.KomgaMapper;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookMetadataEntity;
import org.booklore.model.entity.ShelfEntity;
import org.booklore.repository.ShelfRepository;
import org.booklore.service.opds.MagicShelfBookService;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Translates Komga filters (query parameters and {@code POST .../list} search conditions)
 * into JPA specifications over {@link BookEntity}.
 * <p>
 * Series are virtual in Grimmory, so a series filter selects the series that contain at least
 * one matching book.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class KomgaSpecificationFactory {

    /**
     * Komga read status to the Grimmory statuses it covers.
     */
    private static final Map<String, List<String>> READ_STATUSES = Map.of(
            "UNREAD", List.of("UNREAD", "UNSET"),
            "IN_PROGRESS", List.of("READING", "RE_READING", "PARTIALLY_READ", "PAUSED"),
            "READ", List.of("READ")
    );

    private final MagicShelfBookService magicShelfBookService;
    private final KomgaMapper komgaMapper;
    private final ShelfRepository shelfRepository;

    /**
     * @param seriesMode whether the title condition targets the series name (series search)
     *                   or the book title (book search)
     */
    public Specification<BookEntity> create(KomgaFilter filter, Long userId, boolean seriesMode) {
        List<Specification<BookEntity>> specs = new ArrayList<>();
        specs.add(AppBookSpecification.notDeleted());
        specs.add(hasBookFile());

        if (!filter.libraryIds().isEmpty()) {
            specs.add(AppBookSpecification.inLibraries(filter.libraryIds()));
        }
        if (filter.search() != null && !filter.search().isBlank()) {
            specs.add(AppBookSpecification.searchText(filter.search()));
        }
        if (filter.collectionId() != null && !filter.collectionId().isBlank()) {
            specs.add(collection(filter.collectionId(), userId, false));
        }
        if (!filter.readStatuses().isEmpty()) {
            specs.add(readStatus(filter.readStatuses(), userId, false));
        }
        if (!filter.genres().isEmpty()) {
            specs.add(AppBookSpecification.withCategories(filter.genres(), "or"));
        }
        if (!filter.tags().isEmpty()) {
            specs.add(AppBookSpecification.withTags(filter.tags(), "or"));
        }
        if (!filter.publishers().isEmpty()) {
            specs.add(AppBookSpecification.withPublishers(filter.publishers(), "or"));
        }
        if (!filter.languages().isEmpty()) {
            specs.add(AppBookSpecification.withLanguages(filter.languages(), "or"));
        }
        if (!filter.authors().isEmpty()) {
            specs.add(AppBookSpecification.withAuthors(filter.authors(), "or"));
        }
        if (filter.condition() != null) {
            condition(filter.condition(), userId, seriesMode).ifPresent(specs::add);
        }

        @SuppressWarnings("unchecked")
        Specification<BookEntity> combined = AppBookSpecification.combine(specs.toArray(Specification[]::new));
        return combined;
    }

    /**
     * Grimmory books without a file (physical books) have nothing to serve to a Komga client.
     */
    private Specification<BookEntity> hasBookFile() {
        return (root, query, cb) -> cb.isNotEmpty(root.get("bookFiles"));
    }

    private Specification<BookEntity> collection(String collectionId, Long userId, boolean negate) {
        Specification<BookEntity> spec;
        if (collectionId.startsWith(KomgaMapper.SHELF_COLLECTION_PREFIX)) {
            spec = parseId(collectionId.substring(KomgaMapper.SHELF_COLLECTION_PREFIX.length()))
                    .filter(shelfId -> isShelfVisible(shelfId, userId))
                    .<Specification<BookEntity>>map(this::inShelf)
                    .orElse(matchNothing());
        } else {
            spec = parseId(collectionId)
                    .<Specification<BookEntity>>map(id -> magicShelfBookService.toSpecification(userId, id))
                    .orElse(matchNothing());
        }
        return negate ? Specification.not(spec) : spec;
    }

    /**
     * A shelf is visible to its owner and, when public, to everyone: the books of someone else's private shelf stay hidden.
     */
    private boolean isShelfVisible(Long shelfId, Long userId) {
        return shelfRepository.findByIdWithUser(shelfId)
                .map(shelf -> shelf.isPublic() || (shelf.getUser() != null && shelf.getUser().getId().equals(userId)))
                .orElse(false);
    }

    /**
     * Correlated membership test: unlike a join on the shelves, it can be negated and combined with
     * sibling conditions without dropping the books that are on no shelf.
     */
    private Specification<BookEntity> inShelf(Long shelfId) {
        return (root, query, cb) -> {
            Subquery<Long> shelved = query.subquery(Long.class);
            Root<BookEntity> book = shelved.from(BookEntity.class);
            Join<BookEntity, ShelfEntity> shelves = book.join("shelves", JoinType.INNER);
            shelved.select(book.get("id")).where(
                    cb.equal(book.get("id"), root.get("id")),
                    cb.equal(shelves.get("id"), shelfId));
            return cb.exists(shelved);
        };
    }

    private Specification<BookEntity> readStatus(List<String> komgaStatuses, Long userId, boolean negate) {
        List<String> statuses = komgaStatuses.stream()
                .map(status -> READ_STATUSES.getOrDefault(status.toUpperCase(), List.of()))
                .flatMap(List::stream)
                .distinct()
                .toList();
        if (statuses.isEmpty()) {
            return matchNothing();
        }
        return AppBookSpecification.withReadStatuses(statuses, userId, negate ? "not" : "or");
    }

    // ==================== POST .../list search conditions ====================

    /**
     * Unsupported conditions yield no specification, so that they are left out of their group
     * instead of widening an {@code anyOf} to every book.
     */
    private Optional<Specification<BookEntity>> condition(JsonNode node, Long userId, boolean seriesMode) {
        if (node == null || !node.isObject()) {
            return Optional.empty();
        }

        List<Specification<BookEntity>> parts = new ArrayList<>();
        for (var entry : node.properties()) {
            String key = entry.getKey();
            JsonNode value = entry.getValue();
            switch (key) {
                case "allOf" -> group(value, userId, seriesMode, true).ifPresent(parts::add);
                case "anyOf" -> group(value, userId, seriesMode, false).ifPresent(parts::add);
                default -> leaf(key, value, userId, seriesMode).ifPresent(parts::add);
            }
        }
        return parts.isEmpty() ? Optional.empty() : Optional.of(all(parts));
    }

    private Optional<Specification<BookEntity>> group(JsonNode children, Long userId, boolean seriesMode, boolean and) {
        List<Specification<BookEntity>> parts = new ArrayList<>();
        for (JsonNode child : children) {
            condition(child, userId, seriesMode).ifPresent(parts::add);
        }
        if (parts.isEmpty()) {
            return Optional.empty();
        }
        if (and) {
            return Optional.of(all(parts));
        }
        Specification<BookEntity> result = parts.getFirst();
        for (Specification<BookEntity> part : parts.subList(1, parts.size())) {
            result = result.or(part);
        }
        return Optional.of(result);
    }

    private Optional<Specification<BookEntity>> leaf(String key, JsonNode criterion, Long userId, boolean seriesMode) {
        String operator = criterion.path("operator").asString("is");
        JsonNode value = criterion.path("value");
        boolean negate = operator.equals("isNot") || operator.startsWith("doesNot");

        return switch (key) {
            case "libraryId" -> {
                Specification<BookEntity> spec = parseId(value.asString("")).<Specification<BookEntity>>map(AppBookSpecification::inLibrary)
                        .orElse(matchNothing());
                yield Optional.of(negate ? Specification.not(spec) : spec);
            }
            case "collectionId" -> Optional.of(collection(value.asString(""), userId, negate));
            case "readStatus" -> Optional.of(readStatus(List.of(value.asString("")), userId, negate));
            case "genre" -> Optional.of(AppBookSpecification.withCategories(List.of(value.asString("")), negate ? "not" : "or"));
            case "tag" -> Optional.of(AppBookSpecification.withTags(List.of(value.asString("")), negate ? "not" : "or"));
            case "publisher" -> Optional.of(AppBookSpecification.withPublishers(List.of(value.asString("")), negate ? "not" : "or"));
            case "language" -> Optional.of(AppBookSpecification.withLanguages(List.of(value.asString("")), negate ? "not" : "or"));
            case "author" -> {
                String name = value.isObject() ? value.path("name").asString("") : value.asString("");
                yield Optional.of(AppBookSpecification.withAuthors(List.of(name), negate ? "not" : "or"));
            }
            case "title", "titleSort" -> Optional.of(text(seriesMode ? "seriesName" : "title", operator, value.asString("")));
            case "deleted" -> Optional.empty();
            default -> {
                log.debug("Ignoring unsupported Komga search condition '{}'", key);
                yield Optional.empty();
            }
        };
    }

    private Specification<BookEntity> text(String metadataField, String operator, String value) {
        String lowered = value.toLowerCase();
        String positiveOperator = switch (operator) {
            case "isNot" -> "is";
            case "doesNotContain" -> "contains";
            case "doesNotBeginWith" -> "beginsWith";
            case "doesNotEndWith" -> "endsWith";
            default -> operator;
        };
        boolean negate = !positiveOperator.equals(operator);

        return (root, query, cb) -> {
            Join<BookEntity, BookMetadataEntity> metadata = root.join("metadata", JoinType.LEFT);
            Expression<String> field = cb.lower(metadata.get(metadataField));
            Predicate predicate = switch (positiveOperator) {
                case "contains" -> cb.like(field, "%" + escape(lowered) + "%", '\\');
                case "beginsWith" -> cb.like(field, escape(lowered) + "%", '\\');
                case "endsWith" -> cb.like(field, "%" + escape(lowered), '\\');
                default -> cb.equal(field, lowered);
            };
            return negate ? cb.not(predicate) : predicate;
        };
    }

    private static String escape(String value) {
        return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    private static Optional<Long> parseId(String value) {
        try {
            return Optional.of(Long.parseLong(value.trim()));
        } catch (NumberFormatException e) {
            return Optional.empty();
        }
    }

    private static Specification<BookEntity> all(List<Specification<BookEntity>> specs) {
        Specification<BookEntity> result = specs.getFirst();
        for (Specification<BookEntity> spec : specs.subList(1, specs.size())) {
            result = result.and(spec);
        }
        return result;
    }

    private static Specification<BookEntity> matchNothing() {
        return (root, query, cb) -> cb.disjunction();
    }
}
