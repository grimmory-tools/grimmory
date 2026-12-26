package org.booklore.util.koreader;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;

class CfiConverterTest {

    private Document simpleDocument;
    private Document complexDocument;

    @BeforeEach
    void setUp() {
        // Simple HTML document for basic tests
        simpleDocument = Jsoup.parse("""
                <!DOCTYPE html>
                <html>
                <body>
                    <div id="chapter1">
                        <p>First paragraph with some text.</p>
                        <p>Second paragraph with more text.</p>
                    </div>
                    <div id="chapter2">
                        <p>Third paragraph.</p>
                    </div>
                </body>
                </html>
                """);

        // Complex HTML document with nested elements
        complexDocument = Jsoup.parse("""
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
                """);
    }

    @Nested
    class ExtractSpineIndexTests {

        @Test
        void extractSpineIndex_fromCfi_spineIndex0() {
            String cfi = "epubcfi(/6/2!/4/2)";
            int result = CfiConverter.extractSpineIndex(cfi);
            assertEquals(0, result);
        }

        @Test
        void extractSpineIndex_fromCfi_spineIndex1() {
            String cfi = "epubcfi(/6/4!/4/2)";
            int result = CfiConverter.extractSpineIndex(cfi);
            assertEquals(1, result);
        }

        @Test
        void extractSpineIndex_fromCfi_spineIndex5() {
            String cfi = "epubcfi(/6/12!/4/2:10)";
            int result = CfiConverter.extractSpineIndex(cfi);
            assertEquals(5, result);
        }

        @Test
        void extractSpineIndex_fromXPointer_spineIndex0() {
            String xpointer = "/body/DocFragment[1]/body/div/p";
            int result = CfiConverter.extractSpineIndex(xpointer);
            assertEquals(0, result);
        }

        @Test
        void extractSpineIndex_fromXPointer_spineIndex2() {
            String xpointer = "/body/DocFragment[3]/body/section/div/p";
            int result = CfiConverter.extractSpineIndex(xpointer);
            assertEquals(2, result);
        }

        @Test
        void extractSpineIndex_fromXPointer_withTextOffset() {
            String xpointer = "/body/DocFragment[5]/body/p/text().42";
            int result = CfiConverter.extractSpineIndex(xpointer);
            assertEquals(4, result);
        }

        @Test
        void extractSpineIndex_fromXPointer_withTextMultipleOffset() {
            String xpointer = "/body/DocFragment[5]/body/p/text()[1].42";
            int result = CfiConverter.extractSpineIndex(xpointer);
            assertEquals(4, result);
        }

        @Test
        void extractSpineIndex_fromXPointer_withBodyOffsets() {
            String xpointer = "/body[1]/DocFragment[5]/body/p/text().42";
            int result = CfiConverter.extractSpineIndex(xpointer);
            assertEquals(4, result);
        }

        @ParameterizedTest
        @NullAndEmptySource
        @ValueSource(strings = {"  ", "\t", "\n"})
        void extractSpineIndex_nullOrEmpty_throwsException(String input) {
            assertThrows(IllegalArgumentException.class,
                    () -> CfiConverter.extractSpineIndex(input));
        }

        @Test
        void extractSpineIndex_invalidFormat_throwsException() {
            assertThrows(IllegalArgumentException.class,
                    () -> CfiConverter.extractSpineIndex("invalid/path/here"));
        }

        @Test
        void extractSpineIndex_malformedCfi_throwsException() {
            assertThrows(IllegalArgumentException.class,
                    () -> CfiConverter.extractSpineIndex("epubcfi(malformed)"));
        }
    }

