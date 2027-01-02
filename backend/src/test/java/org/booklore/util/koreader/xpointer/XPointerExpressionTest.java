package org.booklore.util.koreader.xpointer;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

public class XPointerExpressionTest {
    @Test
    void shouldRenderXPointer() {
        var expression = XPointerExpression.ofSteps("body", "DocFragment", "body", "p");

        assertThat(expression).hasToString("/body/DocFragment[1]/body/p");
    }

    @Test
    void shouldRenderXPointerWithOffset() {
        var expression = new XPointerExpression(
                List.of(
                        new XPointerExpression.XPointerStep("body"),
                        new XPointerExpression.XPointerStep("DocFragment"),
                        new XPointerExpression.XPointerStep("body"),
                        XPointerExpression.XPointerStep.text()
                ),
                10
        );

        assertThat(expression).hasToString("/body/DocFragment[1]/body/text().10");
    }

    @Test
    void shouldRenderXPointerWithIndex() {
        var expression = new XPointerExpression(
                List.of(
                        new XPointerExpression.XPointerStep("body"),
                        new XPointerExpression.XPointerStep("DocFragment", 4),
                        new XPointerExpression.XPointerStep("body"),
                        new XPointerExpression.XPointerStep("p", 3),
                        XPointerExpression.XPointerStep.text(3)
                ),
                2
        );

        assertThat(expression).hasToString("/body/DocFragment[4]/body/p[3]/text()[3].2");
    }

    @Test
    void shouldRenderXPointerWithNthChild() {
        var expression = new XPointerExpression(
                List.of(
                        new XPointerExpression.XPointerStep("body"),
                        new XPointerExpression.XPointerStep("DocFragment"),
                        new XPointerExpression.XPointerStep("body"),
                        XPointerExpression.XPointerStep.nthChild(4)
                )
        );

        assertThat(expression).hasToString("/body/DocFragment[1]/body/4");
    }

    @Test
    void shouldRenderHref() {
        var expression = XPointerExpression.ofId("example");

        assertThat(expression).hasToString("#example");
    }
}
