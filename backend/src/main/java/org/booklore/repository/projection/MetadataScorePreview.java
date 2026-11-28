package org.booklore.repository.projection;

public interface MetadataScorePreview {
    long getTotal();
    long getBelowThreshold();
    long getPreviouslyUnmatchedBelowThreshold();
    long getAtOrAboveThreshold();
    long getUnknown();
    long getPreviouslyUnmatched();
}
