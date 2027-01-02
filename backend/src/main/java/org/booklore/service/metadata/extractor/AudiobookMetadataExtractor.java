package org.booklore.service.metadata.extractor;

import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;
import org.booklore.model.dto.AudiobookMetadata;
import org.booklore.model.dto.BookMetadata;
import org.booklore.service.reader.FfprobeService;
import org.booklore.service.reader.AudioFileUtilityService;
import org.jaudiotagger.audio.AudioFile;
import org.jaudiotagger.audio.AudioFileIO;
import org.jaudiotagger.audio.AudioHeader;
import org.jaudiotagger.tag.FieldKey;
import org.jaudiotagger.tag.Tag;
import org.jaudiotagger.tag.id3.AbstractID3v2Frame;
import org.jaudiotagger.tag.id3.AbstractID3v2Tag;
import org.jaudiotagger.tag.id3.ID3v2ChapterFrames;
import org.jaudiotagger.tag.id3.ID3v23Frame;
import org.jaudiotagger.tag.id3.ID3v24Frame;
import org.jaudiotagger.tag.id3.framebody.FrameBodyCHAP;
import org.jaudiotagger.tag.id3.framebody.FrameBodyTIT2;
import org.jaudiotagger.tag.id3.framebody.FrameBodyUnsupported;
import org.jaudiotagger.tag.images.Artwork;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.File;
import java.nio.ByteBuffer;
import java.nio.file.Path;
import java.nio.file.Files;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.TimeUnit;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.regex.Pattern;

@Slf4j
@Component
@AllArgsConstructor
public class AudiobookMetadataExtractor implements FileMetadataExtractor {

    private static final Pattern CHAPTER_PATTERN = Pattern.compile("(?i)^(chp?|chapter)?\\d+$");
    private static final Pattern NON_DIGIT_PATTERN = Pattern.compile("[^0-9]");
    private static final int CHAPTER_PROBE_TIMEOUT_SECONDS = 10;
    private static final long MAX_CHAPTER_PROBE_BYTES = 16L * 1024 * 1024;
    private final ObjectMapper mapper;
    private final FfprobeService ffprobeService;

    static {
        Logger.getLogger("org.jaudiotagger").setLevel(Level.WARNING);
    }