    @Nested
    class XPointerToCfiTests {
        static Stream<Arguments> conversions() {
            return Stream.of(
                    Arguments.argumentSet("Simple Target", 0, "/body/DocFragment[1]/body/div[1]/p[1]", "epubcfi(/6/2!/4/2/2)"),
                    Arguments.argumentSet("Text", 0, "/body/DocFragment[1]/body/div[1]/p[1]/text()", "epubcfi(/6/2!/4/2/2)"),
                    Arguments.argumentSet("Text with Offset", 0, "/body/DocFragment[1]/body/div[1]/p[1]/text().2", "epubcfi(/6/2!/4/2/2:2)"),
                    Arguments.argumentSet("First Text with Offset", 0, "/body/DocFragment[1]/body/div[1]/p[1]/text()[1].2", "epubcfi(/6/2!/4/2/2:2)"),
                    Arguments.argumentSet("First Text with Large Offset", 0, "/body/DocFragment[1]/body/div[1]/p[1]/text()[99].2", "epubcfi(/6/2!/4/2/2:2)"),
                    Arguments.argumentSet("Body", 0, "/body/DocFragment[3]/body", "epubcfi(/6/2!/4)"),
                    Arguments.argumentSet("Node with Node Offset", 0, "/body/DocFragment[3]/body/div.4", "epubcfi(/6/2!/4/2)"),
                    Arguments.argumentSet("Redundant Body Offset", 0, "/body[1]/DocFragment[1]/body", "epubcfi(/6/2!/4)"),
                    Arguments.argumentSet("Different Spine Index", 3, "/body/DocFragment[3]/body", "epubcfi(/6/8!/4)")
            );
        }

        @ParameterizedTest
        @MethodSource("conversions")
        void shouldSupportConversions(int spineIndex, String xpointer, String expected) {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), spineIndex);

            String actual = converter.xPointerToCfi(xpointer);

