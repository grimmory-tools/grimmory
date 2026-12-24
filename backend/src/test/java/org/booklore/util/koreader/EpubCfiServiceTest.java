package org.booklore.util.koreader;

import org.booklore.exception.APIException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Map;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.*;

class EpubCfiServiceTest {

    @TempDir
    Path tempDir;

    private EpubCfiService service;
    private File testEpubFile;

    private static final String CHAPTER1_CONTENT = """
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

    private static final String CHAPTER2_CONTENT = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE html>
            <html xmlns="http://www.w3.org/1999/xhtml">
            <head><title>Chapter 2</title></head>
            <body>
                <div id="chapter2">
                    <h1>Chapter 2</h1>
                    <p>Content of chapter two.</p>
                </div>
            </body>
            </html>
            """;

    private static final String CHAPTER3_CONTENT = """
            <?xml version="1.0" encoding="UTF-8"?>
            <!DOCTYPE html>
            <html xmlns="http://www.w3.org/1999/xhtml">
            <head><title>Chapter 3</title></head>
            <body>
                <div id="chapter3">
                    <h1>Chapter 3</h1>
                    <p>Final chapter content here.</p>
                </div>
            </body>
            </html>
            """;

    @BeforeEach
    void setUp() throws IOException {
        service = new EpubCfiService();
        testEpubFile = createTestEpub("test.epub");
    }

    private File createTestEpub(String filename) throws IOException {
        return createEpub(
                filename,
                """
                <?xml version="1.0" encoding="UTF-8"?>
                <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
                  </metadata>
                  <manifest>
                    <item id="chap1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
                    <item id="chap2" href="chapter2.xhtml" media-type="application/xhtml+xml"/>
                    <item id="chap3" href="chapter3.xhtml" media-type="application/xhtml+xml"/>
                  </manifest>
                  <spine>
                    <itemref idref="chap1"/>
                    <itemref idref="chap2"/>
                    <itemref idref="chap3"/>
                  </spine>
                </package>""",
                Map.of(
                        "OEBPS/chapter1.xhtml", CHAPTER1_CONTENT.getBytes(StandardCharsets.UTF_8),
                        "OEBPS/chapter2.xhtml", CHAPTER2_CONTENT.getBytes(StandardCharsets.UTF_8),
                        "OEBPS/chapter3.xhtml", CHAPTER3_CONTENT.getBytes(StandardCharsets.UTF_8)
                )
        );
    }

