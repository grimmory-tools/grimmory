package org.booklore.model.dto.request;

import lombok.Data;

import java.util.Map;
import java.util.Set;

@Data
public class ToggleFieldLocksRequest {
    private Set<Long> bookIds;
    private Map<String, String> fieldActions;
}