    @Override
    public BookMetadata extractMetadata(File audioFile) {
        try {
            AudioFile f = AudioFileIO.read(audioFile);
            Tag tag = readTag(f);
            AudioHeader header = f.getAudioHeader();

            BookMetadata.BookMetadataBuilder builder = BookMetadata.builder();
            AudiobookMetadata.AudiobookMetadataBuilder audiobookBuilder = AudiobookMetadata.builder();

            extractAudioHeaderInfo(audiobookBuilder, header);

            List<AudiobookMetadata.ChapterInfo> chapters = extractChapters(audioFile, f, header);
            if (chapters != null && !chapters.isEmpty()) {
                audiobookBuilder.chapters(chapters);
                audiobookBuilder.chapterCount(chapters.size());
            }

            if (tag != null) {
                String narrator = readTagField(tag, FieldKey.COMPOSER);
                if (StringUtils.isNotBlank(narrator)) {
                    builder.narrator(narrator);
                }
            }

            builder.audiobookMetadata(audiobookBuilder.build());

            if (tag == null) {
                builder.title(FilenameUtils.getBaseName(audioFile.getName()));
                return builder.build();
            }

            String album = readTagField(tag, FieldKey.ALBUM);
            String title = readTagField(tag, FieldKey.TITLE);
            if (StringUtils.isNotBlank(album)) {
                builder.title(album);
            } else if (StringUtils.isNotBlank(title)) {
                builder.title(title);
            } else {
                builder.title(FilenameUtils.getBaseName(audioFile.getName()));
            }

            String albumArtist = readTagField(tag, FieldKey.ALBUM_ARTIST);
            String artist = readTagField(tag, FieldKey.ARTIST);
            List<String> authors = new ArrayList<>();
            if (StringUtils.isNotBlank(albumArtist)) {
                authors.add(albumArtist);
            } else if (StringUtils.isNotBlank(artist)) {
                authors.add(artist);
            }
            if (!authors.isEmpty()) {
                builder.authors(authors);
            }

            String comment = readTagField(tag, FieldKey.COMMENT);
            if (StringUtils.isNotBlank(comment)) {
                builder.description(comment);
            }

            String publisher = readTagField(tag, FieldKey.RECORD_LABEL);
            if (StringUtils.isNotBlank(publisher)) {
                builder.publisher(publisher);
            }

            String year = readTagField(tag, FieldKey.YEAR);
            if (StringUtils.isNotBlank(year)) {
                try {
                    int yearInt = Integer.parseInt(year.trim().substring(0, Math.min(4, year.trim().length())));
                    if (yearInt >= 1 && yearInt <= 9999) {
                        builder.publishedDate(LocalDate.of(yearInt, 1, 1));
                    }
                } catch (NumberFormatException _) {
                }
            }

            String genre = readTagField(tag, FieldKey.GENRE);
            if (StringUtils.isNotBlank(genre)) {
                Set<String> categories = new HashSet<>();
                categories.add(genre);
                builder.categories(categories);
            }

            String language = readTagField(tag, FieldKey.LANGUAGE);
            if (StringUtils.isNotBlank(language)) {
                builder.language(language);
            }

            String grouping = readTagField(tag, FieldKey.GROUPING);
            if (StringUtils.isNotBlank(grouping)) {
                builder.seriesName(grouping);
            }

            String trackNo = readTagField(tag, FieldKey.TRACK);
            if (StringUtils.isNotBlank(trackNo)) {
                try {
                    String trackNum = trackNo.contains("/") ? trackNo.split("/")[0] : trackNo;
                    builder.seriesNumber((float) Integer.parseInt(trackNum.trim()));
                } catch (NumberFormatException _) {
                }
            }

            String trackTotal = readTagField(tag, FieldKey.TRACK_TOTAL);
            if (StringUtils.isNotBlank(trackTotal)) {
                try {
                    builder.seriesTotal(Integer.parseInt(trackTotal.trim()));
                } catch (NumberFormatException _) {
                }
            }

            return builder.build();

        } catch (Exception e) {
            log.error("Failed to read metadata from audio file {}: {}", audioFile.getName(), e.getMessage(), e);
            return BookMetadata.builder()
                    .title(FilenameUtils.getBaseName(audioFile.getName()))
                    .build();
        }
    }

    public Long extractDurationMillis(File audioFile) {
        try {
            return AudioFileUtilityService.durationMillis(AudioFileIO.read(audioFile).getAudioHeader());
        } catch (Exception e) {
            log.warn("Failed to read duration from audio file {}: {}", audioFile.getName(), e.getMessage());
            return null;
        }
    }

    private Tag readTag(AudioFile file) {
        try {
            return file.getTag();
        } catch (RuntimeException e) {
            log.debug("Failed to read audio tags: {}", e.getMessage());
            return null;
        }
    }

    private String readTagField(Tag tag, FieldKey key) {
        try {
            return tag == null ? null : tag.getFirst(key);
        } catch (RuntimeException e) {
            log.debug("Failed to read audio tag {}: {}", key, e.getMessage());
            return null;
        }
    }

    public record FolderTrackMetadata(Long durationMillis, String title, List<AudiobookMetadata.ChapterInfo> chapters) {}

