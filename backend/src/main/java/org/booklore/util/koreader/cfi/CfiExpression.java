package org.booklore.util.koreader.cfi;

import java.util.Arrays;
import java.util.List;
import java.util.Objects;

/**
 * Immutable parsed representation of an EPUB Canonical Fragment Identifier.
 *
 * <p>Grammar (from the EPUB CFI 1.1 spec, IDPF):
 *
 * <pre>
 *   fragment = "epubcfi(" path ["," local_path "," local_path] ")"
 *   path     = step local_path
 *   step     = "/" integer ["[" assertion "]"]
 * </pre>
 *
 * @param spinePosition the even integer from the spine step (e.g. 4 in {@code /6/4!...})
 * @param contentSteps ordered list of path steps after the indirection ({@code !})
 * @param charOffset character offset at the terminal step, or {@code null}
 * @param rangeEndSteps if this is a range CFI, the steps of the end path; otherwise {@code null}
 * @param rangeEndOffset character offset of the range end, or {@code null}
 */
public record CfiExpression(
        int spinePosition,
        List<PathStep> contentSteps,
        Integer charOffset,
        List<PathStep> rangeEndSteps,
        Integer rangeEndOffset
) {
    public CfiExpression(
            int spinePosition,
            List<PathStep> contentSteps
    ) {
        this(spinePosition, contentSteps, null, null, null);
    }

    public CfiExpression(
            int spinePosition,
            List<PathStep> contentSteps,
            Integer charOffset
    ) {
        this(spinePosition, contentSteps, charOffset, null, null);
    }

    public static CfiExpression ofSteps(int spinePosition, int... steps) {
        return new CfiExpression(
                spinePosition,
                Arrays.stream(steps)
                        .mapToObj(i -> new PathStep(i, null))
                        .toList(),
                null,
                null,
                null
        );
    }

    public static CfiExpression ofCharOffset(int spinePosition, int charOffset, int... steps) {
        return new CfiExpression(
                spinePosition,
                Arrays.stream(steps)
                        .mapToObj(i -> new PathStep(i, null))
                        .toList(),
                charOffset,
                null,
                null
        );
    }

    public static CfiExpression empty() {
        return new CfiExpression(
                -1,
                List.of(),
                null,
                List.of(),
                null
        );
    }

    /** Canonical constructor that makes defensive copies of the step lists. */
    public CfiExpression {
        contentSteps = contentSteps != null ? List.copyOf(contentSteps) : List.of();
        rangeEndSteps = rangeEndSteps != null ? List.copyOf(rangeEndSteps) : null;
    }

    /** A single step in a CFI path: {@code /position[id]}. */
    public record PathStep(int position, String id) {
        public PathStep(int position) {
            this(position, null);
        }

        /** Whether this step targets an element node (even position per the spec). */
        public boolean targetsElement() {
            return position % 2 == 0;
        }

        /** Zero-based child-element index derived from the spec's even-numbered position. */
        public int childElementIndex() {
            return position / 2 - 1;
        }
    }

    /** Zero-based spine index derived from the spine position integer. */
    public int spineIndex() {
        return (spinePosition - 2) / 2;
    }

    /** Whether this expression describes a range ({@code P,S,E} form). */
    public boolean isRange() {
        return rangeEndSteps != null;
    }

    @Override
    public boolean equals(Object other) {
        if (other instanceof CfiExpression otherCfi) {
            // Compare the serialized values, it's just easier that way.
            return toString().equals(otherCfi.toString());
        }

        return false;
    }

    private StringBuilder appendContentPath(StringBuilder sb, List<PathStep> steps, Integer charOffset) {
        for (var step : steps) {
            sb.append('/').append(step.position());
            if (step.id() != null) {
                sb.append('[').append(step.id()).append(']');
            }
        }

        if (charOffset != null) {
            sb.append(':').append(charOffset);
        }

        return sb;
    }

    public boolean hasEndRange() {
        return rangeEndSteps != null;
    }

    public CfiExpression endRange() {
        return new CfiExpression(
                spinePosition,
                rangeEndSteps,
                rangeEndOffset
        );
    }

    public CfiExpression withEndRange(CfiExpression cfiExpression) {
        if (spinePosition != cfiExpression.spinePosition) {
            throw new IllegalArgumentException("Cannot have range between spines");
        }

        return new CfiExpression(
                spinePosition,
                contentSteps,
                charOffset,
                cfiExpression.contentSteps,
                cfiExpression.charOffset
        );
    }

    private List<PathStep> contextSteps() {
        int overlap = 0;
        int maximumOverlap = Math.min(contentSteps.size(), rangeEndSteps.size());

        // Unfortunately, our epub reader cannot understand ranges without at least
        // one step in the start or end range.  We could rewrite that, but instead
        // we can work around this by setting the maximum overlap so we have at
        // least one step in the ranges.
        maximumOverlap--;

        while (overlap < maximumOverlap) {
            if (!Objects.equals(contentSteps.get(overlap), rangeEndSteps.get(overlap))) {
                break;
            }

            overlap++;
        }

        // We should ALWAYS have at least one step of overlap.  In theory it's
        // possible that there might be none, but in practice it should never happen.
        // Given our ebook reader fails to parse that, we should just fail early.
        if (overlap == 0) {
            throw new IllegalArgumentException("Cannot generate range context steps");
        }

        return contentSteps.subList(0, overlap);
    }

    @Override
    public String toString() {
        var sb = new StringBuilder("epubcfi(/6/");

        sb.append(spinePosition);
        sb.append('!');

        if (isRange()) {
            var contextSteps = contextSteps();

            appendContentPath(sb, contextSteps, null);
            sb.append(',');
            appendContentPath(sb, contentSteps.subList(contextSteps.size(), contentSteps.size()), charOffset);
            sb.append(',');
            appendContentPath(sb, rangeEndSteps.subList(contextSteps.size(), rangeEndSteps.size()), rangeEndOffset);
        } else {
            appendContentPath(sb, contentSteps, charOffset);
        }

        sb.append(')');

        return sb.toString();
    }

}
