package org.booklore.util.koreader.xpointer;

import org.booklore.util.SecureXmlUtils;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.w3c.dom.Document;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@ExtendWith(MockitoExtension.class)
public class XPointerResolverTest {
    final String EXAMPLE_HTML = """
            <html>
                <head>
                </head>
                <body>
                    <div id="chapter2">
                        <h1>Chapter 2</h1>
                        <p>Content of chapter <code>two</code>.</p>
                        <p>
                            Second paragraph
                            with
                            <bold>more</bold> text.
                        </p>
                        <p class="foo"><span class="foo">
                            <img />
                            </span>Third <span>paragraph with</span> <bold id="text">lots</bold> of <span>inline</span> elements.
                        </p>
                    </div>
                </body>
            </html>
            """;

    @InjectMocks
    XPointerResolver resolver;

    private Document getDocument(String html) throws Exception {
        return SecureXmlUtils.createSecureDocumentBuilder(true)
                .parse(new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    void shouldResolveDirectNodeReference() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), XPointerExpression.ofSteps("body", "div", "p"));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getTextContent()).isEqualTo("Content of chapter two.");
    }

    @Test
    void shouldResolveSecondNode() throws Exception {
        var actual = resolver.resolve(
                getDocument(EXAMPLE_HTML),
                new XPointerExpression(
                        List.of(
                                new XPointerExpression.XPointerStep("body"),
                                new XPointerExpression.XPointerStep("div"),
                                new XPointerExpression.XPointerStep("p", 2),
                                XPointerExpression.XPointerStep.text()
                        )
                )
        );

        assertThat(actual).isNotNull();
        assertThat(actual.node().getTextContent()).contains("Second paragraph");
    }

    @Test
    void shouldResolveAgainstText() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), XPointerExpression.ofSteps("body", "div", "p", "text()"));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getTextContent()).isEqualTo("Content of chapter ");
        assertThat(actual.offset()).isEqualTo(-1);
    }

    @Test
    void shouldResolveTextOffset() throws Exception {
        var actual = resolver.resolve(
                getDocument(EXAMPLE_HTML),
                new XPointerExpression(
                        List.of(
                            new XPointerExpression.XPointerStep("body"),
                            new XPointerExpression.XPointerStep("div"),
                            new XPointerExpression.XPointerStep("p", 3),
                            XPointerExpression.XPointerStep.text()
                        ),
                        3
                )
        );

        assertThat(actual).isNotNull();
        assertThat(actual.node().getTextContent()).isEqualTo("Third ");
    }

    @Test
    void shouldResolveTextBetweenElements() throws Exception {
        var actual = resolver.resolve(
                getDocument(EXAMPLE_HTML),
                new XPointerExpression(
                        List.of(
                                new XPointerExpression.XPointerStep("body"),
                                new XPointerExpression.XPointerStep("div"),
                                new XPointerExpression.XPointerStep("p", 3),
                                XPointerExpression.XPointerStep.text(3)
                        ),
                        3
                )
        );

        assertThat(actual).isNotNull();
        assertThat(actual.node().getTextContent()).isEqualTo(" of ");
    }

    @Test
    void shouldResolveById() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), XPointerExpression.ofId("text"));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getTextContent()).isEqualTo("lots");
    }
}