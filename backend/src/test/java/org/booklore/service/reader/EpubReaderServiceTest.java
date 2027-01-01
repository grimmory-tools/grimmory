package org.booklore.service.reader;

import org.booklore.exception.ApiError;
import org.booklore.model.dto.response.EpubBookInfo;
import org.booklore.model.dto.response.EpubManifestItem;
import org.booklore.model.dto.response.EpubSpineItem;
import org.booklore.model.dto.response.EpubTocItem;
import org.booklore.model.entity.BookEntity;
import org.booklore.repository.BookRepository;
import org.booklore.service.ArchiveService;
import org.booklore.util.FileUtils;
import org.booklore.util.epub.CoverDetectorService;
import org.grimmory.epub4j.domain.*;
import org.grimmory.epub4j.epub.EpubReader;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedConstruction;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class EpubReaderServiceTest {
    @Mock
    EpubReader epubReader;

    @Mock
    BookRepository bookRepository;

    @Mock
    ArchiveService archiveService;

    @Mock
    CoverDetectorService coverDetectorService;

    @InjectMocks
    EpubReaderService epubReaderService;

    BookEntity bookEntity;
    Path epubPath = Path.of("test.epub");

    private MockedStatic<Files> mockFiles;

    private MockedStatic<FileUtils> mockFileUtils;

    private MockedConstruction<EpubReader> mockEpubReaderConstructor;

    @BeforeEach
    void setup() throws Exception {
        bookEntity = new BookEntity();
        bookEntity.setId(1L);

        mockFiles = mockStatic(Files.class);
        mockFileUtils = mockStatic(FileUtils.class);
        mockEpubReaderConstructor = mockConstruction(
                EpubReader.class,
                withSettings().defaultAnswer((invocation) -> invocation.getMethod().invoke(epubReader, invocation.getArguments()))
        );
    }

    @AfterEach
    void tearDown() {
        mockFiles.close();
        mockFileUtils.close();
        mockEpubReaderConstructor.close();
    }

    private Book getTestEpub() {
        Book book = new Book();

        Metadata metadata = book.getMetadata();
        metadata.addTitle("Test Book");
        metadata.addAuthor(new Author("Test", "Author"));
        metadata.setLanguage("en");

        Resource chapter1 = new Resource(
                "<html><body>Chapter 1 content</body></html>".getBytes(StandardCharsets.UTF_8),
                "chapter1.xhtml");
        chapter1.setId("chapter1");
        Resource chapter2 = new Resource(
                "<html><body>Chapter 2 content</body></html>".getBytes(StandardCharsets.UTF_8),
                "chapter2.xhtml");
        chapter2.setId("chapter2");
        Resource style = new Resource("body { color: black; }".getBytes(StandardCharsets.UTF_8), "style.css");
        style.setId("style");

        byte[] coverData = new byte[5000];
        Resource cover = new Resource(coverData, "cover.jpg");
        cover.setProperties(Set.of(ManifestItemProperties.COVER_IMAGE));
        cover.setId("cover");
        book.setCoverImage(cover);

        book.addSection("Chapter 1", chapter1);
        book.addSection("Chapter 2", chapter2);
        book.getResources().add(style);

        Resource contentOpf = new Resource(new byte[0], "OEBPS/content.opf");
        book.setOpfResource(contentOpf);

        return book;
    }

    private void mockBook(Book book) throws Exception {
        when(bookRepository.findByIdForStreaming(1L)).thenReturn(Optional.of(bookEntity));
        mockFileUtils.when(() -> FileUtils.getBookFullPath(bookEntity)).thenReturn(epubPath);

        if (book != null) {
            mockFiles.when(() -> Files.getLastModifiedTime(eq(epubPath))).thenReturn(FileTime.from(Instant.now().minusSeconds(10)));
        }

        when(epubReader.readEpubLazy(epubPath, "UTF-8")).thenReturn(book);
    }

    private void mockBook() throws Exception {
        mockBook(getTestEpub());
    }

    @Test
    void testGetBookInfo_Success() throws Exception {
        mockBook();

        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        assertNotNull(bookInfo);
        assertNotNull(bookInfo.getContainerPath());
        assertNotNull(bookInfo.getRootPath());
        assertEquals("Test Book", bookInfo.getMetadata().get("title"));
        assertEquals("Test Author", bookInfo.getMetadata().get("creator"));
        assertEquals("en", bookInfo.getMetadata().get("language"));
        assertFalse(bookInfo.getManifest().isEmpty());
        assertEquals(2, bookInfo.getSpine().size());
    }

    @Test
    void testGetBookInfo_BookNotFound() {
        when(bookRepository.findByIdForStreaming(999L)).thenReturn(Optional.empty());

        assertThrows(ApiError.BOOK_NOT_FOUND.createException().getClass(),
                () -> epubReaderService.getBookInfo(999L));
    }

    @Test
    void testGetBookInfo_InvalidMediaType() throws Exception {
        var exampleBook = getTestEpub();

        var invalidResource = new Resource("example", new byte[]{}, "/example.bin", null);
        exampleBook.addSection("Example", invalidResource);

        mockBook(exampleBook);

        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        var manifestItem = bookInfo.getManifest().stream()
                .filter(m -> "example".equals(m.getId()))
                .findFirst()
                .orElse(null);

        assertNotNull(manifestItem);
        assertEquals("application/octet-stream", manifestItem.getMediaType());

        var spineItem = bookInfo.getSpine().stream()
                .filter(i -> "example".equals(i.getIdref()))
                .findFirst()
                .orElse(null);

        assertNotNull(spineItem);
        assertEquals("application/octet-stream", spineItem.getMediaType());
    }

    @Test
    void testGetBookInfo_CacheHit() throws Exception {
        mockBook();

        // First call - should parse
        EpubBookInfo bookInfo1 = epubReaderService.getBookInfo(1L);
        // Second call - should use cache
        EpubBookInfo bookInfo2 = epubReaderService.getBookInfo(1L);

        assertSame(bookInfo1, bookInfo2);
    }

    @Test
    void testStreamFile_Success() throws Exception {
        mockBook();

        // First populate the cache
        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        // Find the chapter1 href from the manifest
        String chapter1Href = bookInfo.getManifest().stream()
                .filter(m -> "chapter1".equals(m.getId()))
                .map(EpubManifestItem::getHref)
                .findFirst()
                .orElseThrow();

        ByteArrayOutputStream outputStream = new ByteArrayOutputStream();

        when(archiveService.transferEntryTo(eq(epubPath), eq(chapter1Href), any())).thenAnswer((i) -> {
            i.getArgument(2, OutputStream.class).write(new byte[]{ 1, 2, 3 });
            return 3L;
        });

        epubReaderService.streamFile(1L, chapter1Href, outputStream);

        var content = outputStream.toByteArray();
        assertArrayEquals(new byte[]{1, 2, 3}, content);
    }

    @Test
    void testStreamFile_FileNotFound() throws Exception {
        mockBook();

        // First populate the cache
        epubReaderService.getBookInfo(1L);

        ByteArrayOutputStream outputStream = new ByteArrayOutputStream();
        assertThrows(FileNotFoundException.class,
                () -> epubReaderService.streamFile(1L, "nonexistent.xhtml", outputStream));
    }

    @Test
    void testStreamFile_PathTraversalBlocked() throws Exception {
        mockBook();

        // First populate the cache
        epubReaderService.getBookInfo(1L);

        ByteArrayOutputStream outputStream = new ByteArrayOutputStream();
        assertThrows(FileNotFoundException.class,
                () -> epubReaderService.streamFile(1L, "../../../etc/passwd", outputStream));
    }

    @Test
    void testStreamFile_ContainerXmlPassedToArchiveService() throws Exception {
        mockBook();

        // First populate the cache
        epubReaderService.getBookInfo(1L);

        ByteArrayOutputStream outputStream = new ByteArrayOutputStream();
        epubReaderService.streamFile(1L, "META-INF/container.xml", outputStream);

        verify(archiveService).transferEntryTo(epubPath, "META-INF/container.xml", outputStream);
    }

    @Test
    void testGetContentType_FromManifest() throws Exception {
        mockBook();
        // First populate the cache
        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        // Find chapter1 href
        String chapter1Href = bookInfo.getManifest().stream()
                .filter(m -> "chapter1".equals(m.getId()))
                .map(EpubManifestItem::getHref)
                .findFirst()
                .orElseThrow();

        assertEquals("application/xhtml+xml", epubReaderService.getContentType(1L, chapter1Href));
    }

    @Test
    void testGetContentType_Fallback() throws Exception {
        mockBook();
        // First populate the cache
        epubReaderService.getBookInfo(1L);

        // Unknown file should use fallback guessing
        assertEquals("image/png", epubReaderService.getContentType(1L, "image.png"));
        assertEquals("image/gif", epubReaderService.getContentType(1L, "animation.gif"));
        assertEquals("font/woff2", epubReaderService.getContentType(1L, "font.woff2"));
        assertEquals("application/octet-stream", epubReaderService.getContentType(1L, "unknown.xyz"));
    }

    @Test
    void testGetFileSize_UsesRawZipEntrySizeInsteadOfEpub4jResourceSize() throws Exception {
        mockBook();
        when(archiveService.getEntries(epubPath)).thenReturn(List.of(
                new ArchiveService.Entry("OEBPS/chapter1.xhtml", 856L),
                new ArchiveService.Entry("OEBPS/style.css", 20L),
                new ArchiveService.Entry("META-INF/container.xml", 245L)
        ));

        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        String chapter1Href = bookInfo.getManifest().stream()
                .filter(m -> "chapter1".equals(m.getId()))
                .map(EpubManifestItem::getHref)
                .findFirst()
                .orElseThrow();

        // Raw ZIP entry size is used even when epub4j's converted resource.getSize() differs
        assertEquals(856L, epubReaderService.getFileSize(1L, chapter1Href));
        assertEquals(20L, epubReaderService.getFileSize(1L, "OEBPS/style.css"));
        assertEquals(245L, epubReaderService.getFileSize(1L, "META-INF/container.xml"));
    }

    @Test
    void testGetFileSize_UnknownZipEntrySizeReturnsZero() throws Exception {
        mockBook();
        when(archiveService.getEntries(epubPath)).thenReturn(List.of(
                new ArchiveService.Entry("OEBPS/chapter1.xhtml", -1L)
        ));

        assertEquals(0L, epubReaderService.getFileSize(1L, "OEBPS/chapter1.xhtml"));
    }

    @Test
    void testGetFileSize_DuplicateEntriesPreserveFirstEntrySize() throws Exception {
        mockBook();
        when(archiveService.getEntries(epubPath)).thenReturn(List.of(
                new ArchiveService.Entry("OEBPS/style.css", 20L),
                new ArchiveService.Entry("OEBPS/style.css", 99L)
        ));

        assertEquals(20L, epubReaderService.getFileSize(1L, "OEBPS/style.css"));
    }

    @Test
    void testGetBookInfo_SucceedsWhenArchiveEntryEnumerationFails() throws Exception {
        mockBook();
        when(archiveService.getEntries(epubPath)).thenThrow(new java.io.IOException("corrupt central directory"));

        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);
        assertNotNull(bookInfo);
        assertEquals(0L, epubReaderService.getFileSize(1L, "OEBPS/style.css"));
    }

    @Test
    void testGetFileSize_NotFound() throws Exception {
        mockBook();

        assertEquals(0L, epubReaderService.getFileSize(1L, "nonexistent.xhtml"));
    }

    @Test
    void testSpineOrder() throws Exception {
        mockBook();

        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        List<EpubSpineItem> spine = bookInfo.getSpine();
        assertEquals(2, spine.size());
        assertEquals("chapter1", spine.get(0).getIdref());
        assertTrue(spine.get(0).getHref().contains("chapter1"));
        assertEquals("chapter2", spine.get(1).getIdref());
        assertTrue(spine.get(1).getHref().contains("chapter2"));
    }

    @Test
    void testTocParsing() throws Exception {
        mockBook();

        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        EpubTocItem toc = bookInfo.getToc();
        assertNotNull(toc);
        assertEquals("Table of Contents", toc.getLabel());
        assertNotNull(toc.getChildren());
        assertEquals(2, toc.getChildren().size());
        assertEquals("Chapter 1", toc.getChildren().get(0).getLabel());
        assertEquals("Chapter 2", toc.getChildren().get(1).getLabel());
    }

    @Test
    void testManifestProperties() throws Exception {
        mockBook();

        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        // Find cover item - should have cover-image property
        EpubManifestItem coverItem = bookInfo.getManifest().stream()
                .filter(item -> "cover".equals(item.getId()))
                .findFirst()
                .orElse(null);

        assertNotNull(coverItem);
        assertNotNull(coverItem.getProperties());
        assertTrue(coverItem.getProperties().contains("cover-image"));
    }

    @Test
    void testStreamFile_LeadingSlashHandled() throws Exception {
        mockBook();

        // First populate the cache
        EpubBookInfo bookInfo = epubReaderService.getBookInfo(1L);

        // Find the chapter1 relative path (without rootPath prefix)
        String chapter1Href = bookInfo.getManifest().stream()
                .filter(m -> "chapter1".equals(m.getId()))
                .map(EpubManifestItem::getHref)
                .findFirst()
                .orElseThrow();

        // Strip rootPath to get relative path, then add leading slash
        String rootPath = bookInfo.getRootPath();
        String relativePath = chapter1Href.startsWith(rootPath)
                ? chapter1Href.substring(rootPath.length())
                : chapter1Href;

        ByteArrayOutputStream outputStream = new ByteArrayOutputStream();
        // Path with leading slash should work
        epubReaderService.streamFile(1L, "/" + relativePath, outputStream);

        verify(archiveService).transferEntryTo(epubPath, "OEBPS/" + relativePath, outputStream);
    }
}
