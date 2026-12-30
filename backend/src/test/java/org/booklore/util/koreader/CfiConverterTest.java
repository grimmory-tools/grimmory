package org.booklore.util.koreader;

import org.jsoup.Jsoup;
import org.jsoup.helper.W3CDom;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.w3c.dom.Document;

import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

class CfiConverterTest {

    private Document simpleDocument;
    private Document complexDocument;

    @BeforeEach
    void setUp() {
        // Simple HTML document for basic tests
        simpleDocument = W3CDom.convert(Jsoup.parse("""
                <!DOCTYPE html>
                <html>
                <body>
                    <div id="chapter1">
                        <p>First paragraph with some text.</p>
                        <p>Second paragraph with more text.</p>
                    </div>
                    <div id="chapter2">
                        <p>Third paragraph.</p>
                        <p><!-- Example -->Fourth Paragraph</p>
                        <p><span>Fifth</span> Paragraph</p>
                        <p><img /></p>
                    </div>
                </body>
                </html>
                """));

        // Complex HTML document with nested elements
        complexDocument = W3CDom.convert(Jsoup.parse("""
                <!DOCTYPE html>
                <html>
                <body>
                    <section>
                        <div class="content">
                            <h1>Chapter Title</h1>
                            <p>This is <em>emphasized</em> and <strong>bold</strong> text.</p>
                            <p>Another paragraph with <span class="highlight">highlighted</span> content.</p>
                        </div>
                        <div class="sidebar">
                            <p>Sidebar content here.</p>
                        </div>
                    </section>
                    <section>
                        <div>
                            <p>Second section paragraph.</p>
                        </div>
                    </section>
                </body>
                </html>
                """));
    }

    @Nested
    class ExtractSpineIndexTests {
        static Stream<Arguments> spineExtractionExamples() {
            return Stream.of(
                    argumentSet("From XPointer Spine Index 5", "/body/DocFragment[6]/body/div/p", 5),
                    argumentSet("From XPointer Spine Index 1", "/body/DocFragment[2]/body/div/p", 1),
                    argumentSet("From XPointer Spine Index 0", "/body/DocFragment[1]/body/div/p", 0),
                    argumentSet("From XPointer with Text Offset", "/body/DocFragment[5]/body/p/text().42", 4),
                    argumentSet("From XPointer with Text Index and Offset", "/body/DocFragment[5]/body/p/text()[2].42", 4),
                    argumentSet("From XPointer with Body Index", "/body[1]/DocFragment[5]/body", 4),
                    argumentSet("From XPointer without DocFragment Index", "/body/DocFragment/body", 0),
                    argumentSet("From CFI Spine Index 5", "epubcfi(/6/12!/4/2)", 5),
                    argumentSet("From CFI Spine Index 1", "epubcfi(/6/4!/4/2)", 1),
                    argumentSet("From CFI Spine Index 0", "epubcfi(/6/2!/4/2)", 0)
            );
        }

        @ParameterizedTest
        @MethodSource("spineExtractionExamples")
        void extractSpineIndex_expectedValues(String input, int expected) {
            int actual = CfiConverter.extractSpineIndex(input);
            assertEquals(expected, actual);
        }

        @ParameterizedTest
        @NullAndEmptySource
        @ValueSource(strings = {"  ", "\t", "\n"})
        void extractSpineIndex_nullOrEmpty_throwsException(String input) {
            assertThrows(IllegalArgumentException.class,
                    () -> CfiConverter.extractSpineIndex(input));
        }

        @ParameterizedTest
        @ValueSource(strings = {
                "invalid/path/here",
                "epubcfi(malformed)",
        })
        void extractSpineIndex_invalidFormat_throwsException(String input) {
            assertThrows(IllegalArgumentException.class,
                    () -> CfiConverter.extractSpineIndex(input));
        }
    }

    @Nested
    class XPointerToCfiTests {
        static Stream<Arguments> conversions() {
            return Stream.of(
                    argumentSet("Simple Target", 0, "/body/DocFragment[1]/body/div[1]/p[1]", "epubcfi(/6/2!/4/2/2)"),
                    argumentSet("Text", 0, "/body/DocFragment[1]/body/div[1]/p[1]/text()", "epubcfi(/6/2!/4/2/2/1)"),
                    argumentSet("Text with Offset", 0, "/body/DocFragment[1]/body/div[1]/p[1]/text().2", "epubcfi(/6/2!/4/2/2/1:2)"),
                    argumentSet("First Text with Offset", 0, "/body/DocFragment[1]/body/div[1]/p[1]/text()[1].2", "epubcfi(/6/2!/4/2/2/1:2)"),
                    argumentSet("Body", 0, "/body/DocFragment[1]/body", "epubcfi(/6/2!/4)"),
                    argumentSet("Node with Node Offset", 0, "/body/DocFragment[1]/body/div.4", "epubcfi(/6/2!/4/2)"),
                    argumentSet("Redundant Body Offset", 0, "/body[1]/DocFragment[1]/body", "epubcfi(/6/2!/4)"),
                    argumentSet("DocFragment without match counter", 0, "/body/DocFragment/body/div.4", "epubcfi(/6/2!/4/2)"),
                    argumentSet("Different Spine Index", 3, "/body/DocFragment[4]/body", "epubcfi(/6/8!/4)")
            );
        }

