package org.booklore.service.reader;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.exception.ApiError;
import org.booklore.model.dto.response.EpubBookInfo;
import org.booklore.model.dto.response.EpubManifestItem;
import org.booklore.model.dto.response.EpubSpineItem;
import org.booklore.model.dto.response.EpubTocItem;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.repository.BookRepository;
import org.booklore.service.ArchiveService;
import org.booklore.util.FileUtils;
import org.booklore.util.epub.CoverDetectorService;
import org.grimmory.epub4j.domain.*;
import org.grimmory.epub4j.epub.EpubReader;
import org.springframework.stereotype.Service;

import java.io.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;

@Slf4j
@Service
@RequiredArgsConstructor
public class EpubReaderService {

    private static final String CONTAINER_PATH = "META-INF/container.xml";

    private static final int MAX_CACHE_ENTRIES = 50;

    private static final String DEFAULT_CONTENT_TYPE = "application/octet-stream";

    private static final Map<String, String> CONTENT_TYPE_MAP = Map.ofEntries(
            Map.entry(".xhtml", "application/xhtml+xml"),
            Map.entry(".html", "application/xhtml+xml"),
            Map.entry(".htm", "application/xhtml+xml"),
            Map.entry(".css", "text/css"),
            Map.entry(".js", "application/javascript"),
            Map.entry(".jpg", "image/jpeg"),
            Map.entry(".jpeg", "image/jpeg"),
            Map.entry(".png", "image/png"),
            Map.entry(".gif", "image/gif"),
            Map.entry(".svg", "image/svg+xml"),
            Map.entry(".webp", "image/webp"),
            Map.entry(".woff", "font/woff"),
            Map.entry(".woff2", "font/woff2"),
            Map.entry(".ttf", "font/ttf"),
            Map.entry(".otf", "font/otf"),
            Map.entry(".eot", "application/vnd.ms-fontobject"),
            Map.entry(".xml", "application/xml"),
            Map.entry(".ncx", "application/x-dtbncx+xml"),
            Map.entry(".smil", "application/smil+xml"),
            Map.entry(".mp3", "audio/mpeg"),
            Map.entry(".mp4", "video/mp4"),
            Map.entry(".m4a", "audio/mp4"),
            Map.entry(".m4b", "audio/mp4"),
            Map.entry(".aac", "audio/aac"),
            Map.entry(".wav", "audio/wav"),
            Map.entry(".flac", "audio/flac"),
            Map.entry(".ogg", "audio/ogg"),
            Map.entry(".webm", "video/webm"),
            Map.entry(".avif", "image/avif"),
            Map.entry(".opf", "application/oebps-package+xml")
    );

    private final BookRepository bookRepository;
    private final CoverDetectorService coverDetectorService;
    private final Cache<String, CachedEpubMetadata> metadataCache = Caffeine.newBuilder()
            .maximumSize(MAX_CACHE_ENTRIES)
            .expireAfterAccess(Duration.ofMinutes(30))
            .build();
    private final ArchiveService archiveService;

    private record CachedEpubMetadata(EpubBookInfo bookInfo, long lastModified,
                                      Set<String> validPaths,
                                      Map<String, EpubManifestItem> manifestByHref,
                                      Map<String, Long> entrySizes) {
        CachedEpubMetadata(EpubBookInfo bookInfo, long lastModified, Map<String, Long> entrySizes) {
            this(
                    bookInfo,
                    lastModified,
                    buildValidPaths(bookInfo),
                    buildManifestByHref(bookInfo),
                    Collections.unmodifiableMap(new HashMap<>(entrySizes))
            );
        }

        private static Set<String> buildValidPaths(EpubBookInfo bookInfo) {
            Set<String> paths = new HashSet<>(bookInfo.getManifest().size() + 2);
            paths.add(CONTAINER_PATH);
            if (bookInfo.getContainerPath() != null) {
                paths.add(bookInfo.getContainerPath());
            }
            for (EpubManifestItem item : bookInfo.getManifest()) {
                paths.add(item.getHref());
            }
            return Collections.unmodifiableSet(paths);
        }

        private static Map<String, EpubManifestItem> buildManifestByHref(EpubBookInfo bookInfo) {
            Map<String, EpubManifestItem> byHref = new HashMap<>(bookInfo.getManifest().size());
            for (EpubManifestItem item : bookInfo.getManifest()) {
                byHref.put(item.getHref(), item);
            }
            return Collections.unmodifiableMap(byHref);
        }
    }

