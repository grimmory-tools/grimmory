package org.booklore.service.metadata;

import org.booklore.model.dto.BookMetadata;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.service.metadata.parser.BookParser;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MetadataProviderServiceTest {

    private static final BookMetadata METADATA = BookMetadata.builder().goodreadsId("123").build();

    private static BookParser parser(String url) {
        BookParser parser = mock(BookParser.class);
        when(parser.externalUrl(METADATA)).thenReturn(Optional.ofNullable(url));
        return parser;
    }

    @Test
    void getProviderLinks_collectsTheLinkOfEveryParserThatHasOne() {
        var service = new MetadataProviderService(Map.of(
                MetadataProvider.GoodReads, parser("https://www.goodreads.com/book/show/123"),
                MetadataProvider.Hardcover, parser("https://hardcover.app/books/some-book"),
                MetadataProvider.Douban, parser(null)));

        Map<MetadataProvider, String> links = service.getProviderLinks(METADATA);

        assertEquals(Map.of(
                MetadataProvider.GoodReads, "https://www.goodreads.com/book/show/123",
                MetadataProvider.Hardcover, "https://hardcover.app/books/some-book"), links);
    }
}
