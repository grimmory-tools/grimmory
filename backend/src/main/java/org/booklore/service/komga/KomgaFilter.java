package org.booklore.service.komga;

import org.booklore.exception.ApiError;
import org.springframework.util.MultiValueMap;
import tools.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Filters shared by the Komga series and book listing endpoints.
 * Built either from query parameters ({@code GET}) or from a request body ({@code POST .../list}).
 *
 * @param search        full text search (title, series name, author)
 * @param collectionId  id of a collection, as exposed by {@code /v1/collections}
 * @param readStatuses  Komga read statuses: {@code UNREAD}, {@code IN_PROGRESS}, {@code READ}
 * @param authors       author names (the role is ignored, Grimmory only stores writers)
 * @param condition     Komga search condition tree of a {@code POST .../list} body
 */
public record KomgaFilter(
        List<Long> libraryIds,
        String search,
        String collectionId,
        List<String> readStatuses,
        List<String> genres,
        List<String> tags,
        List<String> publishers,
        List<String> languages,
        List<String> authors,
        JsonNode condition
) {

    public static final KomgaFilter NONE = new KomgaFilter(List.of(), null, null, List.of(), List.of(),
            List.of(), List.of(), List.of(), List.of(), null);

    public static KomgaFilter fromParams(MultiValueMap<String, String> params) {
        return new KomgaFilter(
                longs(params, "library_id"),
                first(params, "search"),
                first(params, "collection_id"),
                strings(params, "read_status"),
                strings(params, "genre"),
                strings(params, "tag"),
                strings(params, "publisher"),
                strings(params, "language"),
                authors(params),
                null);
    }

    public static KomgaFilter fromBody(List<Long> libraryIds, JsonNode body) {
        String fullTextSearch = body != null && body.hasNonNull("fullTextSearch") ? body.get("fullTextSearch").asString() : null;
        JsonNode condition = body != null && body.hasNonNull("condition") ? body.get("condition") : null;
        return new KomgaFilter(libraryIds == null ? List.of() : libraryIds, fullTextSearch, null, List.of(), List.of(),
                List.of(), List.of(), List.of(), List.of(), condition);
    }

    public boolean isEmpty() {
        return libraryIds.isEmpty()
                && (search == null || search.isBlank())
                && (collectionId == null || collectionId.isBlank())
                && readStatuses.isEmpty()
                && genres.isEmpty()
                && tags.isEmpty()
                && publishers.isEmpty()
                && languages.isEmpty()
                && authors.isEmpty()
                && condition == null;
    }

    public KomgaFilter withLibraryIds(List<Long> libraryIds) {
        return new KomgaFilter(libraryIds, search, collectionId, readStatuses, genres, tags, publishers, languages, authors, condition);
    }

    /**
     * A sort criterion, as sent by Komga clients: {@code sort=metadata.titleSort,asc}.
     */
    public record Sort(String property, boolean ascending) {

        /**
         * Parses the raw {@code sort} values. A value is either {@code property,direction},
         * {@code property}, or a lone {@code asc}/{@code desc} that applies to the previous property.
         */
        public static List<Sort> parse(List<String> rawValues) {
            List<Sort> sorts = new ArrayList<>();
            if (rawValues == null) {
                return sorts;
            }
            for (String raw : rawValues) {
                if (raw == null) {
                    continue;
                }
                for (String token : raw.split(",")) {
                    String trimmed = token.trim();
                    if (trimmed.isEmpty()) {
                        continue;
                    }
                    boolean isDirection = trimmed.equalsIgnoreCase("asc") || trimmed.equalsIgnoreCase("desc");
                    if (isDirection && !sorts.isEmpty()) {
                        Sort previous = sorts.removeLast();
                        sorts.add(new Sort(previous.property(), trimmed.equalsIgnoreCase("asc")));
                    } else if (!isDirection) {
                        sorts.add(new Sort(trimmed, true));
                    }
                }
            }
            return sorts;
        }
    }

    private static String first(MultiValueMap<String, String> params, String name) {
        String value = params.getFirst(name);
        return value == null || value.isBlank() ? null : value;
    }

    private static List<String> strings(MultiValueMap<String, String> params, String name) {
        List<String> values = new ArrayList<>();
        for (String raw : params.getOrDefault(name, List.of())) {
            for (String token : raw.split(",")) {
                if (!token.isBlank()) {
                    values.add(token.trim());
                }
            }
        }
        return values;
    }

    private static List<Long> longs(MultiValueMap<String, String> params, String name) {
        List<Long> values = new ArrayList<>();
        for (String value : strings(params, name)) {
            try {
                values.add(Long.parseLong(value));
            } catch (NumberFormatException e) {
                // an empty list means "no restriction", so a malformed id must not be dropped silently
                throw ApiError.GENERIC_BAD_REQUEST.createException("Invalid " + name + ": " + value);
            }
        }
        return values;
    }

    private static final Set<String> AUTHOR_ROLES = Set.of("writer", "penciller", "inker", "colorist", "letterer",
            "cover", "editor", "translator");

    /**
     * Komga sends authors as {@code author=<name>,<role>}, so the value cannot be split on commas.
     * Only a trailing known role is removed, which keeps names such as {@code Doe, Jane}.
     */
    private static List<String> authors(MultiValueMap<String, String> params) {
        List<String> values = new ArrayList<>();
        for (String raw : params.getOrDefault("author", List.of())) {
            int separator = raw.lastIndexOf(',');
            boolean hasRole = separator > 0 && AUTHOR_ROLES.contains(raw.substring(separator + 1).trim().toLowerCase());
            String name = hasRole ? raw.substring(0, separator) : raw;
            if (!name.isBlank()) {
                values.add(name.trim());
            }
        }
        return values;
    }
}