    public FolderTrackMetadata extractFolderTrackMetadata(File audioFile, List<AudiobookMetadata.ChapterInfo> knownChapters) {
        try {
            AudioFile file = AudioFileIO.read(audioFile);
            Long durationMillis = AudioFileUtilityService.durationMillis(file.getAudioHeader());
            if (durationMillis == null) {
                return new FolderTrackMetadata(null, null, List.of());
            }
            Tag tag = readTag(file);
            String title = readTagField(tag, FieldKey.TITLE);
            List<AudiobookMetadata.ChapterInfo> chapters = knownChapters;
            boolean hasEmbeddedChapters = hasId3ChapterFrames(tag);
            if (chapters == null || chapters.isEmpty()) {
                chapters = extractId3v2Chapters(file);
                // MP3 chapters are stored in ID3v2 CHAP frames. Probe only those
                // that failed the tag parser, or other containers such as MP4.
                if ((chapters == null || chapters.isEmpty())
                        && (!audioFile.getName().toLowerCase(Locale.ROOT).endsWith(".mp3")
                        || hasEmbeddedChapters)) {
                    chapters = extractChaptersWithFfprobe(audioFile);
                }
            }
            // ID3v2.3 CHAP data may be preserved as unsupported raw frames by
            // jaudiotagger. If the usual extractor (including ffprobe where
            // available) found no chapters, recover the underlying timings.
            if (hasEmbeddedChapters && (chapters == null || chapters.isEmpty()
                    || chapters.stream().allMatch(chapter -> chapter == null || chapter.isSynthetic()))) {
                var decoded = extractId3v2Chapters(file, true);
                if (decoded != null && !decoded.isEmpty()) {
                    chapters = decoded;
                }
            }
            return new FolderTrackMetadata(durationMillis, title, chapters);
        } catch (Exception e) {
            log.warn("Failed to read metadata from audiobook track {}: {}", audioFile.getName(), e.getMessage());
            return new FolderTrackMetadata(null, null, List.of());
        }
    }

    private void extractAudioHeaderInfo(AudiobookMetadata.AudiobookMetadataBuilder builder, AudioHeader header) {
        if (header == null) {
            return;
        }

        Long durationMillis = AudioFileUtilityService.durationMillis(header);
        if (durationMillis != null) {
            long durationSeconds = Math.round(header.getPreciseTrackLength());
            if (durationSeconds > 0) builder.durationSeconds(durationSeconds);
        }

        long bitrate = header.getBitRateAsNumber();
        if (bitrate > 0) {
            builder.bitrate((int) bitrate);
        }

        int sampleRate = header.getSampleRateAsNumber();
        if (sampleRate > 0) {
            builder.sampleRate(sampleRate);
        }

        String channelsStr = header.getChannels();
        Integer channels = parseChannels(channelsStr);
        if (channels != null) {
            builder.channels(channels);
        }

        String codec = header.getEncodingType();
        if (StringUtils.isNotBlank(codec)) {
            builder.codec(codec);
        }
    }

