package org.booklore.util.koreader.xpointer;

import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

public class XPointerParser {
    private static final Pattern XPOINTER_SEPARATOR = Pattern.compile("/");

    private static final Pattern XPOINTER_PATTERN = Pattern.compile(
            """
            ^
            (?<elementPath>(/[^/.]+)*) # The element path, anything to select within the XHTML document
            (\\.(?<caret>[0-9]+))? # Text offset or child element
            $""",
            Pattern.CASE_INSENSITIVE | Pattern.COMMENTS
    );

    public boolean isXPointer(String input) {
        return XPOINTER_PATTERN.matcher(input).matches();
    }

    private XPointerExpression.XPointerStep parseStep(String step) {
        int index = -1;
        int bracket = step.indexOf('[');
        if (bracket >= 0) {
            int close = step.indexOf(']', bracket);

            if (close < 0) {
                close = step.length();
            } else if (close != step.length() - 1) {
                throw new XPointerParseException();
            }

            String numStr = step.substring(bracket + 1, close).trim();

            step = step.substring(0, bracket);

            if (numStr.isBlank()) {
                throw new XPointerParseException();
            }

            if (!Character.isDigit(numStr.charAt(0)) && numStr.charAt(0) != '-' && numStr.charAt(0) != '+') {
                throw new XPointerParseException();
            }

            try {
                index = Integer.parseInt(numStr);
            } catch (NumberFormatException e) {
                index = 0;
            }
        }

        if (step.isBlank()) {
            throw new XPointerParseException();
        } else if (Character.isDigit(step.charAt(0))) {
            try {
                int nthChildIndex = Integer.parseInt(step);

                if (nthChildIndex <= 0) {
                    throw new XPointerParseException();
                }

                return XPointerExpression.XPointerStep.nthChild(nthChildIndex);
            } catch (NumberFormatException e) {
                throw new XPointerParseException(e);
            }
        }

        return new XPointerExpression.XPointerStep(step, index);
    }

    private List<XPointerExpression.XPointerStep> parseSteps(String elementPath) {
        if (elementPath.startsWith("/")) {
            elementPath = elementPath.substring(1);
        }

        return Arrays.stream(XPOINTER_SEPARATOR.split(elementPath))
                .map(this::parseStep)
                .toList();
    }

    public XPointerExpression parse(String xpointer) {
        var matcher = XPOINTER_PATTERN.matcher(xpointer);

        if (!matcher.matches()) {
            throw new XPointerParseException();
        }

        List<XPointerExpression.XPointerStep> steps = parseSteps(
                matcher.group("elementPath")
        );
        int caret = matcher.group("caret") == null ? -1 : Integer.parseInt(matcher.group("caret"));

        return new XPointerExpression(
                steps,
                caret
        );
    }

    public static class XPointerParseException extends IllegalArgumentException {
        XPointerParseException() {
            super("Invalid XPointer");
        }

        XPointerParseException(Exception e) {
            super("Invalid XPointer", e);
        }
    }
}