    public EpubBookInfo getBookInfo(Long bookId) {
        return getBookInfo(bookId, null);
    }

    public EpubBookInfo getBookInfo(Long bookId, String bookType) {
        Path epubPath = getBookPath(bookId, bookType);
        try {
            CachedEpubMetadata metadata = getCachedMetadata(epubPath);
            return metadata.bookInfo;
        } catch (IOException e) {
            log.error("Failed to read EPUB for book {}", bookId, e);
            throw ApiError.FILE_READ_ERROR.createException("Failed to read EPUB: " + e.getMessage());
        }
    }

    public void streamFile(Long bookId, String filePath, OutputStream outputStream) throws IOException {
        streamFile(bookId, null, filePath, outputStream);
    }

    public void streamFile(Long bookId, String bookType, String filePath, OutputStream outputStream) throws IOException {
        Path epubPath = getBookPath(bookId, bookType);
        CachedEpubMetadata metadata = getCachedMetadata(epubPath);

        String actualPath = resolvePath(filePath, metadata);

        if (!isValidPath(actualPath, metadata)) {
            throw new FileNotFoundException("File not found in EPUB: " + filePath);
        }

        streamEntryFromZip(epubPath, actualPath, outputStream);
    }

    private String resolvePath(String filePath, CachedEpubMetadata metadata) {
        String cleanPath = filePath.startsWith("/") ? filePath.substring(1) : filePath;
        if (CONTAINER_PATH.equals(cleanPath) || cleanPath.equals(metadata.bookInfo.getContainerPath())) {
            return cleanPath;
        }
        return normalizePath(filePath, metadata.bookInfo.getRootPath());
    }

    public String getContentType(Long bookId, String filePath) {
        return getContentType(bookId, null, filePath);
    }

    public String getContentType(Long bookId, String bookType, String filePath) {
        Path epubPath = getBookPath(bookId, bookType);
        try {
            CachedEpubMetadata metadata = getCachedMetadata(epubPath);
            String normalizedPath = normalizePath(filePath, metadata.bookInfo.getRootPath());
            EpubManifestItem item = metadata.manifestByHref.get(normalizedPath);
            return item != null ? item.getMediaType() : guessContentType(filePath);
        } catch (IOException e) {
            return guessContentType(filePath);
        }
    }

    public long getFileSize(Long bookId, String filePath) {
        return getFileSize(bookId, null, filePath);
    }

    public long getFileSize(Long bookId, String bookType, String filePath) {
        Path epubPath = getBookPath(bookId, bookType);
        try {
            CachedEpubMetadata metadata = getCachedMetadata(epubPath);
            String actualPath = resolvePath(filePath, metadata);
            if (!isValidPath(actualPath, metadata)) {
                return 0L;
            }
            return metadata.entrySizes.getOrDefault(actualPath, 0L);
        } catch (IOException e) {
            return 0L;
        }
    }