            assertEquals(expected, actual);
        }

        @Test
        void xPointerToCfi_rangeWithStartAndEnd() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String startXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().0";
            String endXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().10";

            String cfi = converter.xPointerToCfi(startXPointer, endXPointer);

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
        }

        @Test
        void xPointerToCfi_invalidPath_throwsException() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);

            assertThrows(IllegalArgumentException.class,
                    () -> converter.xPointerToCfi("/invalid/path"));
        }
    }

    @Nested
    class CfiToXPointerTests {
        static Stream<Arguments> conversions() {
            return Stream.of(
                    Arguments.argumentSet("Simple Target", 0, "epubcfi(/6/2!/4/2/2)", "/body/DocFragment[1]/body/div[2]/p"),
                    Arguments.argumentSet("Different Spine Index", 2, "epubcfi(/6/6!/4)", "/body/DocFragment[3]/body/div[2]")
            );
        }

        @ParameterizedTest
        @MethodSource("conversions")
        void shouldSupportConversions(int spineIndex, String cfi, String expected) {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), spineIndex);

            XPointerResult actual = converter.cfiToXPointer(cfi);

            assertEquals(expected, actual.getXpointer());
            assertEquals(expected, actual.getPos0());
            assertEquals(expected, actual.getPos1());
        }

        @Test
        void cfiToXPointer_simpleElement() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String cfi = "epubcfi(/6/2!/4/2/2)";

            XPointerResult result = converter.cfiToXPointer(cfi);

            assertNotNull(result);
            assertNotNull(result.getXpointer());
            assertTrue(result.getXpointer().startsWith("/body/DocFragment[1]/body"));
        }

        @Test
        void cfiToXPointer_withTextOffset() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String cfi = "epubcfi(/6/2!/4/2/2:5)";

            XPointerResult result = converter.cfiToXPointer(cfi);

            assertNotNull(result);
            assertTrue(result.getXpointer().contains("/text()."));
        }

        @Test
        void cfiToXPointer_spineIndexMismatch_throwsException() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String cfi = "epubcfi(/6/4!/4/2)"; // Spine index 1, but converter is 0

            assertThrows(IllegalArgumentException.class,
                    () -> converter.cfiToXPointer(cfi));
        }

        @Test
        void cfiToXPointer_invalidCfiFormat_throwsException() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);

            assertThrows(IllegalArgumentException.class,
                    () -> converter.cfiToXPointer("not-a-valid-cfi"));
        }

        @Test
        void cfiToXPointer_malformedCfi_throwsException() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);

            assertThrows(IllegalArgumentException.class,
                    () -> converter.cfiToXPointer("epubcfi(invalid)"));
        }
    }

    @Nested
    class ValidationTests {

        @Test
        void validateCfi_validCfi_returnsTrue() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String cfi = "epubcfi(/6/2!/4/2)";

            assertTrue(converter.validateCfi(cfi));
        }

        @ParameterizedTest
        @ValueSource(strings={
                "invalid",
                "epubcfi(malformed)",
        })
        void validateCfi_invalidCfi_returnsFalse(String cfi) {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);

            assertFalse(converter.validateCfi(cfi));
        }

        @Test
        void validateCfi_wrongSpineIndex_returnsFalse() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String cfi = "epubcfi(/6/10!/4/2)"; // Spine index 4, converter is 0

            assertFalse(converter.validateCfi(cfi));
        }

        @Test
        void validateXPointer_validXPointer_returnsTrue() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String xpointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            assertTrue(converter.validateXPointer(xpointer));
        }

        @ParameterizedTest
        @ValueSource(strings={
                "/invalid/path",
                "not-an-xpointer",
        })
        void validateXPointer_invalidXPointer_returnsFalse(String xpointer) {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            assertFalse(converter.validateXPointer(xpointer));
        }

        @Test
        void validateXPointer_withPos1_returnsTrue() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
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
        void normalizeProgressXPointer_removesNodeSuffix() {
            String xpointer = "/body/DocFragment[1]/body/div/p.5";

            String result = CfiConverter.normalizeProgressXPointer(xpointer);

            assertEquals("/body/DocFragment[1]/body/div/p", result);
        }

        @Test
        void normalizeProgressXPointer_removesBothTextOffsetAndNodeSuffix() {
            String xpointer = "/body/DocFragment[1]/body/div/p/text().10.5";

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
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(complexDocument), 0);
            String xpointer = "/body/DocFragment[1]/body/section[1]/div[1]/p[1]";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
        }

        @Test
        void xPointerToCfi_deeplyNestedElement() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(complexDocument), 0);
            String xpointer = "/body/DocFragment[1]/body/section[1]/div[1]/h1";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
        }

        @Test
        void xPointerToCfi_secondSection() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(complexDocument), 0);
            String xpointer = "/body/DocFragment[1]/body/section[2]/div/p";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
        }
    }

    @Nested
    class RoundTripTests {

        @Test
        void roundTrip_xPointerToCfiAndBack() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String originalXPointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            String cfi = converter.xPointerToCfi(originalXPointer);
            XPointerResult result = converter.cfiToXPointer(cfi);

            assertNotNull(result.getXpointer());
            // The path should resolve to the same element, though format may differ
            assertTrue(result.getXpointer().contains("/body/DocFragment[1]/body"));
        }

        @Test
        void roundTrip_cfiToXPointerAndBack() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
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
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);

            // Should work with spine index 0
            String xpointer = "/body/DocFragment[1]/body/div[1]/p[1]";
            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.contains("/6/2!")); // Default spine index 0
        }

        @Test
        void xPointerToCfi_elementWithoutIndex() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            // Using tag without index (implicit [1])
            String xpointer = "/body/DocFragment[1]/body/div/p";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
        }

        @Test
        void xPointerToCfi_largeSpineIndex() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 99);
            String xpointer = "/body/DocFragment[100]/body/div[1]/p[1]";

            String cfi = converter.xPointerToCfi(xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.contains("/6/200!")); // Spine index 99 = step 200
        }

        @Test
        void xPointerResult_allFieldsPopulated() {
            CfiConverter converter = new CfiConverter(new JsoupDocumentNavigator(simpleDocument), 0);
            String cfi = "epubcfi(/6/2!/4/2/2)";

            XPointerResult result = converter.cfiToXPointer(cfi);

            assertNotNull(result.getXpointer());
            assertNotNull(result.getPos0());
            assertNotNull(result.getPos1());
        }
    }
}
