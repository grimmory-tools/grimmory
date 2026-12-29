package org.booklore.service.metadata.parser;

import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.request.FetchMetadataRequest;
import reactor.core.publisher.Flux;

import java.util.List;
import java.util.Optional;

public interface BookParser {
    boolean isEnabled();

    List<BookMetadata> fetchMetadata(Book book, FetchMetadataRequest fetchMetadataRequest);

    default Flux<BookMetadata> fetchMetadataStream(Book book, FetchMetadataRequest fetchMetadataRequest) {
        return Flux.defer(() -> {
            List<BookMetadata> metadata = fetchMetadata(book, fetchMetadataRequest);
            return metadata != null ? Flux.fromIterable(metadata) : Flux.empty();
        });
    }

    BookMetadata fetchTopMetadata(Book book, FetchMetadataRequest fetchMetadataRequest);

    /** Link to the book's page on this provider, or empty if it has no ID for it or links aren't supported. */
    default Optional<String> externalUrl(BookMetadata stored) {
        return Optional.empty();
    }
}
