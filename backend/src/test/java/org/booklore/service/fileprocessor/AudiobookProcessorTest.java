package org.booklore.service.fileprocessor;

import org.booklore.mapper.BookMapper;
import org.booklore.model.dto.AudiobookMetadata;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.repository.BookAdditionalFileRepository;
import org.booklore.repository.BookRepository;
import org.booklore.repository.BookFileRepository;
import org.booklore.service.book.BookCreatorService;
import org.booklore.service.metadata.MetadataMatchService;
import org.booklore.service.metadata.extractor.AudiobookMetadataExtractor;
import org.booklore.service.metadata.sidecar.SidecarMetadataWriter;
import org.booklore.service.reader.FfprobeService;
import org.booklore.service.reader.AudioFileUtilityService;
import org.booklore.service.reader.AudioMetadataService;
import org.booklore.util.FileService;
import org.jaudiotagger.audio.AudioFile;
import org.jaudiotagger.audio.AudioFileIO;
import org.jaudiotagger.audio.AudioHeader;
import org.jaudiotagger.tag.FieldKey;
import org.jaudiotagger.tag.id3.AbstractID3v2Frame;
import org.jaudiotagger.tag.id3.AbstractID3v2Tag;
import org.jaudiotagger.tag.id3.ID3v2ChapterFrames;
import org.jaudiotagger.tag.id3.framebody.FrameBodyCHAP;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.when;

class AudiobookProcessorTest {

    @TempDir
    Path tempDir;

    @Test
    void setAudiobookTechnicalMetadata_sumsAllFolderTrackDurations() throws Exception {
        Path audiobookFolder = Files.createDirectory(tempDir.resolve("Example Book"));
        Path firstTrack = Files.createFile(audiobookFolder.resolve("01.mp3"));
        Path secondTrack = Files.createFile(audiobookFolder.resolve("02.mp3"));

        BookEntity book = createFolderBasedAudiobook(audiobookFolder);
        BookFileEntity audiobookFile = book.getPrimaryBookFile();
        AudioFile firstAudioFile = mockAudioFile(26_760.0);
        AudioFile secondAudioFile = mockAudioFile(24_540.0);

        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            audioFileIO.when(() -> AudioFileIO.read(firstTrack.toFile())).thenReturn(firstAudioFile);
            audioFileIO.when(() -> AudioFileIO.read(secondTrack.toFile())).thenReturn(secondAudioFile);

            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(26_760L));