        @ParameterizedTest
        @MethodSource("conversions")
        void shouldSupportConversions(int spineIndex, String xpointer, String expected) {
            CfiConverter converter = new CfiConverter(simpleDocument, spineIndex);

            String actual = converter.xPointerToCfi(xpointer);

            assertEquals(expected, actual);
        }

        @Test
        void xPointerToCfi_rangeWithStartAndEnd() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String startXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().0";
            String endXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().10";

            String cfi = converter.xPointerToCfi(startXPointer, endXPointer);

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
        }

        @Test
        void xPointertoCfi_spineIndexMismatch_throwsException() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String cfi = "/body/DocFragment[2]/body/div"; // Spine index 1, but converter is 0

            assertThrows(IllegalArgumentException.class,
                    () -> converter.xPointerToCfi(cfi));
        }

        @Test
        void xPointerToCfi_invalidPath_throwsException() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);

            assertThrows(IllegalArgumentException.class,
                    () -> converter.xPointerToCfi("/invalid/path"));
        }
    }

    @Nested
    class CfiToXPointerTests {
        static Stream<Arguments> conversions() {
            return Stream.of(
                    argumentSet("Body", 0, "epubcfi(/6/2!/4)", "/body/DocFragment[1]/body"),
                    argumentSet("Element", 0, "epubcfi(/6/2!/4/2/2)", "/body/DocFragment[1]/body/div/p"),
                    argumentSet("Text Offset", 0, "epubcfi(/6/2!/4/2/2/1:5)", "/body/DocFragment[1]/body/div/p/text().5"),
                    // The following are backwards compatibility which we can eventually migrate away from.
                    // These drift from the CFI spec and should not be supported in the future.
                    argumentSet("Text Offset on an Element", 0, "epubcfi(/6/2!/4/2/2:5)", "/body/DocFragment[1]/body/div/p/text().5"),
                    argumentSet("Text Offset on an Element with comment first child", 0, "epubcfi(/6/2!/4/4/4:5)", "/body/DocFragment[1]/body/div[2]/p[2]/text().5"),
                    argumentSet("Text Offset on an Element without text node first child", 0, "epubcfi(/6/2!/4/4/6:5)", "/body/DocFragment[1]/body/div[2]/p[3]/span/text().5"),
                    argumentSet("Text Offset on an Element without text node", 0, "epubcfi(/6/2!/4/4/8:5)", "/body/DocFragment[1]/body/div[2]/p[4]")
            );
        }

        @ParameterizedTest
        @MethodSource("conversions")
        void cfiToXPointer_success(int spineIndex, String input, String expected) {
            CfiConverter converter = new CfiConverter(
                    simpleDocument,
                    spineIndex
            );

            XPointerResult actual = converter.cfiToXPointer(input);

            assertEquals(expected, actual.getXpointer());
            assertEquals(expected, actual.getPos0());
            assertEquals(expected, actual.getPos1());
        }

        @Test
        void cfiToXPointer_spineIndexMismatch_throwsException() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String cfi = "epubcfi(/6/4!/4/2)"; // Spine index 1, but converter is 0

            assertThrows(IllegalArgumentException.class,
                    () -> converter.cfiToXPointer(cfi));
        }

        @Test
        void cfiToXPointer_convertsRange() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);

            String cfi = "epubcfi(/6/2!/4/2,/1:3,/1:6)";

            var actual = converter.cfiToXPointer(cfi);

            assertEquals("/body/DocFragment[1]/body/div/text().3", actual.getXpointer());
            assertEquals("/body/DocFragment[1]/body/div/text().3", actual.getPos0());
            assertEquals("/body/DocFragment[1]/body/div/text().6", actual.getPos1());
        }

        @ParameterizedTest
        @ValueSource(strings={
                "invalid",
                "epubcfi(malformed)",
        })
        void cfiToXPointer_invalidCfiFormat_throwsException(String input) {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);

            assertThrows(IllegalArgumentException.class,
                    () -> converter.cfiToXPointer(input));
        }
    }

    @Nested
    class ValidationTests {

        @Test
        void validateCfi_validCfi_returnsTrue() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String cfi = "epubcfi(/6/2!/4/2)";

            assertTrue(converter.validateCfi(cfi));
        }

        @ParameterizedTest
        @ValueSource(strings={
                "invalid",
                "epubcfi(malformed)",
        })
        void validateCfi_invalidCfi_returnsFalse(String cfi) {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);

            assertFalse(converter.validateCfi(cfi));
        }

        @Test
        void validateCfi_wrongSpineIndex_returnsFalse() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String cfi = "epubcfi(/6/10!/4/2)"; // Spine index 4, converter is 0

            assertFalse(converter.validateCfi(cfi));
        }

        @Test
        void validateXPointer_validXPointer_returnsTrue() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String xpointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            assertTrue(converter.validateXPointer(xpointer));
        }

        @ParameterizedTest
        @ValueSource(strings={
                "/invalid/path",
                "not-an-xpointer",
        })
        void validateXPointer_invalidXPointer_returnsFalse(String xpointer) {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            assertFalse(converter.validateXPointer(xpointer));
        }

        @Test
        void validateXPointer_withPos1_returnsTrue() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String pos0 = "/body/DocFragment[1]/body/div[1]/p[1]/text().0";
            String pos1 = "/body/DocFragment[1]/body/div[1]/p[1]/text().10";

            assertTrue(converter.validateXPointer(pos0));
            assertTrue(converter.validateXPointer(pos1));
        }
    }

    @Nested
    class NormalizeProgressXPointerTests {

        @Test
        void normalizeProgressXPointer_removesTextOffset() {
            String xpointer = "/body/DocFragment[1]/body/div/p/text().42";

            String result = CfiConverter.normalizeProgressXPointer(xpointer);

            assertEquals("/body/DocFragment[1]/body/div/p", result);
        }

        @Test
        void normalizeProgressXPointer_removesNodeOffset() {
            String xpointer = "/body/DocFragment[1]/body/div/p.5";

            String result = CfiConverter.normalizeProgressXPointer(xpointer);

            assertEquals("/body/DocFragment[1]/body/div/p", result);
        }

        @Test
        void normalizeProgressXPointer_noChangesNeeded() {
            String xpointer = "/body/DocFragment[1]/body/div/p";

            String result = CfiConverter.normalizeProgressXPointer(xpointer);

            assertEquals("/body/DocFragment[1]/body/div/p", result);
        }

        @Test
        void normalizeProgressXPointer_nullInput_returnsNull() {
            assertNull(CfiConverter.normalizeProgressXPointer(null));
        }

        @ParameterizedTest
        @CsvSource({
                "/body/DocFragment[1]/body/text().0, /body/DocFragment[1]/body",
                "/body/DocFragment[3]/body/section/div/p/text().100, /body/DocFragment[3]/body/section/div/p",
                "/body/DocFragment[1]/body/div[2]/p[3]/text().5, /body/DocFragment[1]/body/div[2]/p[3]",
                "/body/DocFragment[1]/body/div[2]/p[3]/text()[1].5, /body/DocFragment[1]/body/div[2]/p[3]"
        })
        void normalizeProgressXPointer_variousInputs(String input, String expected) {
            assertEquals(expected, CfiConverter.normalizeProgressXPointer(input));
        }
    }

    @Nested
    class ComplexDocumentTests {

        @Test
        void xPointerToCfi_nestedElements() {
            CfiConverter converter = new CfiConverter(complexDocument, 0);
            String xpointer = "/body/DocFragment[1]/body/section[1]/div[1]/p[1]";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
        }

        @Test
        void xPointerToCfi_deeplyNestedElement() {
            CfiConverter converter = new CfiConverter(complexDocument, 0);
            String xpointer = "/body/DocFragment[1]/body/section[1]/div[1]/h1";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
        }

        @Test
        void xPointerToCfi_secondSection() {
            CfiConverter converter = new CfiConverter(complexDocument, 0);
            String xpointer = "/body/DocFragment[1]/body/section[2]/div/p";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
        }
    }

    @Nested
    class RoundTripTests {

        @Test
        void roundTrip_xPointerToCfiAndBack() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String originalXPointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            String cfi = converter.xPointerToCfi(originalXPointer);
            XPointerResult result = converter.cfiToXPointer(cfi);

            assertNotNull(result.getXpointer());
            // The path should resolve to the same element, though format may differ
            assertTrue(result.getXpointer().contains("/body/DocFragment[1]/body"));
        }

        @Test
        void roundTrip_cfiToXPointerAndBack() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String originalCfi = "epubcfi(/6/2!/4/2/2)";

            XPointerResult xpointerResult = converter.cfiToXPointer(originalCfi);
            String cfi = converter.xPointerToCfi(xpointerResult.getXpointer());

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
            assertTrue(cfi.contains("/6/2!")); // Same spine index
        }
    }

    @Nested
    class EdgeCaseTests {

        @Test
        void constructor_withDefaultSpineIndex() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);

            // Should work with spine index 0
            String xpointer = "/body/DocFragment[1]/body/div[1]/p[1]";
            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.contains("/6/2!")); // Default spine index 0
        }

        @Test
        void xPointerToCfi_elementWithoutIndex() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            // Using tag without index (implicit [1])
            String xpointer = "/body/DocFragment[1]/body/div/p";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
        }

        @Test
        void xPointerToCfi_largeSpineIndex() {
            CfiConverter converter = new CfiConverter(simpleDocument, 99);
            String xpointer = "/body/DocFragment[100]/body/div[1]/p[1]";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.contains("/6/200!")); // Spine index 99 = step 200
        }

        @Test
        void xPointerResult_allFieldsPopulated() {
            CfiConverter converter = new CfiConverter(simpleDocument, 0);
            String cfi = "epubcfi(/6/2!/4/2/2)";

            XPointerResult result = converter.cfiToXPointer(cfi);

            assertNotNull(result.getXpointer());
            assertNotNull(result.getPos0());
            assertNotNull(result.getPos1());
        }
    }
}