    private Integer parseChannels(String channels) {
        if (channels == null) {
            return null;
        }
        String lower = channels.toLowerCase();
        if (lower.contains("stereo")) {
            return 2;
        }
        if (lower.contains("mono")) {
            return 1;
        }
        if (lower.contains("5.1") || lower.contains("surround")) {
            return 6;
        }
        try {
            return Integer.parseInt(NON_DIGIT_PATTERN.matcher(channels).replaceAll(""));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    public List<AudiobookMetadata.ChapterInfo> extractChaptersFromFile(File audioFile) {
        try {
            AudioFile f = AudioFileIO.read(audioFile);
            return extractChapters(audioFile, f, f.getAudioHeader());
        } catch (Exception e) {
            log.warn("Failed to extract chapters from {}: {}", audioFile.getName(), e.getMessage());
            return null;
        }
    }

    private List<AudiobookMetadata.ChapterInfo> extractChapters(File audioFile, AudioFile taggedFile, AudioHeader header) {
        List<AudiobookMetadata.ChapterInfo> chapters = extractId3v2Chapters(taggedFile);
        if (chapters != null && !chapters.isEmpty()) {
            log.debug("Extracted {} chapters from ID3v2 CHAP frames for {}", chapters.size(), audioFile.getName());
            return chapters;
        }

        chapters = extractChaptersWithFfprobe(audioFile);
        if (chapters != null && !chapters.isEmpty()) {
            log.debug("Extracted {} chapters using ffprobe for {}", chapters.size(), audioFile.getName());
            return chapters;
        }

        return createDefaultChapter(header);
    }

    private boolean hasId3ChapterFrames(Tag tag) {
        try {
            return tag instanceof AbstractID3v2Tag id3 && id3.hasFrame(ID3v2ChapterFrames.FRAME_ID_CHAPTER);
        } catch (RuntimeException e) {
            return true; // An unreadable frame is not proof that there are no chapters.
        }
    }

    private record DecodedChapter(FrameBodyCHAP body, boolean recovered, String recoveredTitle) {}

    private DecodedChapter readChapterBody(AbstractID3v2Frame frame, boolean decodeUnsupported) {
        try {
            if (frame.getBody() instanceof FrameBodyCHAP chapter) {
                return new DecodedChapter(chapter, false, null);
            }
            // Jaudiotagger currently reads actual ID3v2.3 CHAP bodies as unsupported
            // raw data. Its chapter-body parser can still decode those bytes.
            if (decodeUnsupported && frame.getBody() instanceof FrameBodyUnsupported unsupported
                    && unsupported.getObjectValue("Data") instanceof byte[] data) {
                var body = new FrameBodyCHAP(ByteBuffer.wrap(data), data.length);
                return new DecodedChapter(body, true, readRecoveredChapterTitle(frame, data));
            }
        } catch (Exception e) {
            log.debug("Failed to read ID3v2 chapter body: {}", e.getMessage());
        }
        return null;
    }

    private String readRecoveredChapterTitle(AbstractID3v2Frame outerFrame, byte[] data) {
        try {
            // CHAP consists of a NUL-terminated element ID, four 32-bit timing/
            // offset fields, then ordinary nested ID3 frames. The element ID is
            // a machine identifier, not the chapter's human-readable TIT2 title.
            int offset = 0;
            while (offset < data.length && data[offset] != 0) offset++;
            if (data.length - offset < 17) return null;
            offset += 17;

            boolean version24 = outerFrame instanceof ID3v24Frame;
            ByteBuffer buffer = ByteBuffer.wrap(data);
            while (data.length - offset >= 10) {
                int size = buffer.getInt(offset + 4);
                if (version24) {
                    // ID3v2.4 uses four synchsafe size bytes.
                    if ((size & 0x80808080) != 0) return null;
                    size = ((size & 0x7f000000) >>> 3) | ((size & 0x007f0000) >>> 2)
                            | ((size & 0x00007f00) >>> 1) | (size & 0x0000007f);
                }
                // Do not let malformed nested sizes allocate/read beyond the
                // already parsed CHAP payload.
                if (size <= 0 || size > data.length - offset - 10) return null;
                // Compressed/encrypted subframes are not safe to expand using
                // an untrusted nested decompressed size. Fall back to a number.
                int unsupportedFlags = version24 ? 0x0c : 0xc0;
                if (buffer.getInt(offset) == 0x54495432
                        && (data[offset + 9] & unsupportedFlags) == 0) { // TIT2
                    ByteBuffer frameBuffer = ByteBuffer.wrap(data, offset, 10 + size).slice();
                    AbstractID3v2Frame titleFrame = version24
                            ? new ID3v24Frame(frameBuffer) : new ID3v23Frame(frameBuffer);
                    if (titleFrame.getBody() instanceof FrameBodyTIT2 titleBody) {
                        String title = titleBody.getTextWithoutTrailingNulls();
                        if (StringUtils.isNotBlank(title)) return title;
                    }
                }
                offset += 10 + size;
            }
        } catch (Exception e) {
            log.debug("Failed to read nested ID3v2 chapter title: {}", e.getMessage());
        }
        return null;
    }

    private List<AudiobookMetadata.ChapterInfo> extractId3v2Chapters(AudioFile taggedFile) {
        return extractId3v2Chapters(taggedFile, false);
    }

    @SuppressWarnings("unchecked")
    private List<AudiobookMetadata.ChapterInfo> extractId3v2Chapters(AudioFile taggedFile, boolean decodeUnsupported) {
        try {
            Tag tag = taggedFile.getTag();
            if (!(tag instanceof AbstractID3v2Tag id3v2Tag)) {
                return null;
            }

            Object chapFrames = id3v2Tag.getFrame(ID3v2ChapterFrames.FRAME_ID_CHAPTER);
            if (chapFrames == null) {
                return null;
            }

            List<AudiobookMetadata.ChapterInfo> chapters = new ArrayList<>();
            List<AbstractID3v2Frame> frameList;

            if (chapFrames instanceof List) {
                frameList = (List<AbstractID3v2Frame>) chapFrames;
            } else if (chapFrames instanceof AbstractID3v2Frame) {
                frameList = List.of((AbstractID3v2Frame) chapFrames);
            } else {
                return null;
            }

            List<DecodedChapter> bodies = frameList.stream()
                    .map(frame -> readChapterBody(frame, decodeUnsupported))
                    .filter(Objects::nonNull)
                    .sorted(Comparator.comparingLong(chapter -> getChapStartTime(chapter.body())))
                    .toList();

            for (int i = 0; i < bodies.size(); i++) {
                DecodedChapter chapter = bodies.get(i);
                FrameBodyCHAP chapBody = chapter.body();
                long startTimeMs = getChapStartTime(chapBody);
                long endTimeMs = getChapEndTime(chapBody);
                long durationMs = endTimeMs - startTimeMs;

                String title = chapter.recovered()
                        ? (chapter.recoveredTitle() != null ? chapter.recoveredTitle() : "Chapter " + (i + 1))
                        : extractChapterTitle(chapBody, i);

                chapters.add(AudiobookMetadata.ChapterInfo.builder()
                        .index(i)
                        .title(title)
                        .startTimeMs(startTimeMs)
                        .endTimeMs(endTimeMs)
                        .durationMs(durationMs)
                        .build());
            }

            return chapters.isEmpty() ? null : chapters;
        } catch (Exception e) {
            log.debug("Failed to extract ID3v2 CHAP frames: {}", e.getMessage());
            return null;
        }
    }

    private long getChapStartTime(FrameBodyCHAP chapBody) {
        Object startTime = chapBody.getObjectValue("StartTime");
        if (startTime instanceof Number) {
            return ((Number) startTime).longValue();
        }
        return 0;
    }

    private long getChapEndTime(FrameBodyCHAP chapBody) {
        Object endTime = chapBody.getObjectValue("EndTime");
        if (endTime instanceof Number) {
            return ((Number) endTime).longValue();
        }
        return 0;
    }

    private String extractChapterTitle(FrameBodyCHAP chapBody, int index) {
        try {
            Object elementId = chapBody.getObjectValue("ElementID");
            if (elementId instanceof String str && StringUtils.isNotBlank(str)) {
                if (!CHAPTER_PATTERN.matcher(str).matches()) {
                    return str;
                }
            }
        } catch (Exception _) {
        }

        return "Chapter " + (index + 1);
    }

    private List<AudiobookMetadata.ChapterInfo> extractChaptersWithFfprobe(File audioFile) {
        List<AudiobookMetadata.ChapterInfo> chapters = new ArrayList<>();

        Process process = null;
        Path outputFile = null;
        try {
            Path ffprobeBinary = ffprobeService.getFfprobeBinary();
            if (ffprobeBinary == null) {
                log.debug("ffprobe binary not available, skipping chapter extraction for {}", audioFile.getName());
                return null;
            }

            ProcessBuilder pb = new ProcessBuilder(
                    ffprobeBinary.toAbsolutePath().toString(),
                    "-v", "quiet",
                    "-print_format", "json",
                    "-show_chapters",
                    audioFile.getAbsolutePath()
            );
            // Redirect instead of reading a pipe before waitFor: a stalled probe
            // cannot leave the metadata-import thread waiting forever for EOF.
            outputFile = Files.createTempFile("audiobook-chapters-", ".json");
            pb.redirectOutput(outputFile.toFile());
            pb.redirectError(ProcessBuilder.Redirect.DISCARD);
            process = pb.start();
            if (!process.waitFor(CHAPTER_PROBE_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                log.warn("FFprobe chapter extraction timed out for {}", audioFile.getName());
                return null;
            }
            int exitCode = process.exitValue();
            if (exitCode != 0) {
                log.debug("FFprobe exited with code {} for {}", exitCode, audioFile.getName());
                return null;
            }
            if (Files.size(outputFile) > MAX_CHAPTER_PROBE_BYTES) {
                log.warn("FFprobe chapter output exceeded size limit for {}", audioFile.getName());
                return null;
            }
            String jsonOutput = Files.readString(outputFile).trim();
            if (jsonOutput.isEmpty() || jsonOutput.equals("{}")) {
                return null;
            }

            JsonNode root = mapper.readTree(jsonOutput);
            JsonNode chaptersNode = root.get("chapters");

            if (chaptersNode == null || !chaptersNode.isArray() || chaptersNode.isEmpty()) {
                return null;
            }

            for (int i = 0; i < chaptersNode.size(); i++) {
                JsonNode chapterNode = chaptersNode.get(i);

                double startTime = 0;
                double endTime = 0;

                if (chapterNode.hasNonNull("start_time")) {
                    startTime = chapterNode.get("start_time").asDouble();
                } else if (chapterNode.hasNonNull("start")) {
                    long start = chapterNode.get("start").asLong();
                    String timeBase = chapterNode.has("time_base") ? chapterNode.get("time_base").asText() : "1/1000";
                    startTime = convertTimebaseToSeconds(start, timeBase);
                } else {
                    continue;
                }

                if (chapterNode.hasNonNull("end_time")) {
                    endTime = chapterNode.get("end_time").asDouble();
                } else if (chapterNode.hasNonNull("end")) {
                    long end = chapterNode.get("end").asLong();
                    String timeBase = chapterNode.has("time_base") ? chapterNode.get("time_base").asText() : "1/1000";
                    endTime = convertTimebaseToSeconds(end, timeBase);
                } else {
                    continue;
                }

                double startMillis = startTime * 1000;
                double endMillis = endTime * 1000;
                if (!Double.isFinite(startMillis) || !Double.isFinite(endMillis)
                        || startMillis <= -0x1p63 || startMillis >= 0x1p63
                        || endMillis <= -0x1p63 || endMillis >= 0x1p63) {
                    continue;
                }
                long startTimeMs = Math.round(startMillis);
                long endTimeMs = Math.round(endMillis);
                long durationMs;
                try {
                    durationMs = Math.subtractExact(endTimeMs, startTimeMs);
                } catch (ArithmeticException e) {
                    continue;
                }

                String title = "Chapter " + (i + 1);
                JsonNode tagsNode = chapterNode.get("tags");
                if (tagsNode != null && tagsNode.has("title")) {
                    title = tagsNode.get("title").asText();
                }

                chapters.add(AudiobookMetadata.ChapterInfo.builder()
                        .index(i)
                        .title(title)
                        .startTimeMs(startTimeMs)
                        .endTimeMs(endTimeMs)
                        .durationMs(durationMs)
                        .build());
            }

            return chapters;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception e) {
            log.debug("Failed to extract chapters with ffprobe from {}: {}", audioFile.getName(), e.getMessage());
            return null;
        } finally {
            if (process != null && process.isAlive()) {
                process.destroyForcibly();
            }
            if (outputFile != null) {
                try {
                    Files.deleteIfExists(outputFile);
                } catch (Exception e) {
                    log.debug("Failed to delete temporary chapter output: {}", e.getMessage());
                }
            }
        }
    }

    private List<AudiobookMetadata.ChapterInfo> createDefaultChapter(AudioHeader header) {
        if (header == null) {
            return new ArrayList<>();
        }
        Long durationMs = AudioFileUtilityService.durationMillis(header);
        if (durationMs == null) return new ArrayList<>();
        return List.of(AudiobookMetadata.ChapterInfo.builder()
                .synthetic(true)
                .index(0)
                .title("Full Audiobook")
                .startTimeMs(0L)
                .endTimeMs(durationMs)
                .durationMs(durationMs)
                .build());
    }

    private double convertTimebaseToSeconds(long value, String timeBase) {
        String[] parts = timeBase.split("/");
        if (parts.length == 2) {
            try {
                double numerator = Double.parseDouble(parts[0]);
                double denominator = Double.parseDouble(parts[1]);
                return value * (numerator / denominator);
            } catch (NumberFormatException e) {
                return value / 1000.0;
            }
        }
        return value / 1000.0;
    }

    @Override
    public byte[] extractCover(File audioFile) {
        try {
            AudioFile f = AudioFileIO.read(audioFile);
            Tag tag = f.getTag();

            if (tag == null) {
                return null;
            }

            Artwork artwork = tag.getFirstArtwork();
            if (artwork != null) {
                return artwork.getBinaryData();
            }

            return null;
        } catch (Exception e) {
            log.warn("Failed to extract cover from audio file {}: {}", audioFile.getName(), e.getMessage());
            return null;
        }
    }
}
