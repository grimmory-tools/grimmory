package org.booklore.util.koreader.cfi;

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
public class CfiBuilderTest {
    @InjectMocks
    private CfiBuilder builder;

    static final String EXAMPLE_HTML = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE html>
            <html xmlns="http://www.w3.org/1999/xhtml">
            <head><title>Chapter 1</title></head>
            <body>
                <div id="chapter1">
                    <h1>Chapter 1</h1>
                    <p>First paragraph with some text content.</p>
                    <p>Second paragraph with <bold>more</bold> text.</p>
                    <p id="p4"><span>Third</span> paragraph</p>
                    <p id="p5">Hello<!-- silly -->world</p>
                </div>
            </body>
            </html>
            """;

    static Stream<Arguments> examples() {
        return Stream.of(
                Arguments.argumentSet("header", "//div[@id='chapter1']/h1", -1, "epubcfi(/6/2!/4/2/2)"),
                Arguments.argumentSet("second paragraph", "//div[@id='chapter1']/p[position()=2]", -1, "epubcfi(/6/2!/4/2/6)"),
                Arguments.argumentSet("first text", "//div[@id='chapter1']/p/text()", -1, "epubcfi(/6/2!/4/2/4/1)"),
                Arguments.argumentSet("second text", "//div[@id='chapter1']//p[position()=2]/text()[2]", -1, "epubcfi(/6/2!/4/2/6/3)"),
                Arguments.argumentSet("text with offset", "//div[@id='chapter1']/p/text()", 10, "epubcfi(/6/2!/4/2/4/1:10)"),
                Arguments.argumentSet("text with missing text node siblings", "//p[@id='p4']/text()", 3, "epubcfi(/6/2!/4/2/8/3:3)"),
                Arguments.argumentSet("text with comment between text node siblings", "//p[@id='p5']/text()[2]", 3, "epubcfi(/6/2!/4/2/10/1:8)"),
                Arguments.argumentSet("start of text with comment between text node siblings", "//p[@id='p5']/text()[2]", 0, "epubcfi(/6/2!/4/2/10/1:5)")
        );
    }

    @ParameterizedTest
    @MethodSource("examples")
    void shouldGenerateMatchingXPath(String xpath, int offset, String expected) throws Exception {
        Document root = DocumentBuilderFactory.newDefaultInstance()
                .newDocumentBuilder()
                .parse(new ByteArrayInputStream(EXAMPLE_HTML.getBytes(StandardCharsets.UTF_8)));

        Node target = (Node) XPathFactory.newInstance()
                .newXPath()
                .evaluate(xpath, root, XPathConstants.NODE);

        assertThat(target).isNotNull();

        var locator = new DocumentLocator(0, target, offset);
        CfiExpression actual = builder.build(locator);

        assertThat(actual).isNotNull();
        assertThat(actual.toString()).isEqualTo(expected);
    }
}
