package org.booklore.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Duration;

@Tag(name = "Komga API")
@RestController
@RequestMapping(value = "/komga/sse", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
public class KomgaSseController {

    private static final long TIMEOUT_MILLIS = Duration.ofMinutes(5).toMillis();

    /**
     * Komga clients such as Komelia subscribe to server events (scan progress, library changes...).
     * Grimmory emits none, so this stream only has to be accepted: clients reconnect when it times out.
     */
    @Operation(summary = "Komga server events (no event is ever sent)")
    @GetMapping("/v1/events")
    public SseEmitter getSseEvents() throws IOException {
        SseEmitter emitter = new SseEmitter(TIMEOUT_MILLIS);
        emitter.onTimeout(emitter::complete);
        // flushes the response headers so the client sees the stream as established
        emitter.send(SseEmitter.event().comment("connected"));
        return emitter;
    }
}