    private Path getBookPath(Long bookId, String bookType) {
        BookEntity bookEntity = bookRepository.findByIdForStreaming(bookId)
                .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(bookId));
        if (bookType != null) {
            BookFileType requestedType = BookFileType.valueOf(bookType.toUpperCase());
            BookFileEntity bookFile = bookEntity.getBookFiles().stream()
                    .filter(bf -> bf.getBookType() == requestedType)
                    .min(Comparator.comparingLong(BookFileEntity::getId))
                    .orElseThrow(() -> ApiError.FILE_NOT_FOUND.createException("No file of type " + bookType + " found for book"));
            return bookFile.getFullFilePath();
        }
        return FileUtils.getBookFullPath(bookEntity);
    }

    private CachedEpubMetadata getCachedMetadata(Path epubPath) throws IOException {
        String cacheKey = epubPath.toString();
        long currentModified = Files.getLastModifiedTime(epubPath).toMillis();
        CachedEpubMetadata cached = metadataCache.getIfPresent(cacheKey);

        if (cached != null && cached.lastModified() == currentModified) {
            log.debug("Cache hit for EPUB: {}", epubPath.getFileName());
            return cached;
        }

        log.debug("Cache miss for EPUB: {}, parsing...", epubPath.getFileName());
        CachedEpubMetadata newMetadata = parseEpubMetadata(epubPath, currentModified);
        metadataCache.put(cacheKey, newMetadata);
        return newMetadata;
    }

    private CachedEpubMetadata parseEpubMetadata(Path epubPath, long lastModified) throws IOException {
        try {
            String coverPath = coverDetectorService.detectCoverImagePath(epubPath);

            Book book = new EpubReader().readEpubLazy(epubPath, "UTF-8");

            Resource opfResource = book.getOpfResource();
            String opfPath = opfResource != null ? opfResource.getHref() : "";
            String rootPath = opfPath.contains("/") ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : "";

            Map<String, Long> entrySizes = readArchiveEntrySizes(epubPath);

            List<EpubManifestItem> manifest = mapManifest(book, rootPath, entrySizes);
            List<EpubSpineItem> spine = mapSpine(book, rootPath);
            Map<String, Object> metadata = mapMetadata(book);
            EpubTocItem toc = mapToc(book.getTableOfContents(), rootPath);

            EpubBookInfo bookInfo = EpubBookInfo.builder()
                    .containerPath(opfPath)
                    .rootPath(rootPath)
                    .spine(spine)
                    .manifest(manifest)
                    .toc(toc)
                    .metadata(metadata)
                    .coverPath(coverPath)
                    .build();

            return new CachedEpubMetadata(bookInfo, lastModified, entrySizes);
        } catch (Exception e) {
            throw new IOException("Unable to parse EPUB", e);
        }
    }

    private Map<String, Long> readArchiveEntrySizes(Path epubPath) {
        try {
            List<ArchiveService.Entry> entries = archiveService.getEntries(epubPath);
            if (entries == null || entries.isEmpty()) {
                return Collections.emptyMap();
            }
            Map<String, Long> entrySizes = new HashMap<>(entries.size());
            Set<String> seen = new HashSet<>(entries.size());
            for (ArchiveService.Entry entry : entries) {
                // Preserve the first entry's size to match ZipFile.getEntry() selection
                if (seen.add(entry.name()) && entry.size() >= 0) {
                    entrySizes.put(entry.name(), entry.size());
                }
            }
            return entrySizes;
        } catch (IOException e) {
            log.warn("Unable to read raw ZIP entry sizes for EPUB {}; omitting Content-Length", epubPath.getFileName(), e);
            return Collections.emptyMap();
        }
    }

    private String mapMediaType(MediaType mediaType) {
        // If epub4j cannot find a known media type to assign to the resource
        // it will always return a null for the `MediaType` attached to the resource.
        // This (obviously) causes issues and we need to avoid it.  Instead, we
        // should use the fallback media type.
        if (mediaType == null) {
            return DEFAULT_CONTENT_TYPE;
        }

        return mediaType.name();
    }

    private List<EpubManifestItem> mapManifest(Book book, String rootPath, Map<String, Long> entrySizes) {
        List<EpubManifestItem> manifest = new ArrayList<>();
        for (Resource resource : book.getResources().getAll()) {
            String fullHref = rootPath + resource.getHref();

            // Use EPUB3 manifest item properties directly from the parsed resource
            List<String> properties = null;
            if (resource.getProperties() != null && !resource.getProperties().isEmpty()) {
                properties = resource.getProperties().stream()
                        .map(ManifestItemProperties::getName)
                        .toList();
            }

            manifest.add(EpubManifestItem.builder()
                    .id(resource.getId())
                    .href(fullHref)
                    .mediaType(mapMediaType(resource.getMediaType()))
                    .properties(properties)
                    .size(entrySizes.getOrDefault(fullHref, resource.getSize()))
                    .build());
        }
        return manifest;
    }

    private List<EpubSpineItem> mapSpine(Book book, String rootPath) {
        List<EpubSpineItem> spine = new ArrayList<>();
        for (SpineReference ref : book.getSpine().getSpineReferences()) {
            Resource resource = ref.getResource();
            spine.add(EpubSpineItem.builder()
                    .idref(resource.getId())
                    .href(rootPath + resource.getHref())
                    .mediaType(mapMediaType(resource.getMediaType()))
                    .linear(ref.isLinear())
                    .build());
        }
        return spine;
    }

    private Map<String, Object> mapMetadata(Book book) {
        Map<String, Object> metadata = new HashMap<>();
        Metadata md = book.getMetadata();

        String title = md.getFirstTitle();
        if (title != null && !title.isEmpty()) metadata.put("title", title);

        List<Author> authors = md.getAuthors();
        if (authors != null && !authors.isEmpty()) {
            Author first = authors.getFirst();
            String name = first.getFirstname();
            if (first.getLastname() != null && !first.getLastname().isEmpty()) {
                name = (name != null && !name.isEmpty()) ? name + " " + first.getLastname() : first.getLastname();
            }
            if (name != null && !name.isEmpty()) metadata.put("creator", name);
        }

        String language = md.getLanguage();
        if (language != null && !language.isEmpty()) metadata.put("language", language);

        List<String> publishers = md.getPublishers();
        if (publishers != null && !publishers.isEmpty()) metadata.put("publisher", publishers.getFirst());

        List<Identifier> identifiers = md.getIdentifiers();
        if (identifiers != null && !identifiers.isEmpty()) metadata.put("identifier", identifiers.getFirst().getValue());

        List<String> descriptions = md.getDescriptions();
        if (descriptions != null && !descriptions.isEmpty()) metadata.put("description", descriptions.getFirst());

        // EPUB3 rendition properties
        if (md.getRenditionLayout() != null) metadata.put("rendition:layout", md.getRenditionLayout());
        if (md.getRenditionOrientation() != null) metadata.put("rendition:orientation", md.getRenditionOrientation());
        if (md.getRenditionSpread() != null) metadata.put("rendition:spread", md.getRenditionSpread());
        if (md.getMediaDuration() != null) metadata.put("media:duration", md.getMediaDuration());

        // Page progression direction from spine
        String ppd = book.getSpine().getPageProgressionDirection();
        if (ppd != null && !ppd.isEmpty()) metadata.put("page-progression-direction", ppd);

        return metadata;
    }

    private EpubTocItem mapToc(TableOfContents toc, String rootPath) {
        if (toc == null || toc.getTocReferences() == null || toc.getTocReferences().isEmpty()) {
            return null;
        }
        List<EpubTocItem> children = toc.getTocReferences().stream()
                .map(ref -> mapTocReference(ref, rootPath))
                .filter(Objects::nonNull)
                .toList();

        return EpubTocItem.builder()
                .label("Table of Contents")
                .children(children.isEmpty() ? null : children)
                .build();
    }

    private EpubTocItem mapTocReference(TOCReference tocRef, String rootPath) {
        String label = tocRef.getTitle();
        String href = tocRef.getResource() != null ? rootPath + tocRef.getResource().getHref() : null;
        if (href != null && tocRef.getFragmentId() != null && !tocRef.getFragmentId().isEmpty()) {
            href += "#" + tocRef.getFragmentId();
        }

        List<EpubTocItem> children = null;
        if (tocRef.getChildren() != null && !tocRef.getChildren().isEmpty()) {
            children = tocRef.getChildren().stream()
                    .map(ref -> mapTocReference(ref, rootPath))
                    .filter(Objects::nonNull)
                    .toList();
        }

        return EpubTocItem.builder()
                .label(label)
                .href(href)
                .children(children)
                .build();
    }

    private String normalizePath(String path, String rootPath) {
        if (path == null) return null;

        String normalized = path.startsWith("/") ? path.substring(1) : path;

        if (rootPath != null && !rootPath.isEmpty() && normalized.startsWith(rootPath)) {
            return normalized;
        }

        if (rootPath != null && !rootPath.isEmpty()) {
            return rootPath + normalized;
        }

        return normalized;
    }

    private boolean isValidPath(String path, CachedEpubMetadata metadata) {
        if (path == null) return false;
        if (path.contains("..")) return false;

        return metadata.validPaths.contains(path);
    }

    private void streamEntryFromZip(Path epubPath, String entryName, OutputStream outputStream) throws IOException {
        archiveService.transferEntryTo(epubPath, entryName, outputStream);
    }

    private String guessContentType(String path) {
        if (path == null) return DEFAULT_CONTENT_TYPE;

        int lastDot = path.lastIndexOf('.');
        if (lastDot < 0) return DEFAULT_CONTENT_TYPE;

        String extension = path.substring(lastDot).toLowerCase();
        return CONTENT_TYPE_MAP.getOrDefault(extension, DEFAULT_CONTENT_TYPE);
    }
}
