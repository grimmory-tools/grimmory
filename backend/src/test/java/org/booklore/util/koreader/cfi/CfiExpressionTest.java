package org.booklore.util.koreader.cfi;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

public class CfiExpressionTest {
    @Test
    void shouldRenderCfi() {
        var expression = CfiExpression.ofSteps(2, 4, 2, 1);

        assertThat(expression).hasToString("epubcfi(/6/2!/4/2/1)");
    }

    @Test
    void shouldRenderCfiWithId() {
        var expression = new CfiExpression(
                2,
                List.of(
                        new CfiExpression.PathStep(4, "chapter01"),
                        new CfiExpression.PathStep(2),
                        new CfiExpression.PathStep(1)
                )
        );

        assertThat(expression).hasToString("epubcfi(/6/2!/4[chapter01]/2/1)");
    }

    @Test
    void shouldRenderCfiWithOffset() {
        var expression = CfiExpression.ofCharOffset(2, 5, 4, 2, 1);

        assertThat(expression).hasToString("epubcfi(/6/2!/4/2/1:5)");
    }

    @Test
    void shouldRenderRange() {
        var expression = new CfiExpression(
                2,
                List.of(new CfiExpression.PathStep(4), new CfiExpression.PathStep(2), new CfiExpression.PathStep(1)),
                5,
                List.of(new CfiExpression.PathStep(4), new CfiExpression.PathStep(3), new CfiExpression.PathStep(2)),
                10
        );

        assertThat(expression).hasToString("epubcfi(/6/2!/4,/2/1:5,/3/2:10)");
    }

    @Test
    void shouldRenderRangeMiniumOverlap() {
        var expression = new CfiExpression(
                2,
                List.of(new CfiExpression.PathStep(4), new CfiExpression.PathStep(2), new CfiExpression.PathStep(1)),
                5,
                List.of(new CfiExpression.PathStep(4), new CfiExpression.PathStep(2), new CfiExpression.PathStep(1)),
                10
        );

        assertThat(expression).hasToString("epubcfi(/6/2!/4/2,/1:5,/1:10)");
    }

    @Test
    void shouldThrowWhenNoPossibleOverlapDuringRenderRange() {
        var expression = new CfiExpression(
                2,
                List.of(new CfiExpression.PathStep(4)),
                5,
                List.of(new CfiExpression.PathStep(4)),
                10
        );

        assertThatThrownBy(expression::toString)
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Cannot generate range context steps");
    }
}
