package org.booklore.model.dto.request;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

@Data
public class BulkCbrConversionRequest {
    @NotEmpty
    @Size(max = 500)
    private List<@NotNull Long> bookIds;
}
