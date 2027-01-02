package org.booklore.util.koreader.xpointer;

import java.util.ArrayList;
import java.util.List;

public class XPointerParser {
    public boolean isXPointer(String input) {
        try {
            parse(input);
            return true;
        } catch (XPointerParseException e) {
            return false;
        }
    }

    private int parseInteger(String value) {
        // This is _some_ of an implementation of crengine's atoi function.
        // https://github.com/koreader/crengine/blob/master/crengine/src/lvstring.cpp#L1130
        value = value.trim();

        int radix = 10;

        if (value.startsWith("0x")) {
            radix = 16;
            value = value.substring(2);
        } else if (!Character.isDigit(value.charAt(0)) && value.charAt(0) != '-' && value.charAt(0) != '+') {
            throw new XPointerParseException();
        }

        try {
            return Integer.parseInt(value, radix);
        } catch (NumberFormatException e) {
            // https://github.com/koreader/crengine/blob/master/crengine/src/lvstring.cpp#L1080
            return 0;
        }
    }

    public XPointerExpression parse(String xpointer) {
        // See the Crengine implementation of this in CPP, used for reference.
        // https://github.com/koreader/crengine/blob/a459d926862ca92ce4701d2c1ecfb7244d2a2a68/crengine/src/lvtinydom.cpp#L10011

        if (xpointer.startsWith("#")) {
            // If the xpointer starts with a "#" we count the entire string as a single
            // href anchor, ignoring any text offsets.
            //
            // https://github.com/koreader/crengine/blob/a459d926862ca92ce4701d2c1ecfb7244d2a2a68/crengine/src/lvtinydom.cpp#L10080
            return XPointerExpression.ofId(xpointer.substring(1));
        }

        List<XPointerExpression.XPointerStep> steps = new ArrayList<>();
        int characterOffset = -1;

        int position = 0;
        while (position < xpointer.length()) {
            boolean isPoint = xpointer.charAt(position) == '.';
            boolean isStepIndicator = xpointer.charAt(position) == '/';

            if (!isPoint && !isStepIndicator) {
                throw new XPointerParseException();
            }

            position++;
            int tokenStart = position;

            // If the start of this is a digit, we treat it as a nth-index node or a character offset.
            if (position < xpointer.length() && Character.isDigit(xpointer.charAt(position))) {
                // Skip to the end of the digit we've gotten to.
                while (position < xpointer.length() && Character.isDigit(xpointer.charAt(position))) {
                    position++;
                }

                int value = parseInteger(xpointer.substring(tokenStart, position));

                if (isPoint) {
                    // If this is a character offset, it needs to be the end.
                    if (position != xpointer.length()) {
                        throw new XPointerParseException();
                    }

                    // If this is a point, the value always has to be zero or above.
                    if (value < 0) {
                        throw new XPointerParseException();
                    }

                    characterOffset = value;

                    // If this is the character offset we stop parsing everything after this that's
                    // not a digit.
                    break;
                } else {
                    if (value < 1) {
                        throw new XPointerParseException();
                    }

                    steps.add(new XPointerExpression.XPointerStep("nth-child()", value));
                    continue;
                }
            }

            // Skip ahead until we either hit the end of the string or we find a relevant token.
            while (
                    position < xpointer.length()
                            && "[/.".indexOf(xpointer.charAt(position)) == -1
            ) {
                position++;
            }

            if (position == tokenStart) {
                throw new XPointerParseException();
            }

            String name = xpointer.substring(tokenStart, position);
            int index = -1;

            // This is now the start of an index indicator.
            if (position < xpointer.length() && xpointer.charAt(position) == '[') {
                position++;

                tokenStart = position;

                // Skip ahead until we either hit the end of the string or we find a relevant token.
                while (
                        position < xpointer.length()
                                && "]/.".indexOf(xpointer.charAt(position)) == -1
                ) {
                    position++;
                }

                if (position == tokenStart) {
                    throw new XPointerParseException();
                }

                index = parseInteger(xpointer.substring(tokenStart, position));

                // Skip the next character - even though we haven't confirmed it's for sure `]`
                // It's _probably_ the end indicator.
                // This is how CREngine does it.
                position++;
            }

            steps.add(new XPointerExpression.XPointerStep(name, index));
        }

        return new XPointerExpression(steps, characterOffset);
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
