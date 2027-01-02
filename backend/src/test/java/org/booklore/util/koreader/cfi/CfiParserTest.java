package org.booklore.util.koreader.cfi;

import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.InjectMocks;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

@ExtendWith(MockitoExtension.class)
public class CfiParserTest {
    @InjectMocks
    private CfiParser cfiParser;

    static Stream<Arguments> conversions() {
        return Stream.of(
                argumentSet("Body", "epubcfi(/6/2!/4)", CfiExpression.ofSteps(2, 4)),
                argumentSet("Element", "epubcfi(/6/2!/4/2/2)", CfiExpression.ofSteps(2, 4, 2, 2)),
                argumentSet("Text Offset", "epubcfi(/6/2!/4/2/2/1:5)", CfiExpression.ofCharOffset(2, 5, 4, 2, 2, 1)),
                argumentSet("With empty path", "epubcfi(/6/2!)", CfiExpression.ofSteps(2)),
                argumentSet("With trailing step indicator", "epubcfi(/6/2!/4/)", CfiExpression.ofSteps(2, 4)),
                argumentSet(
                        "With Range",
                        "epubcfi(/6/2!/4,1:3,2:6)",
                        new CfiExpression(
                                2,
                                List.of(new CfiExpression.PathStep(4), new CfiExpression.PathStep(1)),
                                3,
                                List.of(new CfiExpression.PathStep(4), new CfiExpression.PathStep(2)),
                                6
                        )
                )
        );
    }

    @ParameterizedTest
    @MethodSource("conversions")
    void cfiToXPointer_success(String input, CfiExpression expected) {
        CfiExpression actual = cfiParser.parse(input);

        assertThat(actual).isEqualTo(expected);
    }

    static Stream<Arguments> invalid() {
        return Stream.of(
                argumentSet("Body", "invalid"),
                argumentSet("With Invalid Step", "epubcfi(/6/2!/id)"),
                argumentSet("Without end", "epubcfi(/6/2!/4"),
                argumentSet("Without spine indicator", "epubcfi(/6/2)"),
                argumentSet("Malformed", "epubcfi(malformed)")
        );
    }

    @ParameterizedTest
    @MethodSource("invalid")
    void shouldThrowWhenInvalid(String input) {
        assertThrows(IllegalArgumentException.class,
                () -> cfiParser.parse(input));
    }
}