    private File createEpub(String filename, String opfContent, Map<String, byte[]> files) throws IOException {
        File epub = tempDir.resolve(filename).toFile();
        try (ZipOutputStream zos = new ZipOutputStream(new FileOutputStream(epub))) {
            byte[] mimetypeData = "application/epub+zip".getBytes(StandardCharsets.UTF_8);
            ZipEntry mimetypeEntry = new ZipEntry("mimetype");
            mimetypeEntry.setMethod(ZipEntry.STORED);
            mimetypeEntry.setSize(mimetypeData.length);
            mimetypeEntry.setCompressedSize(mimetypeData.length);
            CRC32 crc = new CRC32();
            crc.update(mimetypeData);
            mimetypeEntry.setCrc(crc.getValue());
            zos.putNextEntry(mimetypeEntry);
            zos.write(mimetypeData);
            zos.closeEntry();

            String containerXml = """
                    <?xml version="1.0" encoding="UTF-8"?>
                    <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                      <rootfiles>
                        <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
                      </rootfiles>
                    </container>
                    """;
            zos.putNextEntry(new ZipEntry("META-INF/container.xml"));
            zos.write(containerXml.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            zos.putNextEntry(new ZipEntry("OEBPS/content.opf"));
            zos.write(opfContent.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();

            for (var entry : files.entrySet()) {
                zos.putNextEntry(new ZipEntry(entry.getKey()));
                zos.write(entry.getValue());
                zos.closeEntry();
            }
        }
        return epub;
    }

    @Nested
    class CreateConverterTests {

        @Test
        void createConverter_validFile_returnsConverter() {
            CfiConverter converter = service.createConverter(testEpubFile, 0);

            assertNotNull(converter);
        }

        @Test
        void createConverter_withPath_returnsConverter() {
            CfiConverter converter = service.createConverter(testEpubFile.toPath(), 0);

            assertNotNull(converter);
        }

        @Test
        void createConverter_differentSpineIndices_returnsDifferentConverters() {
            CfiConverter converter0 = service.createConverter(testEpubFile, 0);
            CfiConverter converter1 = service.createConverter(testEpubFile, 1);

            assertNotNull(converter0);
            assertNotNull(converter1);
        }
    }

    @Nested
    class ConvertXPointerToCfiTests {

        @Test
        void convertXPointerToCfi_validXPointer_returnsCfi() {
            String xpointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            String cfi = service.convertXPointerToCfi(testEpubFile, xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
            assertTrue(cfi.endsWith(")"));
        }

        @Test
        void convertXPointerToCfi_withPath_returnsCfi() {
            String xpointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            String cfi = service.convertXPointerToCfi(testEpubFile.toPath(), xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
        }

        @Test
        void convertXPointerToCfi_secondSpine_returnsCfiWithCorrectSpineIndex() {
            String xpointer = "/body/DocFragment[2]/body/div[1]/p[1]";

            String cfi = service.convertXPointerToCfi(testEpubFile, xpointer);

            assertNotNull(cfi);
            assertTrue(cfi.contains("/6/4!"));
        }
    }

    @Nested
    class ConvertCfiToXPointerTests {

        @Test
        void convertCfiToXPointer_validCfi_returnsXPointerResult() {
            String cfi = "epubcfi(/6/2!/4/2/2)";

            XPointerResult result = service.convertCfiToXPointer(testEpubFile, cfi);

            assertNotNull(result);
            assertNotNull(result.getXpointer());
            assertTrue(result.getXpointer().startsWith("/body/DocFragment[1]/body"));
        }

        @Test
        void convertCfiToXPointer_withPath_returnsXPointerResult() {
            String cfi = "epubcfi(/6/2!/4/2/2)";

            XPointerResult result = service.convertCfiToXPointer(testEpubFile.toPath(), cfi);

            assertNotNull(result);
            assertNotNull(result.getXpointer());
        }

        @Test
        void convertCfiToXPointer_roundTripsNestedParagraphLocation() {
            String originalXPointer = "/body/DocFragment[1]/body/div[1]/p[2]/text().10";
            String cfi = service.convertXPointerToCfi(testEpubFile, originalXPointer);

            XPointerResult result = service.convertCfiToXPointer(testEpubFile, cfi);

            assertNotNull(result);
            assertNotNull(result.getXpointer());
            assertTrue(result.getXpointer().contains("/p[2]/text().10"), result.getXpointer());
        }
    }

    @Nested
    class ConvertXPointerRangeToCfiTests {

        @Test
        void convertXPointerRangeToCfi_validRange_returnsCfi() {
            String startXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().0";
            String endXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().10";

            String cfi = service.convertXPointerRangeToCfi(testEpubFile, startXPointer, endXPointer);

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
        }

        @Test
        void convertXPointerRangeToCfi_withPath_returnsCfi() {
            String startXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().0";
            String endXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().10";

            String cfi = service.convertXPointerRangeToCfi(testEpubFile.toPath(), startXPointer, endXPointer);

            assertNotNull(cfi);
        }

        @Test
        void convertXPointerRangeToCfi_mismatchedSpineIndices_throwsAPIException() {
            String startXPointer = "/body/DocFragment[1]/body/div[1]/p[1]/text().0";
            String endXPointer = "/body/DocFragment[2]/body/div[1]/p[1]/text().10";

            assertThrows(APIException.class, () ->
                    service.convertXPointerRangeToCfi(testEpubFile, startXPointer, endXPointer));
        }
    }

    @Nested
    class ConvertCfiToProgressXPointerTests {

        @Test
        void convertCfiToProgressXPointer_validCfi_returnsNormalizedXPointer() {
            String cfi = "epubcfi(/6/2!/4/2/2)";

            String progressXPointer = service.convertCfiToProgressXPointer(testEpubFile, cfi);

            assertNotNull(progressXPointer);
            assertFalse(progressXPointer.contains("/text()."));
        }

        @Test
        void convertCfiToProgressXPointer_withPath_returnsNormalizedXPointer() {
            String cfi = "epubcfi(/6/2!/4/2/2)";

            String progressXPointer = service.convertCfiToProgressXPointer(testEpubFile.toPath(), cfi);

            assertNotNull(progressXPointer);
        }
    }

    @Nested
    class ResolveCfiLocationTests {

        @Test
        void resolveCfiLocation_textOffsetsReturnMatchingHrefAndIncreasingProgress() {
            String earlyCfi = service.convertXPointerToCfi(testEpubFile, "/body/DocFragment[1]/body/div[1]/p[1]/text().0");
            String laterCfi = service.convertXPointerToCfi(testEpubFile, "/body/DocFragment[1]/body/div[1]/p[2]/text().10");

            EpubCfiService.CfiLocation earlyLocation = service.resolveCfiLocation(testEpubFile, earlyCfi).orElseThrow();
            EpubCfiService.CfiLocation laterLocation = service.resolveCfiLocation(testEpubFile, laterCfi).orElseThrow();

            assertEquals("chapter1.xhtml", earlyLocation.href());
            assertEquals("chapter1.xhtml", laterLocation.href());
            assertNotNull(earlyLocation.contentSourceProgressPercent());
            assertNotNull(laterLocation.contentSourceProgressPercent());
            assertTrue(earlyLocation.contentSourceProgressPercent() > 0f);
            assertTrue(earlyLocation.contentSourceProgressPercent() < laterLocation.contentSourceProgressPercent());
        }

        @Test
        void resolveCfiLocation_webReaderStyleTerminalTextStepResolvesDeepIntoChapter() {
            String earlyCfi = "epubcfi(/6/2!/4/2/2/1:0)";
            String laterCfi = "epubcfi(/6/2!/4/2/4/1:10)";

            EpubCfiService.CfiLocation earlyLocation = service.resolveCfiLocation(testEpubFile, earlyCfi).orElseThrow();
            EpubCfiService.CfiLocation laterLocation = service.resolveCfiLocation(testEpubFile, laterCfi).orElseThrow();

            assertEquals("chapter1.xhtml", earlyLocation.href());
            assertEquals("chapter1.xhtml", laterLocation.href());
            assertNotNull(earlyLocation.contentSourceProgressPercent());
            assertNotNull(laterLocation.contentSourceProgressPercent());
            assertTrue(earlyLocation.contentSourceProgressPercent() > 10f);
            assertTrue(laterLocation.contentSourceProgressPercent() > earlyLocation.contentSourceProgressPercent() + 10f);
        }

        @Test
        void resolveCfiLocation_rangeCfiUsesRangeEndPosition() {
            String rangeCfi = "epubcfi(/6/2!/4/2,/2/1:0,/4/1:10)";

            EpubCfiService.CfiLocation location = service.resolveCfiLocation(testEpubFile, rangeCfi).orElseThrow();

            assertEquals("chapter1.xhtml", location.href());
            assertNotNull(location.contentSourceProgressPercent());
            assertTrue(location.contentSourceProgressPercent() > 30f);
        }

        @Test
        void resolveCfiLocation_invalidCfiReturnsEmpty() {
            assertTrue(service.resolveCfiLocation(testEpubFile, "invalid").isEmpty());
        }
    }

    @Nested
    class ValidationTests {

        @Test
        void validateCfi_validCfi_returnsTrue() {
            String cfi = "epubcfi(/6/2!/4/2)";

            boolean result = service.validateCfi(testEpubFile, cfi);

            assertTrue(result);
        }

        @Test
        void validateCfi_invalidCfi_returnsFalse() {
            boolean result = service.validateCfi(testEpubFile, "invalid-cfi");

            assertFalse(result);
        }

        @Test
        void validateCfi_malformedCfi_returnsFalse() {
            boolean result = service.validateCfi(testEpubFile, "epubcfi(malformed)");

            assertFalse(result);
        }

        @Test
        void validateXPointer_validXPointer_returnsTrue() {
            String xpointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            boolean result = service.validateXPointer(testEpubFile, xpointer);

            assertTrue(result);
        }

        @Test
        void validateXPointer_invalidXPointer_returnsFalse() {
            boolean result = service.validateXPointer(testEpubFile, "/invalid/path");

            assertFalse(result);
        }
    }

    @Nested
    class ExtractSpineIndexTests {

        @Test
        void extractSpineIndex_fromCfi_returnsCorrectIndex() {
            int index = service.extractSpineIndex("epubcfi(/6/4!/4/2)");

            assertEquals(1, index);
        }

        @Test
        void extractSpineIndex_fromXPointer_returnsCorrectIndex() {
            int index = service.extractSpineIndex("/body/DocFragment[3]/body/div/p");

            assertEquals(2, index);
        }
    }

    @Nested
    class GetSpineSizeTests {

        @Test
        void getSpineSize_validEpub_returnsCorrectSize() {
            int size = service.getSpineSize(testEpubFile);

            assertEquals(3, size);
        }
    }

    @Nested
    class CacheTests {

        @Test
        void createConverter_calledTwice_usesCachedDocument() {
            CfiConverter converter1 = service.createConverter(testEpubFile, 0);
            CfiConverter converter2 = service.createConverter(testEpubFile, 0);

            assertNotNull(converter1);
            assertNotNull(converter2);
        }

        @Test
        void evictCache_removesEntriesForFile() {
            service.createConverter(testEpubFile, 0);
            service.createConverter(testEpubFile, 1);

            service.evictCache(testEpubFile);

            CfiConverter converter = service.createConverter(testEpubFile, 0);
            assertNotNull(converter);
        }

        @Test
        void clearCache_removesAllEntries() {
            service.createConverter(testEpubFile, 0);
            service.createConverter(testEpubFile, 1);

            service.clearCache();

            CfiConverter converter = service.createConverter(testEpubFile, 0);
            assertNotNull(converter);
        }

        @Test
        void cache_differentSpineIndices_cachedSeparately() {
            service.createConverter(testEpubFile, 0);
            service.createConverter(testEpubFile, 1);
            service.createConverter(testEpubFile, 2);

            CfiConverter converter0 = service.createConverter(testEpubFile, 0);
            CfiConverter converter1 = service.createConverter(testEpubFile, 1);
            CfiConverter converter2 = service.createConverter(testEpubFile, 2);

            assertNotNull(converter0);
            assertNotNull(converter1);
            assertNotNull(converter2);
        }
    }

    @Nested
    class RoundTripTests {

        @Test
        void roundTrip_xPointerToCfiAndBack() {
            String originalXPointer = "/body/DocFragment[1]/body/div[1]/p[1]";

            String cfi = service.convertXPointerToCfi(testEpubFile, originalXPointer);
            XPointerResult result = service.convertCfiToXPointer(testEpubFile, cfi);

            assertNotNull(result.getXpointer());
            assertTrue(result.getXpointer().contains("/body/DocFragment[1]/body"));
        }

        @Test
        void roundTrip_cfiToXPointerAndBack() {
            String originalCfi = "epubcfi(/6/2!/4/2/2)";

            XPointerResult xpointerResult = service.convertCfiToXPointer(testEpubFile, originalCfi);
            String cfi = service.convertXPointerToCfi(testEpubFile, xpointerResult.getXpointer());

            assertNotNull(cfi);
            assertTrue(cfi.startsWith("epubcfi("));
            assertTrue(cfi.contains("/6/2!"));
        }
    }

    @Nested
    class MultipleFilesTests {

        @Test
        void cache_differentFiles_cachedSeparately() throws IOException {
            File secondEpub = createTestEpub("second.epub");

            service.createConverter(testEpubFile, 0);
            service.createConverter(secondEpub, 0);

            CfiConverter converter1 = service.createConverter(testEpubFile, 0);
            CfiConverter converter2 = service.createConverter(secondEpub, 0);

            assertNotNull(converter1);
            assertNotNull(converter2);
        }

        @Test
        void evictCache_onlyAffectsSpecificFile() throws IOException {
            File secondEpub = createTestEpub("second.epub");

            service.createConverter(testEpubFile, 0);
            service.createConverter(secondEpub, 0);

            service.evictCache(testEpubFile);

            CfiConverter converter = service.createConverter(secondEpub, 0);
            assertNotNull(converter);
        }
    }
}
