package org.booklore.util.koreader.xpointer;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

public class XPointerParserTest {
    @Test
    void shouldAcceptJustTextOffset() {
        var parser = new XPointerParser();

        var actual = parser.parse(".1");
        var steps = actual.steps();

        assertThat(steps).hasSize(0);
        assertThat(actual.offset()).isEqualTo(1);
    }

    @Test
    void shouldAcceptSimpleNamedStep() {
        var parser = new XPointerParser();

        var actual = parser.parse("/a");
        var steps = actual.steps();

        assertThat(steps).hasSize(1);
        assertThat(steps.getFirst()).isEqualTo(
                new XPointerExpression.XPointerStep("a", -1)
        );
    }

    @Test
    void shouldAcceptNamedStepWithIndex() {
        var parser = new XPointerParser();

        var actual = parser.parse("/a[2]");
        var steps = actual.steps();

        assertThat(steps).hasSize(1);

        assertThat(steps.getFirst()).isEqualTo(
                new XPointerExpression.XPointerStep("a", 2)
        );
    }

    @Test
    void shouldAcceptNthChild() {
        var parser = new XPointerParser();

        var actual = parser.parse("/5");
        var steps = actual.steps();

        assertThat(steps).hasSize(1);
        assertThat(steps.getFirst()).isEqualTo(
            XPointerExpression.XPointerStep.nthChild(5)
        );
    }

    @Test
    void shouldAcceptLeadingZeroesNthChild() {
        var parser = new XPointerParser();

        var actual = parser.parse("/001");
        var steps = actual.steps();

        assertThat(steps).hasSize(1);
        assertThat(steps.getFirst()).isEqualTo(
                XPointerExpression.XPointerStep.nthChild(1)
        );
    }

    static Stream<Arguments> indexFormats() {
        return Stream.of(
                argumentSet("Normal", "/p[1]", 1),
                argumentSet("Negative", "/p[-1]", -1),
                argumentSet("Positive", "/p[+1]", 1),
                argumentSet("Hex", "/p[0xAB]", 171),
                argumentSet("Leading Zeroes", "/p[001]", 1),
                argumentSet("Trailing Garbage", "/p[1example]", 0),
                argumentSet("Multiple Digits", "/p[12345]", 12345),
                argumentSet("Overflow", "/p[2147483648]", 0),
                argumentSet("With spaces", "/p[   1   ]", 1)
        );
    }

    @ParameterizedTest
    @MethodSource("indexFormats")
    void shouldParseIndex(String input, int expected) {
        var parser = new XPointerParser();

        var parsed = parser.parse(input);
        var steps = parsed.steps();
        var actual = steps.getFirst().index();

        assertThat(actual).isEqualTo(expected);
    }

    @Test
    void shouldParseValidMalformedXPointer() {
        var parser = new XPointerParser();

        var actual = parser.parse("/p[2//p[1..3");
        var steps = actual.steps();

        assertThat(steps).hasSize(2);
        assertThat(steps).isEqualTo(List.of(
                new XPointerExpression.XPointerStep("p", 2),
                new XPointerExpression.XPointerStep("p", 1)
        ));
        assertThat(actual.offset()).isEqualTo(3);
    }

    @Test
    void shouldAcceptAlternativeSeparator() {
        var parser = new XPointerParser();

        var actual = parser.parse("/a.b");
        var steps = actual.steps();

        assertThat(steps).isEqualTo(List.of(
                new XPointerExpression.XPointerStep("a", -1),
                new XPointerExpression.XPointerStep("b", -1)
        ));
    }

    static Stream<Arguments> nonDelimiterCharactersAsName() {
        return Stream.of(
                argumentSet("Allows #", "#example"),
                argumentSet("Namespaced Elements", "dc:title"),
                argumentSet("Non-first-character-digits", "a1"),
                argumentSet("Underscores and Dashes", "a_1-2"),
                argumentSet("Non-ASCII", "サンプルタグ"),
                argumentSet("Dash One (Not nth-child)", "-1"),
                argumentSet("Text indicator", "text()")
        );
    }

    @ParameterizedTest
    @MethodSource("nonDelimiterCharactersAsName")
    void shouldAcceptAnyNonDelimiterCharactersAsName(String input) {
        var parser = new XPointerParser();

        var actual = parser.parse("/" + input);

        assertThat(actual.steps()).isEqualTo(List.of(new XPointerExpression.XPointerStep(input, -1)));
    }

    static Stream<Arguments> invalidXPointers() {
        return Stream.of(
                argumentSet("Nothing between step indicator and index indicator", "/["),
                argumentSet("Just a step indicator", "/"),
                argumentSet("Doubled up step indicator", "//"),
                argumentSet("Doubled up step indicator between tag names", "/p//p"),
                argumentSet("Unexpected character right after index", "/p[1]p"),
                argumentSet("Unexpected character after odd index end", "/p[3.3"),
                argumentSet("Just a dot", "."),
                argumentSet("No prefix", "p[1]"),
                argumentSet("No tag name", "/[1]"),
                argumentSet("Index start indicator multiple times", "/p[]1]"),
                argumentSet("Non-numeric Index", "/p[i]"),
                argumentSet("Non-integer Index", "/p[1.5]"),
                argumentSet("Fractional Index", "/p[1/5]"),
                argumentSet("Invalid tag name", "/./p"),
                argumentSet("Zero nth-child", "/0"),
                argumentSet("Starting with a number", "/2p"),
                argumentSet("Trailing step indicator", "/p/"),
                argumentSet("Caret only non-last step", ".2/text()"),
                argumentSet("Caret on non-last step", "/p.2/text()")
        );
    }

    @ParameterizedTest
    @MethodSource("invalidXPointers")
    void shouldRejectInvalidXPointers(String xpointer) {
        var parser = new XPointerParser();

        assertThrows(XPointerParser.XPointerParseException.class, () -> parser.parse(xpointer));
    }
}