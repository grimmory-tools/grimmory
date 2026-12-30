package org.booklore.util.koreader.cfi;

import org.booklore.util.SecureXmlUtils;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.w3c.dom.Document;
import org.w3c.dom.Node;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@ExtendWith(MockitoExtension.class)
public class CfiResolverTest {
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
                        <p class="foo">
                            <span class="foo">
                            <img />
                            </span>
                            Third <span>paragraph with</span> <bold id="text">lots</bold> of <span>inline</span> elements.
                        </p>
                        <p><span>Fourth</span> paragraph</p>
                        <p><!-- with a comment -->Fifth Paragraph</p>
                        <p>Hello<!-- silly -->world</p>
                    </div>
                </body>
            </html>
            """;

    @Spy
    CfiParser parser = new CfiParser();

    @InjectMocks
    CfiResolver resolver;

    private Document getDocument(String html) throws Exception {
        return SecureXmlUtils.createSecureDocumentBuilder(true)
                .parse(new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    void shouldResolveDirectNodeReference() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofSteps(4, 4, 2, 4));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getNodeType()).isEqualTo(Node.ELEMENT_NODE);
        assertThat(actual.node().getTextContent()).isEqualTo("Content of chapter two.");
    }

    @Test
    void shouldResolveSecondNode() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofSteps(4, 4, 2, 6));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getNodeType()).isEqualTo(Node.ELEMENT_NODE);
        assertThat(actual.node().getTextContent()).contains("Second paragraph");
    }

    @Test
    void shouldResolveAgainstText() throws Exception {
        var actual = resolver.resolve(
                getDocument(EXAMPLE_HTML),
                CfiExpression.ofSteps(4, 4, 2, 2, 1)
        );

        assertThat(actual).isNotNull();
        assertThat(actual.node().getTextContent()).isEqualTo("Chapter 2");
        assertThat(actual.offset()).isEqualTo(-1);
    }

    @Test
    void shouldResolveTextOffset() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofCharOffset(4, 5, 4, 2, 8, 3));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getNodeType()).isEqualTo(Node.TEXT_NODE);
        assertThat(actual.node().getTextContent().trim()).isEqualTo("Third");
    }

    @Test
    void shouldResolveTextBetweenElements() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofSteps(4, 4, 2, 8, 7));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getNodeType()).isEqualTo(Node.TEXT_NODE);
        assertThat(actual.node().getTextContent()).isEqualTo(" of ");
    }

    @Test
    void shouldResolveTextWithMissingTextNodes() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofSteps(2, 4, 2, 10, 3));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getNodeType()).isEqualTo(Node.TEXT_NODE);
        assertThat(actual.node().getTextContent()).isEqualTo(" paragraph");
    }

    @Test
    void shouldResolveTextWithComment() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofSteps(2, 4, 2, 12, 1));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getNodeType()).isEqualTo(Node.TEXT_NODE);
        assertThat(actual.node().getTextContent()).isEqualTo("Fifth Paragraph");
    }

    @Test
    void shouldResolveMultipleTextNodeSiblings() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofCharOffset(2, 5, 4, 2, 14, 1));

        assertThat(actual).isNotNull();
        assertThat(actual.node().getNodeType()).isEqualTo(Node.TEXT_NODE);
        assertThat(actual.node().getTextContent()).isEqualTo("world");
        assertThat(actual.offset()).isEqualTo(0);
    }

    @Test
    void shouldClampOffsetToTextNodeLength() throws Exception {
        var actual = resolver.resolve(getDocument(EXAMPLE_HTML), CfiExpression.ofCharOffset(2, 400, 4, 2, 14, 1));

        assertThat(actual).isNotNull();
        assertThat(actual.offset()).isEqualTo(5);
    }

    @Test
    void shouldThrowWhenResolveToMissingTextNode() throws Exception {
        var document = getDocument(EXAMPLE_HTML);
        var expression = CfiExpression.ofSteps(2, 4, 2, 10, 1);

        assertThatThrownBy(() -> resolver.resolve(document, expression))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Cannot find child 1");
    }
}
