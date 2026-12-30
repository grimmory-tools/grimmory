package org.booklore.util.koreader.xpointer;

import org.booklore.util.koreader.DocumentLocator;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.InjectMocks;
import org.mockito.junit.jupiter.MockitoExtension;
import org.w3c.dom.Document;
import org.w3c.dom.Node;

import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

@ExtendWith(MockitoExtension.class)
public class XPointerBuilderTest {
    @InjectMocks private XPointerBuilder builder;

    static final String EXAMPLE_HTML = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE html>
            <html xmlns="http://www.w3.org/1999/xhtml">
            <head><title>Chapter 1</title></head>
            <body>
                <div id="chapter1">
                    <h1>Chapter 1</h1>
                    <p>First paragraph with some text content.</p>
                    <p>Second paragraph with more text.</p>
                </div>
            </body>
            </html>
            """;

    static Stream<Arguments> xpathXpointerExamples() {
        return Stream.of(
                Arguments.argumentSet("id referenced element", "//div[@id='chapter1']", -1, "#chapter1"),
                Arguments.argumentSet("id referenced element with offset", "//div[@id='chapter1']", 10, "#chapter1.10"),
                Arguments.argumentSet("header", "//div[@id='chapter1']/h1", -1, "/body/DocFragment[1]/body/div/h1"),
                Arguments.argumentSet("second paragraph", "//div[@id='chapter1']/p[position()=2]", -1, "/body/DocFragment[1]/body/div/p[2]"),
                Arguments.argumentSet("text", "//div[@id='chapter1']/p/text()[1]", -1, "/body/DocFragment[1]/body/div/p/text()")
        );
    }

    @ParameterizedTest
    @MethodSource("xpathXpointerExamples")
    void shouldGenerateMatchingXPath(String xpath, int offset, String expected) throws Exception {
        Document root = DocumentBuilderFactory.newDefaultInstance()
                .newDocumentBuilder()
                .parse(new ByteArrayInputStream(EXAMPLE_HTML.getBytes(StandardCharsets.UTF_8)));

        Node target = (Node) XPathFactory.newInstance()
                .newXPath()
                .evaluate(xpath, root, XPathConstants.NODE);

        assertThat(target).isNotNull();

        var locator = new DocumentLocator(0, target, offset);
        XPointerExpression actual = builder.build(locator);

        assertThat(actual).isNotNull();
        assertThat(actual.toString()).isEqualTo(expected);
    }
}