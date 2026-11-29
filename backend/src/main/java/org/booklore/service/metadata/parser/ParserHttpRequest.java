package org.booklore.service.metadata.parser;

import java.net.URI;
import java.net.http.HttpRequest;
import java.time.Duration;
import java.util.function.BiPredicate;

/** Shared finite response timeout for blocking metadata-provider requests. */
final class ParserHttpRequest {

    private static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(20);

    private ParserHttpRequest() {
    }

    static HttpRequest.Builder newBuilder() {
        return HttpRequest.newBuilder().timeout(DEFAULT_TIMEOUT);
    }

    static HttpRequest.Builder newBuilder(URI uri) {
        return HttpRequest.newBuilder(uri).timeout(DEFAULT_TIMEOUT);
    }

    static HttpRequest.Builder newBuilder(HttpRequest request, BiPredicate<String, String> filter) {
        return HttpRequest.newBuilder(request, filter).timeout(DEFAULT_TIMEOUT);
    }
}
