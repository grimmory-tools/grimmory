package org.booklore.service.fileprocessor;

import org.booklore.controller.AudiobookReaderController;
import org.booklore.mapper.BookMapper;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.settings.LibraryFile;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.repository.BookAdditionalFileRepository;
import org.booklore.repository.BookFileRepository;
import org.booklore.repository.BookRepository;
import org.booklore.service.FileStreamingService;
import org.booklore.service.book.BookCreatorService;
import org.booklore.service.library.LibraryFileHelper;
import org.booklore.service.metadata.MetadataMatchService;
import org.booklore.service.metadata.extractor.AudiobookMetadataExtractor;
import org.booklore.service.metadata.sidecar.SidecarMetadataWriter;
import org.booklore.service.reader.AudioFileUtilityService;
import org.booklore.service.reader.AudioMetadataService;
import org.booklore.service.reader.AudiobookReaderService;
import org.booklore.service.reader.FfprobeService;
import org.booklore.util.FileService;
import org.jaudiotagger.audio.AudioFileIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

import org.booklore.model.enums.MetadataReplaceMode;
import org.booklore.repository.LibraryRepository;
import org.booklore.service.NotificationService;
import org.booklore.service.library.LibraryRescanHelper;
import org.booklore.service.metadata.BookCoverService;
import org.booklore.service.metadata.BookMetadataUpdater;
import org.booklore.service.metadata.extractor.MetadataExtractorFactory;
import org.booklore.task.TaskCancellationManager;
import org.booklore.task.options.LibraryRescanOptions;
import org.booklore.task.options.RescanLibraryContext;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FolderAudiobookChapterRegressionTest {
    @TempDir Path tempDir;

    @Test
    void folderMetadataMustRepresentAllThreeChapterFiles() throws Exception {
        Fixture fixture = createFixture();
        assertThat(fixture.bookFile().getChapterCount()).isEqualTo(3);
        assertThat(fixture.bookFile().getChapters()).hasSize(3);
        long offset = 0;
        for (int i = 0; i < 3; i++) {
            long duration = 1000 + 500L * (i + 1);
            Path track = fixture.folder().resolve("0" + (i + 1) + ".mp3");
            long actualTrackDuration = (long) (AudioFileIO.read(track.toFile())
                    .getAudioHeader().getPreciseTrackLength() * 1000);
            var chapter = fixture.bookFile().getChapters().get(i);
            assertThat(chapter.getIndex()).isEqualTo(i);
            assertThat(chapter.getTitle()).isEqualTo(List.of("Opening — a new day", "Full Audiobook", "Chapter 1").get(i));
            assertThat(chapter.getStartTimeMs()).isEqualTo(offset);
            assertThat(chapter.getEndTimeMs()).isEqualTo(offset + Math.min(duration, actualTrackDuration));
            assertThat(chapter.getDurationMs()).isEqualTo(Math.min(duration, actualTrackDuration));
            offset += actualTrackDuration;
        }
    }

    @Test
    void rescanReplacesStaleChapterCountUsingActualFiles() throws Exception {
        Fixture fixture = createFixture();
        fixture.bookFile().setChapterCount(1);
        fixture.bookFile().setChapters(List.of(fixture.bookFile().getChapters().getFirst()));
        LibraryRepository libraries = mock(LibraryRepository.class);
        BookRepository books = mock(BookRepository.class);
        var library = LibraryEntity.builder().id(1L).name("Diagnostic library").build();
        when(libraries.findById(1L)).thenReturn(Optional.of(library));
        when(books.findAllWithMetadataByLibraryId(1L)).thenReturn(List.of(fixture.book()));
        MetadataExtractorFactory factory = mock(MetadataExtractorFactory.class);
        when(factory.extractMetadata(org.mockito.ArgumentMatchers.eq(BookFileType.AUDIOBOOK),
                org.mockito.ArgumentMatchers.any(java.io.File.class)))
                .thenAnswer(invocation -> fixture.extractor().extractMetadata(invocation.getArgument(1)));
        LibraryRescanHelper helper = new LibraryRescanHelper(libraries, factory,
                mock(BookMetadataUpdater.class), mock(NotificationService.class), mock(TaskCancellationManager.class),
                books, fixture.processor(), mock(BookCoverService.class));
        helper.handleRescanOptions(RescanLibraryContext.builder().libraryId(1L)
                .options(LibraryRescanOptions.builder().metadataReplaceMode(MetadataReplaceMode.REPLACE_ALL)
                        .updateMetadataFromFiles(true).build()).build(), null);
        assertThat(fixture.bookFile().getChapterCount()).isEqualTo(3);
        assertThat(fixture.bookFile().getChapters()).hasSize(3);
    }

    @Test
    void folderReaderReturnsAllTracksAndStreamsSelectedFile() throws Exception {
        Fixture fixture = createFixture();
        AudioFileUtilityService utility = new AudioFileUtilityService();
        AudioMetadataService metadataService = new AudioMetadataService(utility, fixture.extractor(), mock(BookFileRepository.class));
        BookRepository repository = mock(BookRepository.class);
        when(repository.findByIdForAudiobook(1L)).thenReturn(Optional.of(fixture.book()));
        AudiobookReaderService reader = new AudiobookReaderService(repository, metadataService, utility, new FileStreamingService());
        AudiobookReaderController controller = new AudiobookReaderController(reader);
        var info = controller.getAudiobookInfo(1L, null).getBody();
        assertThat(info).isNotNull();
        assertThat(info.isFolderBased()).isTrue();
        assertThat(info.getTracks()).hasSize(3);
        for (int i = 0; i < 3; i++) {
            Path expected = fixture.folder().resolve("0" + (i + 1) + ".mp3");
            assertThat(info.getTracks().get(i).getFileName()).isEqualTo(expected.getFileName().toString());
            MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/audiobooks/1/track/" + i + "/stream");
            MockHttpServletResponse response = new MockHttpServletResponse();
            controller.streamTrack(1L, i, null, request, response);
            assertThat(response.getStatus()).isEqualTo(200);
            assertThat(response.getContentAsByteArray()).isEqualTo(Files.readAllBytes(expected));
        }
    }

    private Fixture createFixture() throws Exception {
        Path folder = Files.createDirectory(tempDir.resolve("Diagnostic Book"));
        for (int i = 1; i <= 3; i++) {
            writeTaggedSilentMp3(folder.resolve("0" + i + ".mp3"), i);
        }
        LibraryPathEntity libraryPath = LibraryPathEntity.builder().id(1L).path(tempDir.toString()).build();
        LibraryEntity library = LibraryEntity.builder().name("Diagnostic library").libraryPaths(List.of(libraryPath)).build();
        List<LibraryFile> files = new LibraryFileHelper().getLibraryFiles(library);
        assertThat(files).hasSize(1);
        LibraryFile scanned = files.getFirst();
        assertThat(scanned.isFolderBased()).isTrue();
        assertThat(scanned.getFullPath()).isEqualTo(folder);
        BookEntity book = new BookEntity();
        book.setId(1L);
        book.setLibraryPath(libraryPath);
        BookFileEntity bookFile = BookFileEntity.builder().id(1L).book(book)
                .fileName(scanned.getFileName()).fileSubPath(scanned.getFileSubPath())
                .isBookFormat(true).folderBased(scanned.isFolderBased()).bookType(BookFileType.AUDIOBOOK).build();
        book.setBookFiles(Set.of(bookFile));
        FfprobeService ffprobe = mock(FfprobeService.class);

        AudiobookMetadataExtractor extractor = new AudiobookMetadataExtractor(JsonMapper.shared(), ffprobe);
        for (int i = 1; i <= 3; i++) {
            Path track = folder.resolve("0" + i + ".mp3");
            BookMetadata metadata = extractor.extractMetadata(track.toFile());
            assertThat(metadata).isNotNull();
            assertThat(metadata.getAudiobookMetadata().getChapters()).hasSize(1);
            var chapter = metadata.getAudiobookMetadata().getChapters().getFirst();
            assertThat(chapter.getTitle()).isEqualTo("Full Audiobook");
            assertThat(chapter.getStartTimeMs()).isZero();
            assertThat(chapter.getEndTimeMs()).isGreaterThan(0L);
        }
        AudiobookProcessor processor = new AudiobookProcessor(mock(BookRepository.class), mock(BookAdditionalFileRepository.class), mock(BookCreatorService.class), mock(BookMapper.class), mock(FileService.class), mock(MetadataMatchService.class), mock(SidecarMetadataWriter.class), extractor, new AudioFileUtilityService());
        processor.setAudiobookTechnicalMetadata(book, extractor.extractMetadata(folder.resolve("01.mp3").toFile()));
        return new Fixture(book, bookFile, folder, extractor, processor);
    }

    // Build valid MPEG-1 Layer III silence in memory: each 128 kbps, 44.1 kHz,
    // mono frame has a four-byte header and zero side-information/main data.
    // An ID3v2.3 CHAP + ordered top-level CTOC precedes the audio. No FFmpeg,
    // external binaries, copyrighted audio or checked-in binary fixtures needed.
    private void writeTaggedSilentMp3(Path path, int track) throws Exception {
        int millis = 1000 + 500 * track;
        var tagFrames = new ByteArrayOutputStream();
        tagFrames.write(frame("TIT2", text("Track " + track)));
        tagFrames.write(frame("TALB", text("Diagnostic Book")));

        var chapter = new ByteArrayOutputStream();
        var chapterData = new DataOutputStream(chapter);
        String chapterId = List.of("ch1", "opaque_7f3ce", "uuid_without_title").get(track - 1);
        chapterData.writeBytes(chapterId);
        chapterData.writeByte(0);
        chapterData.writeInt(0);
        chapterData.writeInt(millis);
        chapterData.writeInt(-1);
        chapterData.writeInt(-1);
        // Real nested title, not the machine element ID. Include a preceding
        // subtitle frame and UTF-16 encoding (valid in ID3v2.3), then a genuine
        // "Full Audiobook" title and a chapter with no title at all.
        if (track == 1) {
            chapterData.write(frame("TIT3", text("Subtitle")));
            var title = new ByteArrayOutputStream();
            title.write(1); // UTF-16 with BOM
            title.write("Opening — a new day".getBytes(StandardCharsets.UTF_16));
            chapterData.write(frame("TIT2", title.toByteArray()));
        } else if (track == 2) {
            chapterData.write(frame("TIT2", text("Full Audiobook")));
        }
        tagFrames.write(frame("CHAP", chapter.toByteArray()));

        var toc = new ByteArrayOutputStream();
        var tocData = new DataOutputStream(toc);
        tocData.writeBytes("toc");
        tocData.writeByte(0);
        tocData.writeByte(3); // top-level, ordered
        tocData.writeByte(1);
        tocData.writeBytes(chapterId);
        tocData.writeByte(0);
        tagFrames.write(frame("CTOC", toc.toByteArray()));

        var output = new ByteArrayOutputStream();
        output.write(new byte[]{'I', 'D', '3', 3, 0, 0});
        int size = tagFrames.size();
        output.write(new byte[]{(byte) ((size >>> 21) & 0x7f), (byte) ((size >>> 14) & 0x7f),
                (byte) ((size >>> 7) & 0x7f), (byte) (size & 0x7f)});
        tagFrames.writeTo(output);
        byte[] silentFrame = new byte[417];
        silentFrame[0] = (byte) 0xff;
        silentFrame[1] = (byte) 0xfb;
        silentFrame[2] = (byte) 0x90;
        silentFrame[3] = (byte) 0xc4;
        int frameCount = (int) Math.ceil(millis * 44.1 / 1152);
        for (int i = 0; i < frameCount; i++) output.write(silentFrame);
        Files.write(path, output.toByteArray());
    }

    private byte[] text(String value) {
        return ("\0" + value).getBytes(StandardCharsets.ISO_8859_1);
    }

    private byte[] frame(String id, byte[] payload) throws Exception {
        var bytes = new ByteArrayOutputStream();
        var data = new DataOutputStream(bytes);
        data.writeBytes(id);
        data.writeInt(payload.length);
        data.writeShort(0);
        data.write(payload);
        return bytes.toByteArray();
    }

    private record Fixture(BookEntity book, BookFileEntity bookFile, Path folder, AudiobookMetadataExtractor extractor,
                           AudiobookProcessor processor) {}
}