            audioFileIO.verify(() -> AudioFileIO.read(firstTrack.toFile()));
            audioFileIO.verify(() -> AudioFileIO.read(secondTrack.toFile()));
        }

        assertThat(audiobookFile.getDurationSeconds()).isEqualTo(51_300L);
        assertThat(audiobookFile.getBitrate()).isEqualTo(128);
        assertThat(audiobookFile.getCodec()).isEqualTo("MP3");
    }

    @Test
    void setAudiobookTechnicalMetadata_sumsMillisecondsBeforeRoundingToSeconds() throws Exception {
        Path audiobookFolder = Files.createDirectory(tempDir.resolve("Precise Duration"));
        Path firstTrack = Files.createFile(audiobookFolder.resolve("01.mp3"));
        Path secondTrack = Files.createFile(audiobookFolder.resolve("02.mp3"));
        BookEntity book = createFolderBasedAudiobook(audiobookFolder);
        AudioFile firstAudioFile = mockAudioFile(10.75);
        AudioFile secondAudioFile = mockAudioFile(20.75);

        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            audioFileIO.when(() -> AudioFileIO.read(firstTrack.toFile())).thenReturn(firstAudioFile);
            audioFileIO.when(() -> AudioFileIO.read(secondTrack.toFile())).thenReturn(secondAudioFile);

            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(11L));
        }

        assertThat(book.getPrimaryBookFile().getDurationSeconds()).isEqualTo(32L);
    }

    @Test
    void setAudiobookTechnicalMetadata_extractsFirstTrackWhenDurationIsMissing() throws Exception {
        Path audiobookFolder = Files.createDirectory(tempDir.resolve("Missing Duration"));
        Path firstTrack = Files.createFile(audiobookFolder.resolve("01.mp3"));
        Path secondTrack = Files.createFile(audiobookFolder.resolve("02.mp3"));
        BookEntity book = createFolderBasedAudiobook(audiobookFolder);
        AudioFile firstAudioFile = mockAudioFile(120.0);
        AudioFile secondAudioFile = mockAudioFile(180.0);

        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            audioFileIO.when(() -> AudioFileIO.read(firstTrack.toFile())).thenReturn(firstAudioFile);
            audioFileIO.when(() -> AudioFileIO.read(secondTrack.toFile())).thenReturn(secondAudioFile);

            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(null));

            audioFileIO.verify(() -> AudioFileIO.read(firstTrack.toFile()));
            audioFileIO.verify(() -> AudioFileIO.read(secondTrack.toFile()));
        }

        assertThat(book.getPrimaryBookFile().getDurationSeconds()).isEqualTo(300L);
    }

    @Test
    void setAudiobookTechnicalMetadata_preservesDurationForEmptyFolder() throws Exception {
        Path audiobookFolder = Files.createDirectory(tempDir.resolve("Empty Folder"));
        BookEntity book = createFolderBasedAudiobook(audiobookFolder);

        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(600L));

            audioFileIO.verifyNoInteractions();
        }

        assertThat(book.getPrimaryBookFile().getDurationSeconds()).isEqualTo(600L);
    }

    @Test
    void setAudiobookTechnicalMetadata_skipsInvalidLaterTracks() throws Exception {
        Path audiobookFolder = Files.createDirectory(tempDir.resolve("Invalid Tracks"));
        Path firstTrack = Files.createFile(audiobookFolder.resolve("01.mp3"));
        Path zeroDurationTrack = Files.createFile(audiobookFolder.resolve("02.mp3"));
        Path unreadableTrack = Files.createFile(audiobookFolder.resolve("03.mp3"));
        BookEntity book = createFolderBasedAudiobook(audiobookFolder);
        AudioFile firstAudioFile = mockAudioFile(240.0);
        AudioFile zeroDurationAudioFile = mockAudioFile(0.0);

        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            audioFileIO.when(() -> AudioFileIO.read(firstTrack.toFile())).thenReturn(firstAudioFile);
            audioFileIO.when(() -> AudioFileIO.read(zeroDurationTrack.toFile())).thenReturn(zeroDurationAudioFile);
            audioFileIO.when(() -> AudioFileIO.read(unreadableTrack.toFile()))
                    .thenThrow(new RuntimeException("unreadable"));

            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(240L));

            audioFileIO.verify(() -> AudioFileIO.read(zeroDurationTrack.toFile()));
            audioFileIO.verify(() -> AudioFileIO.read(unreadableTrack.toFile()));
        }

        assertThat(book.getPrimaryBookFile().getDurationSeconds()).isEqualTo(240L);
    }

    @Test
    void setAudiobookTechnicalMetadata_leavesDurationNullWhenNoDurationIsAvailable() throws Exception {
        Path audiobookFolder = Files.createDirectory(tempDir.resolve("No Durations"));
        Path firstTrack = Files.createFile(audiobookFolder.resolve("01.mp3"));
        BookEntity book = createFolderBasedAudiobook(audiobookFolder);
        AudioFile zeroDurationAudioFile = mockAudioFile(0.0);

        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            audioFileIO.when(() -> AudioFileIO.read(firstTrack.toFile())).thenReturn(zeroDurationAudioFile);

            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(null));

            audioFileIO.verify(() -> AudioFileIO.read(firstTrack.toFile()));
        }

        assertThat(book.getPrimaryBookFile().getDurationSeconds()).isNull();
    }

    @Test
    void folderChaptersFollowPlaybackOrderWithGlobalOffsetsAndUniqueIndices() throws Exception {
        Path folder = Files.createDirectory(tempDir.resolve("Chapters"));
        Path second = Files.createFile(folder.resolve("02.mp3"));
        Path first = Files.createFile(folder.resolve("1.mp3"));
        Path third = Files.createFile(folder.resolve("10.mp3"));
        BookEntity book = createFolderBasedAudiobook(folder);
        BookMetadata initial = createMetadata(20L);
        initial.getAudiobookMetadata().setChapterCount(1);
        initial.getAudiobookMetadata().setChapters(List.of(chapter("Second", 0, 20000)));
        AudioFile firstTrack = mockAudioFile(10.5);
        AbstractID3v2Tag tagged = mock(AbstractID3v2Tag.class);
        when(firstTrack.getTag()).thenReturn(tagged);
        var intro = id3Chapter("Intro", 0, 5000);
        var continuation = id3Chapter("Continued", 5000, 10500);
        when(tagged.getFrame(ID3v2ChapterFrames.FRAME_ID_CHAPTER)).thenReturn(List.of(intro, continuation));
        AudioFile secondTrack = mockAudioFile(20.0);
        AudioFile lastTrack = mockAudioFile(30.0);
        AbstractID3v2Tag unchaptered = mock(AbstractID3v2Tag.class);
        when(lastTrack.getTag()).thenReturn(unchaptered);
        when(unchaptered.getFirst(FieldKey.TITLE)).thenReturn("Third");
        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            audioFileIO.when(() -> AudioFileIO.read(first.toFile())).thenReturn(firstTrack);
            audioFileIO.when(() -> AudioFileIO.read(second.toFile())).thenReturn(secondTrack);
            audioFileIO.when(() -> AudioFileIO.read(third.toFile())).thenReturn(lastTrack);
            createProcessor().setAudiobookTechnicalMetadata(book, initial);
        }
        var file = book.getPrimaryBookFile();
        assertThat(file.getChapterCount()).isEqualTo(4);
        assertThat(file.getChapters()).extracting(BookFileEntity.AudioFileChapter::getTitle)
                .containsExactly("Intro", "Continued", "Second", "Third");
        assertThat(file.getChapters()).extracting(BookFileEntity.AudioFileChapter::getIndex)
                .containsExactly(0, 1, 2, 3);
        assertThat(file.getChapters()).extracting(BookFileEntity.AudioFileChapter::getStartTimeMs)
                .containsExactly(0L, 5000L, 10500L, 30500L);
        assertThat(file.getChapters()).extracting(BookFileEntity.AudioFileChapter::getEndTimeMs)
                .containsExactly(5000L, 10500L, 30500L, 60500L);
        assertThat(file.getDurationSeconds()).isEqualTo(61L);
    }

    @Test
    void folderTrackWithMalformedTitleRetainsDurationAndChapterBoundary() throws Exception {
        Path folder = Files.createDirectory(tempDir.resolve("Malformed Tag"));
        Path first = Files.createFile(folder.resolve("01.mp3"));
        Path second = Files.createFile(folder.resolve("02.mp3"));
        BookEntity book = createFolderBasedAudiobook(folder);
        AudioFile firstTrack = mockAudioFile(10.0);
        AudioFile secondTrack = mockAudioFile(20.0);
        AbstractID3v2Tag malformed = mock(AbstractID3v2Tag.class);
        when(secondTrack.getTag()).thenReturn(malformed);
        when(malformed.getFirst(FieldKey.TITLE)).thenThrow(new IllegalStateException("malformed title"));
        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            audioFileIO.when(() -> AudioFileIO.read(first.toFile())).thenReturn(firstTrack);
            audioFileIO.when(() -> AudioFileIO.read(second.toFile())).thenReturn(secondTrack);
            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(10L));
        }
        var file = book.getPrimaryBookFile();
        assertThat(file.getDurationSeconds()).isEqualTo(30L);
        assertThat(file.getChapterCount()).isEqualTo(2);
        assertThat(file.getChapters()).extracting(BookFileEntity.AudioFileChapter::getEndTimeMs)
                .containsExactly(10000L, 30000L);
    }

    @Test
    void singleFileEmbeddedChaptersRemainUnchanged() throws Exception {
        Path folder = Files.createDirectory(tempDir.resolve("Single Book"));
        BookEntity book = createFolderBasedAudiobook(folder);
        book.getPrimaryBookFile().setFolderBased(false);
        BookMetadata initial = createMetadata(40L);
        initial.getAudiobookMetadata().setChapterCount(2);
        initial.getAudiobookMetadata().setChapters(List.of(chapter("A", 0, 15000), chapter("B", 15000, 40000)));
        try (MockedStatic<AudioFileIO> audioFileIO = mockStatic(AudioFileIO.class)) {
            createProcessor().setAudiobookTechnicalMetadata(book, initial);
            audioFileIO.verifyNoInteractions();
        }
        var file = book.getPrimaryBookFile();
        assertThat(file.getChapterCount()).isEqualTo(2);
        assertThat(file.getChapters()).extracting(BookFileEntity.AudioFileChapter::getEndTimeMs)
                .containsExactly(15000L, 40000L);
    }

    @Test
    void folderNormalizesChapterBoundsAndUsesFullTrackFallbackOnlyWhenNeeded() throws Exception {
        Path folder = Files.createDirectory(tempDir.resolve("Bounds"));
        Path first = Files.createFile(folder.resolve("01.mp3"));
        Path second = Files.createFile(folder.resolve("02.mp3"));
        BookEntity book = createFolderBasedAudiobook(folder);
        BookMetadata initial = createMetadata(10L);
        initial.getAudiobookMetadata().setChapters(List.of(
                AudiobookMetadata.ChapterInfo.builder().title("Absent start").endTimeMs(1L).build(),
                AudiobookMetadata.ChapterInfo.builder().title("Absent end").startTimeMs(1L).build(),
                chapter("Inverted", 5000, 4000),
                chapter("Full Audiobook", -1000, 14_000)));
        var firstTrack = mockAudioFile(10.0009);
        var secondTrack = mockAudioFile(20.0009);
        AbstractID3v2Tag unplayableChapters = mock(AbstractID3v2Tag.class);
        when(secondTrack.getTag()).thenReturn(unplayableChapters);
        var invalidChapter = id3Chapter("Invalid", 40_000, 50_000);
        when(unplayableChapters.getFrame(ID3v2ChapterFrames.FRAME_ID_CHAPTER))
                .thenReturn(List.of(invalidChapter));
        try (MockedStatic<AudioFileIO> io = mockStatic(AudioFileIO.class)) {
            io.when(() -> AudioFileIO.read(first.toFile())).thenReturn(firstTrack);
            io.when(() -> AudioFileIO.read(second.toFile())).thenReturn(secondTrack);
            createProcessor().setAudiobookTechnicalMetadata(book, initial);
        }
        assertThat(book.getPrimaryBookFile().getChapters()).containsExactly(
                BookFileEntity.AudioFileChapter.builder().index(0).title("Full Audiobook")
                        .startTimeMs(0L).endTimeMs(10_000L).durationMs(10_000L).build(),
                BookFileEntity.AudioFileChapter.builder().index(1).title("02")
                        .startTimeMs(10_000L).endTimeMs(30_000L).durationMs(20_000L).build());
    }

    @Test
    void folderReaderAndChaptersShareOffsetsAfterInvalidDurationsAndMalformedTitle() throws Exception {
        var folder = Files.createDirectory(tempDir.resolve("Reader consistency"));
        var first = Files.createFile(folder.resolve("01.mp3"));
        var invalid = Files.createFile(folder.resolve("02.mp3"));
        var middle = Files.createFile(folder.resolve("03.mp3"));
        var unreadable = Files.createFile(folder.resolve("04.mp3"));
        var last = Files.createFile(folder.resolve("05.mp3"));
        var book = createFolderBasedAudiobook(folder);
        book.setId(1L);
        var malformed = mockAudioFile(20.0009);
        var tag = mock(AbstractID3v2Tag.class);
        when(malformed.getTag()).thenReturn(tag);
        when(tag.getFirst(FieldKey.TITLE)).thenThrow(new IllegalStateException("malformed"));
        var initial = createMetadata(10L);
        initial.getAudiobookMetadata().setChapters(List.of(AudiobookMetadata.ChapterInfo.builder()
                .title("Full Audiobook").synthetic(true).startTimeMs(0L).endTimeMs(10_000L).build()));
        var firstFile = mockAudioFile(10.0009);
        var invalidFile = mockAudioFile(Double.POSITIVE_INFINITY);
        var lastFile = mockAudioFile(5.0009);
        try (MockedStatic<AudioFileIO> io = mockStatic(AudioFileIO.class)) {
            io.when(() -> AudioFileIO.read(first.toFile())).thenReturn(firstFile);
            io.when(() -> AudioFileIO.read(invalid.toFile())).thenReturn(invalidFile);
            io.when(() -> AudioFileIO.read(middle.toFile())).thenReturn(malformed);
            io.when(() -> AudioFileIO.read(unreadable.toFile())).thenThrow(new IllegalStateException("unreadable"));
            io.when(() -> AudioFileIO.read(last.toFile())).thenReturn(lastFile);
            createProcessor().setAudiobookTechnicalMetadata(book, initial);
            var reader = new AudioMetadataService(new AudioFileUtilityService(),
                    mock(AudiobookMetadataExtractor.class), mock(BookFileRepository.class));
            var tracks = reader.getMetadata(book.getPrimaryBookFile(), folder).getTracks();
            assertThat(tracks).hasSize(5);
            assertThat(tracks.get(1).getDurationMs()).isNull();
            assertThat(tracks.get(3).getDurationMs()).isNull();
            assertThat(tracks.get(2).getTitle()).isEqualTo("03");
            assertThat(tracks.get(2).getCumulativeStartMs()).isEqualTo(10_000L);
            assertThat(tracks.get(4).getCumulativeStartMs()).isEqualTo(30_000L);
            assertThat(reader.getMetadata(book.getPrimaryBookFile(), folder).getDurationMs()).isEqualTo(35_000L);
        }
        assertThat(book.getPrimaryBookFile().getChapters()).extracting(BookFileEntity.AudioFileChapter::getStartTimeMs)
                .containsExactly(0L, 10_000L, 30_000L);
        assertThat(book.getPrimaryBookFile().getChapters()).extracting(BookFileEntity.AudioFileChapter::getTitle)
                .containsExactly("01", "03", "05");
        assertThat(book.getPrimaryBookFile().getDurationSeconds()).isEqualTo(35L);
    }

    @Test
    void invalidMetadataSourceDoesNotInventOffsetFromRoundedDuration() throws Exception {
        var folder = Files.createDirectory(tempDir.resolve("Unreadable first"));
        var first = Files.createFile(folder.resolve("01.mp3"));
        var last = Files.createFile(folder.resolve("02.mp3"));
        var book = createFolderBasedAudiobook(folder);
        var invalidFile = mockAudioFile(Double.NaN);
        var lastFile = mockAudioFile(20.0);
        try (MockedStatic<AudioFileIO> io = mockStatic(AudioFileIO.class)) {
            io.when(() -> AudioFileIO.read(first.toFile())).thenReturn(invalidFile);
            io.when(() -> AudioFileIO.read(last.toFile())).thenReturn(lastFile);
            createProcessor().setAudiobookTechnicalMetadata(book, createMetadata(10L));
        }
        assertThat(book.getPrimaryBookFile().getDurationSeconds()).isEqualTo(20L);
        assertThat(book.getPrimaryBookFile().getChapters()).containsExactly(
                BookFileEntity.AudioFileChapter.builder().index(0).title("02")
                        .startTimeMs(0L).endTimeMs(20_000L).durationMs(20_000L).build());
    }

    private AudiobookMetadata.ChapterInfo chapter(String title, long start, long end) {
        return AudiobookMetadata.ChapterInfo.builder().index(0).title(title)
                .startTimeMs(start).endTimeMs(end).durationMs(end - start).build();
    }

    private AbstractID3v2Frame id3Chapter(String id, long start, long end) {
        FrameBodyCHAP body = mock(FrameBodyCHAP.class);
        when(body.getObjectValue("ElementID")).thenReturn(id);
        when(body.getObjectValue("StartTime")).thenReturn(start);
        when(body.getObjectValue("EndTime")).thenReturn(end);
        AbstractID3v2Frame frame = mock(AbstractID3v2Frame.class);
        when(frame.getBody()).thenReturn(body);
        return frame;
    }

    private AudiobookProcessor createProcessor() {
        AudiobookMetadataExtractor extractor = new AudiobookMetadataExtractor(
                JsonMapper.shared(), mock(FfprobeService.class));
        return new AudiobookProcessor(
                mock(BookRepository.class),
                mock(BookAdditionalFileRepository.class),
                mock(BookCreatorService.class),
                mock(BookMapper.class),
                mock(FileService.class),
                mock(MetadataMatchService.class),
                mock(SidecarMetadataWriter.class),
                extractor, new AudioFileUtilityService());
    }

    private BookEntity createFolderBasedAudiobook(Path audiobookFolder) {
        BookEntity book = new BookEntity();
        book.setLibraryPath(LibraryPathEntity.builder().path(tempDir.toString()).build());

        BookFileEntity audiobookFile = BookFileEntity.builder()
                .id(1L)
                .book(book)
                .fileName(audiobookFolder.getFileName().toString())
                .fileSubPath("")
                .isBookFormat(true)
                .folderBased(true)
                .bookType(BookFileType.AUDIOBOOK)
                .build();
        book.setBookFiles(Set.of(audiobookFile));
        return book;
    }

    private BookMetadata createMetadata(Long durationSeconds) {
        return BookMetadata.builder()
                .audiobookMetadata(AudiobookMetadata.builder()
                        .durationSeconds(durationSeconds)
                        .bitrate(128)
                        .codec("MP3")
                        .build())
                .build();
    }

    private AudioFile mockAudioFile(double durationSeconds) {
        AudioHeader header = mock(AudioHeader.class);
        when(header.getPreciseTrackLength()).thenReturn(durationSeconds);
        AudioFile audioFile = mock(AudioFile.class);
        when(audioFile.getAudioHeader()).thenReturn(header);
        return audioFile;
    }
}
