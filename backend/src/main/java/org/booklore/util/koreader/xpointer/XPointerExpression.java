package org.booklore.util.koreader.xpointer;

import java.util.Arrays;
import java.util.List;

public record XPointerExpression (
        List<XPointerStep> steps,
        int offset
) {
    private static final String DOC_FRAGMENT_TAG_NAME = "DocFragment";

    public XPointerExpression(List<XPointerStep> steps) {
        this(steps, -1);
    }

    public static XPointerExpression ofCharOffset(int offset, String... steps) {
        return new XPointerExpression(
                Arrays.stream(steps)
                        .map(step -> new XPointerStep(step, -1))
                        .toList(),
                offset
        );
    }

    public static XPointerExpression ofSteps(String... steps) {
        return ofCharOffset(-1, steps);
    }

    public static XPointerExpression ofId(String id) {
        return ofSteps("#" + id);
    }

    public static XPointerExpression empty() {
        return new XPointerExpression(List.of(), -1);
    }

    public int spineIndex() {
        // Find the first doc fragment - the index should be the spine index.
        for (var step : steps) {
            if (DOC_FRAGMENT_TAG_NAME.equalsIgnoreCase(step.name)) {
                if (step.index < 1) {
                    return 0;
                }

                return step.index - 1;
            }
        }

        return 0;
    }

    public List<XPointerStep> getDocumentSteps() {
        int index = 0;
        while (index < steps.size()) {
            index++;

            if (DOC_FRAGMENT_TAG_NAME.equalsIgnoreCase(steps.get(index - 1).name)) {
                return steps.subList(index, steps.size());
            }
        }

        return steps;
    }

    public record XPointerStep (
            String name,
            int index
    ) {
        public XPointerStep(String name) {
            this(name, -1);
        }

        public boolean isText() {
            return "text()".equals(name);
        }

        public boolean isNthChild() {
            return "nth-child()".equals(name);
        }

        public boolean isElement() {
            return name != null && !name.endsWith("()");
        }

        public boolean hasIndex() {
            return index > 0;
        }

        public static XPointerStep text() {
            return text(-1);
        }

        public static XPointerStep text(int index) {
            return new XPointerStep("text()", index);
        }

        public static XPointerStep nthChild(int index) {
            return new XPointerStep("nth-child()", index);
        }
    }

    public boolean isHref() {
        return steps != null && steps.size() == 1 && steps.getFirst().name.startsWith("#");
    }

    @Override
    public String toString() {
        if (isHref()) {
            return steps.getFirst().name;
        }

        StringBuilder sb = new StringBuilder();

        for (var step : steps) {
            sb.append("/");

            if (step.isNthChild()) {
                sb.append(step.index);
            } else {
                sb.append(step.name);

                if (step.index > 1 || DOC_FRAGMENT_TAG_NAME.equalsIgnoreCase(step.name)) {
                    sb.append("[");
                    sb.append(Math.max(step.index, 1));
                    sb.append("]");
                }
            }

        }

        if (offset >= 0) {
            sb.append(".");
            sb.append(offset);
        }

        return sb.toString();
    }
}