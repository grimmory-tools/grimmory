package org.booklore.model.dto.response;

import java.util.List;

public record BulkCbrConversionResponse(int converted, int skipped, int failed, List<Item> items) {
    public record Item(long bookId, String fileName, String status, String reason) {}
}
