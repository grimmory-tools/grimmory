package org.booklore.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import org.booklore.config.security.userdetails.KoreaderUserDetails;
import org.booklore.exception.APIException;
import org.booklore.model.dto.progress.KoreaderProgress;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.KoreaderUserEntity;
import org.booklore.model.entity.LibraryPathEntity;
import org.booklore.model.entity.UserBookProgressEntity;
import org.booklore.model.enums.BookFileType;
import org.booklore.model.enums.ReadStatus;
import org.booklore.repository.BookFileRepository;
import org.booklore.repository.BookRepository;
import org.booklore.repository.UserBookFileProgressRepository;
import org.booklore.repository.UserBookProgressRepository;
import org.booklore.repository.UserRepository;
import org.booklore.repository.KoreaderUserRepository;
import org.booklore.service.hardcover.HardcoverSyncService;
import org.booklore.service.koreader.KoreaderService;
import org.booklore.util.koreader.EpubCfiService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.*;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.*;

import java.lang.reflect.Method;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;

@ExtendWith(MockitoExtension.class)
class KoreaderServiceTest {

    @Mock
    UserBookProgressRepository progressRepo;
    @Mock
    UserBookFileProgressRepository fileProgressRepo;
    @Mock
    BookFileRepository bookFileRepository;
    @Mock
    UserRepository userRepo;
    @Mock
    KoreaderUserRepository koreaderUserRepo;
    @Mock
    HardcoverSyncService hardcoverSyncService;
    @Mock
    EpubCfiService epubCfiService;

    @InjectMocks
    KoreaderService service;

    void mockAuth(boolean syncEnabled) {
        mockAuth("u", "md5pwd", syncEnabled);
    }

    void mockAuth(String username, String password, boolean syncEnabled) {
        KoreaderUserDetails details = new KoreaderUserDetails(
                username,
                password,
                syncEnabled,
                42L,
                Set.of()
        );

        Authentication auth = mock(Authentication.class);
        when(auth.getPrincipal()).thenReturn(details);
        SecurityContext context = new SecurityContextImpl();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);
    }

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }


    @Test
    void authorizeUser_success() {
        mockAuth("u", "MD5PWD", true);

        var userEntity = new KoreaderUserEntity();
        userEntity.setPasswordMD5("MD5PWD");
        when(koreaderUserRepo.findByUsername("u"))
                .thenReturn(Optional.of(userEntity));

        ResponseEntity<Map<String, String>> resp = service.authorizeUser();
        assertEquals(200, resp.getStatusCode().value());
        assertEquals("u", resp.getBody().get("username"));
    }

    @Test
    void authorizeUser_notFound() {
        mockAuth(true);

        when(koreaderUserRepo.findByUsername("u")).thenReturn(Optional.empty());
        APIException ex = assertThrows(APIException.class, () -> service.authorizeUser());
        assertTrue(ex.getStatus().is4xxClientError());
    }

    @Test
    void authorizeUser_badPassword() {
        mockAuth(true);

        var userEntity = new KoreaderUserEntity();
        userEntity.setPasswordMD5("OTHER");
        when(koreaderUserRepo.findByUsername("u")).thenReturn(Optional.of(userEntity));
        assertThrows(APIException.class, () -> service.authorizeUser());
    }

    @Test
    void getProgress_success() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderLastSyncTime(Instant.now());
        prog.setKoreaderProgress("p");
        prog.setKoreaderProgressPercent(0.5F);
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        KoreaderProgress out = service.getProgress("h");
        assertEquals("h", out.getDocument());
        assertEquals("p", out.getProgress());
        assertEquals(0.5F, out.getPercentage());
    }

    @Test
    void getProgress_includesDefaultDeviceId() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderLastSyncTime(Instant.now());
        prog.setKoreaderProgress("p");
        prog.setKoreaderProgressPercent(0.5F);
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        KoreaderProgress out = service.getProgress("h");
        assertEquals("Grimmory", out.getDevice());
        assertEquals("Grimmory", out.getDevice_id());
    }

    @Test
    void getProgress_includesSpecifiedDeviceId() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderLastSyncTime(Instant.now());
        prog.setKoreaderProgress("p");
        prog.setKoreaderProgressPercent(0.5F);
        prog.setKoreaderDevice("Example Device");
        prog.setKoreaderDeviceId("Example Device ID");
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        KoreaderProgress out = service.getProgress("h");
        assertEquals("Example Device", out.getDevice());
        assertEquals("Example Device ID", out.getDevice_id());
    }

    @Test
    void getProgress_includesOnlyPartialDeviceInfo() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderLastSyncTime(Instant.now());
        prog.setKoreaderProgress("p");
        prog.setKoreaderProgressPercent(0.5F);
        prog.setKoreaderDevice("Example Device");
        prog.setKoreaderDeviceId(null);
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        KoreaderProgress out_a = service.getProgress("h");
        assertEquals("Example Device", out_a.getDevice());
        assertEquals("Grimmory", out_a.getDevice_id());

        prog.setKoreaderDevice(null);
        prog.setKoreaderDeviceId("Example Device ID");
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        KoreaderProgress out_b = service.getProgress("h");
        assertEquals("Grimmory", out_b.getDevice());
        assertEquals("Example Device ID", out_b.getDevice_id());
    }

    @Test
    void getProgress_doesNotPresentMissingTimestamp() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderLastSyncTime(null);
        prog.setKoreaderProgress("p");
        prog.setKoreaderProgressPercent(0.0f);
        prog.setKoreaderDevice("Example Device");
        prog.setKoreaderDeviceId(null);
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        assertThrows(APIException.class, () -> service.getProgress("h"));
    }

    @Test
    void getProgress_doesNotPresentMissingPercent() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderLastSyncTime(Instant.now());
        prog.setKoreaderProgress("p");
        prog.setKoreaderProgressPercent(null);
        prog.setKoreaderDevice("Example Device");
        prog.setKoreaderDeviceId(null);
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        assertThrows(APIException.class, () -> service.getProgress("h"));
    }

    @Test
    void getProgress_doesNotPresentMissingProgress() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderLastSyncTime(Instant.now());
        prog.setKoreaderProgress(null);
        prog.setKoreaderProgressPercent(0.0f);
        prog.setKoreaderDevice("Example Device");
        prog.setKoreaderDeviceId(null);
        when(progressRepo.findByUserIdAndBookId(42L, 99L))
                .thenReturn(Optional.of(prog));

        assertThrows(APIException.class, () -> service.getProgress("h"));
    }

    @Test
    void getProgress_bookNotFound() {
        mockAuth(true);

        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.empty());

        assertThrows(APIException.class, () -> service.getProgress("h"));
    }

    @Test
    void getProgress_noProgress() {
        mockAuth(true);

        var book = BookEntity.builder().id(99L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        when(progressRepo.findByUserIdAndBookId(anyLong(), any()))
                .thenReturn(Optional.empty());
        assertThrows(APIException.class, () -> service.getProgress("h"));
    }

    @Test
    void getProgress_syncDisabled() {
        mockAuth(false);

        assertThrows(APIException.class, () -> service.getProgress("h"));
        verifyNoInteractions(progressRepo, fileProgressRepo);
    }

    @Test
    void getProgress_includesTimestamp() {
        mockAuth(true);

        var book = BookEntity.builder().id(100L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("hash123")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderProgress("progress/path");
        prog.setKoreaderProgressPercent(0.75F);
        Instant syncTime = Instant.ofEpochSecond(1762209924L);
        prog.setKoreaderLastSyncTime(syncTime);
        when(progressRepo.findByUserIdAndBookId(42L, 100L))
                .thenReturn(Optional.of(prog));

        KoreaderProgress out = service.getProgress("hash123");
        assertEquals("hash123", out.getDocument());
        assertEquals("progress/path", out.getProgress());
        assertEquals(0.75F, out.getPercentage());
        assertEquals(1762209924L, out.getTimestamp());
    }

    @Test
    void getProgress_nullTimestamp() {
        mockAuth(true);

        var book = BookEntity.builder().id(101L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("hash456")).thenReturn(Optional.of(bookFile));

        var prog = new UserBookProgressEntity();
        prog.setKoreaderProgress("progress/path2");
        prog.setKoreaderProgressPercent(0.25F);
        prog.setKoreaderLastSyncTime(null);
        when(progressRepo.findByUserIdAndBookId(42L, 101L))
                .thenReturn(Optional.of(prog));

        assertThrows(APIException.class, () -> service.getProgress("hash456"));
    }

    @Test
    void saveProgress_createsNew() {
        mockAuth(true);

        var book = BookEntity.builder().id(7L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var user = new BookLoreUserEntity();
        user.setId(42L);
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        when(progressRepo.findByUserIdAndBookId(42L, 7L))
                .thenReturn(Optional.empty());

        var dto = KoreaderProgress.builder()
                .document("h").progress("x").percentage(0.6F).device("d").device_id("id").build();
        service.saveProgress("h", dto);

        ArgumentCaptor<UserBookProgressEntity> cap = ArgumentCaptor.forClass(UserBookProgressEntity.class);
        verify(progressRepo).save(cap.capture());
        var saved = cap.getValue();
        assertEquals("x", saved.getKoreaderProgress());
        assertEquals(0.6F, saved.getKoreaderProgressPercent());
        assertEquals("d", saved.getKoreaderDevice());
        assertEquals("id", saved.getKoreaderDeviceId());
        assertEquals(Instant.class, saved.getKoreaderLastSyncTime().getClass());
    }

    @Test
    void saveProgress_updatesExisting() {
        mockAuth(true);

        var book = BookEntity.builder().id(8L).build();
        var bookFile = BookFileEntity
                .builder()
                .book(book)
                .build();

        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var user = new BookLoreUserEntity();
        user.setId(42L);
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        var existing = new UserBookProgressEntity();
        when(progressRepo.findByUserIdAndBookId(42L, 8L))
                .thenReturn(Optional.of(existing));

        var dto = KoreaderProgress
                .builder()
                .document("h")
                .progress("y")
                .percentage(0.4F)
                .device("d")
                .device_id("id")
                .build();

        service.saveProgress("h", dto);

        verify(progressRepo).save(existing);
        assertEquals("y", existing.getKoreaderProgress());
        assertEquals(0.4F, existing.getKoreaderProgressPercent());
    }

    @Test
    void saveProgress_updatesExistingNoProgressChange_noHardcoverUpdate() {
        mockAuth(true);

        var book = BookEntity.builder().id(8L).build();
        var bookFile = BookFileEntity.builder().book(book).build();
        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(bookFile));

        var user = new BookLoreUserEntity();
        user.setId(42L);
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        var existing = new UserBookProgressEntity();
        existing.setKoreaderProgressPercent(0.4F);
        existing.setReadStatus(ReadStatus.READING);
        when(progressRepo.findByUserIdAndBookId(42L, 8L))
                .thenReturn(Optional.of(existing));

        var dto = KoreaderProgress
                .builder()
                .document("h")
                .progress("y")
                .percentage(0.4F)
                .device("d")
                .device_id("id")
                .build();

        service.saveProgress("h", dto);

        verify(progressRepo).save(existing);
        assertEquals("y", existing.getKoreaderProgress());
        assertEquals(0.4F, existing.getKoreaderProgressPercent());
        verify(hardcoverSyncService, never()).syncProgressToHardcover(any(), any(), any());
    }

    @Test
    void saveProgress_syncDisabled() {
        mockAuth(false);

        var dto = KoreaderProgress.builder().document("h").build();
        assertThrows(APIException.class, () -> service.saveProgress("h", dto));
    }

    static Stream<Arguments> pagedProgress() {
        return Stream.of(
                Arguments.argumentSet("PDF page", BookFileType.PDF, "10", 0.5f, 10, 50f, null, null),
                Arguments.argumentSet("PDF invalid page", BookFileType.PDF, "example", 0.5f, null, 50f, null, null),
                Arguments.argumentSet("CBX page", BookFileType.CBX, "10", 0.5f, null, null, 10, 50f),
                Arguments.argumentSet("CBX invalid page", BookFileType.CBX, "example", 0.5f, null, null, null, 50f)
        );
    }

    @ParameterizedTest
    @MethodSource("pagedProgress")
    void saveProgress_writesPagedProgress(
            BookFileType bookFileType,
            String koreaderProgress,
            float koreaderPercentage,
            Integer pdfPage,
            Float pdfPercentage,
            Integer cbxPage,
            Float cbxPercentage
    ) {
        mockAuth(true);

        var book = bookWithPrimaryFile(7L, bookFileType);
        var user = new BookLoreUserEntity();
        user.setId(42L);

        when(bookFileRepository.findByCurrentHash("h")).thenReturn(Optional.of(book.getPrimaryBookFile()));

        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        when(progressRepo.findByUserIdAndBookId(42L, 7L))
                .thenReturn(Optional.empty());

        var dto = KoreaderProgress.builder()
                .document("h")
                .progress(koreaderProgress)
                .percentage(koreaderPercentage)
                .device("d")
                .device_id("id")
                .build();

        service.saveProgress("h", dto);

        ArgumentCaptor<UserBookProgressEntity> cap = ArgumentCaptor.forClass(UserBookProgressEntity.class);
        verify(progressRepo).save(cap.capture());
        var saved = cap.getValue();
        assertEquals(pdfPage, saved.getPdfProgress());
        assertEquals(pdfPercentage, saved.getPdfProgressPercent());
        assertEquals(cbxPage, saved.getCbxProgress());
        assertEquals(cbxPercentage, saved.getCbxProgressPercent());
        assertEquals(Instant.class, saved.getKoreaderLastSyncTime().getClass());
    }

    @Test
    void syncProgressToKoreader_whenEnabled_updatesPercentAndXPointerForEpub() {
        BookEntity book = epubBook(11L);
        BookLoreUserEntity user = user(42L);
        UserBookProgressEntity progress = new UserBookProgressEntity();
        progress.setEpubProgress("epubcfi(/6/8!/4/2/6)");
        when(koreaderUserRepo.findByBookLoreUserId(42L)).thenReturn(Optional.of(koreaderUser(true)));
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        when(progressRepo.findByUserIdAndBookId(42L, 11L)).thenReturn(Optional.of(progress));
        when(epubCfiService.convertCfiToProgressXPointer(any(Path.class), eq("epubcfi(/6/8!/4/2/6)")))
                .thenReturn("/6/8!/4/2/6/1:15");

        service.syncProgressToKoreader(book.getPrimaryBookFile(), 75f, 42L);

        assertEquals(0.75f, progress.getKoreaderProgressPercent());
        assertEquals("/6/8!/4/2/6/1:15", progress.getKoreaderProgress());
        assertNotNull(progress.getKoreaderLastSyncTime());
        verify(progressRepo).save(progress);
        verify(epubCfiService).convertCfiToProgressXPointer(any(Path.class), eq("epubcfi(/6/8!/4/2/6)"));
    }

    @ParameterizedTest
    @MethodSource("pagedProgress")
    void syncProgressToKoreader_updatesPagedProgress(
            BookFileType bookFileType,
            String koreaderProgress,
            float koreaderPercentage,
            Integer pdfPage,
            Float pdfPercentage,
            Integer cbxPage,
            Float cbxPercentage
    ) {
        BookEntity book = bookWithPrimaryFile(11L, bookFileType);
        BookLoreUserEntity user = user(42L);

        UserBookProgressEntity progress = new UserBookProgressEntity();

        progress.setPdfProgress(pdfPage);
        progress.setPdfProgressPercent(pdfPercentage);
        progress.setCbxProgress(cbxPage);
        progress.setCbxProgressPercent(cbxPercentage);

        when(koreaderUserRepo.findByBookLoreUserId(42L)).thenReturn(Optional.of(koreaderUser(true)));
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        when(progressRepo.findByUserIdAndBookId(42L, 11L)).thenReturn(Optional.of(progress));

        Float percentage = pdfPercentage == null ? cbxPercentage : pdfPercentage;
        service.syncProgressToKoreader(book.getPrimaryBookFile(), percentage, 42L);

        assertEquals(koreaderPercentage, progress.getKoreaderProgressPercent());

        if (pdfPage == null && cbxPage == null) {
            assertNull(progress.getKoreaderProgress());
        } else {
            assertEquals(koreaderProgress, progress.getKoreaderProgress());
        }
        assertNotNull(progress.getKoreaderLastSyncTime());

        verify(progressRepo).save(progress);
        verify(epubCfiService, never()).convertCfiToProgressXPointer(any(Path.class), any());
    }

    @Test
    void syncProgressToKoreader_whenConversionFails_clearsStaleXPointerButKeepsPercent() {
        BookEntity book = epubBook(11L);
        BookLoreUserEntity user = user(42L);
        UserBookProgressEntity progress = new UserBookProgressEntity();
        progress.setEpubProgress("epubcfi(/6/8!/4/2/6)");
        progress.setKoreaderProgress("/old/xpointer");
        when(koreaderUserRepo.findByBookLoreUserId(42L)).thenReturn(Optional.of(koreaderUser(true)));
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        when(progressRepo.findByUserIdAndBookId(42L, 11L)).thenReturn(Optional.of(progress));
        when(epubCfiService.convertCfiToProgressXPointer(any(Path.class), eq("epubcfi(/6/8!/4/2/6)")))
                .thenThrow(new RuntimeException("conversion failed"));

        service.syncProgressToKoreader(book.getPrimaryBookFile(), 100f, 42L);

        assertEquals(1.0f, progress.getKoreaderProgressPercent());
        assertNull(progress.getKoreaderProgress());
        assertNotNull(progress.getKoreaderLastSyncTime());
        verify(progressRepo).save(progress);
        verify(epubCfiService).convertCfiToProgressXPointer(any(Path.class), eq("epubcfi(/6/8!/4/2/6)"));
    }

    @Test
    void syncProgressToKoreader_whenGlobalSyncDisabled_skipsUpdate() {
        var book = BookEntity.builder().id(101L).build();
        var bookFile = BookFileEntity.builder().book(book).build();

        when(koreaderUserRepo.findByBookLoreUserId(42L)).thenReturn(Optional.of(koreaderUser(false)));

        service.syncProgressToKoreader(bookFile, 75f, 42L);

        verifyNoInteractions(bookFileRepository, userRepo, epubCfiService);
        verify(progressRepo, never()).save(any());
    }

    @Test
    void syncProgressToKoreader_UserMissing_logsAndSkipsSave() {
        var book = BookEntity.builder().build();
        var bookFile = BookFileEntity.builder().book(book).build();

        when(koreaderUserRepo.findByBookLoreUserId(42L)).thenReturn(Optional.of(koreaderUser(true)));
        when(userRepo.findById(42L)).thenReturn(Optional.empty());

        assertDoesNotThrow(() -> service.syncProgressToKoreader(bookFile, 75f, 42L));

        verify(progressRepo, never()).save(any());
    }

    @Test
    void syncProgressToKoreader_whenNotEpub_clearsStaleXPointer() {
        BookEntity book = bookWithPrimaryFile(11L, BookFileType.PDF);
        BookLoreUserEntity user = user(42L);
        UserBookProgressEntity progress = new UserBookProgressEntity();
        progress.setEpubProgress("epubcfi(/6/8!/4/2/6)");
        progress.setKoreaderProgress("/old/xpointer");
        when(koreaderUserRepo.findByBookLoreUserId(42L)).thenReturn(Optional.of(koreaderUser(true)));
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        when(progressRepo.findByUserIdAndBookId(42L, 11L)).thenReturn(Optional.of(progress));

        service.syncProgressToKoreader(book.getPrimaryBookFile(), 50f, 42L);

        assertEquals(0.5f, progress.getKoreaderProgressPercent());
        assertNull(progress.getKoreaderProgress());
        assertNotNull(progress.getKoreaderLastSyncTime());
        verifyNoInteractions(epubCfiService);
        verify(progressRepo).save(progress);
    }

    @Test
    void syncProgressToKoreader_usesGrimmoryDeviceInfo() {
        BookEntity book = bookWithPrimaryFile(11L, BookFileType.PDF);
        BookLoreUserEntity user = user(42L);
        UserBookProgressEntity progress = new UserBookProgressEntity();
        progress.setKoreaderDeviceId("EXAMPLE-ID");
        progress.setKoreaderDevice("EXAMPLE-DEVICE");
        when(koreaderUserRepo.findByBookLoreUserId(42L)).thenReturn(Optional.of(koreaderUser(true)));
        when(userRepo.findById(42L)).thenReturn(Optional.of(user));
        when(progressRepo.findByUserIdAndBookId(42L, 11L)).thenReturn(Optional.of(progress));

        service.syncProgressToKoreader(book.getPrimaryBookFile(), 50f, 42L);

        assertEquals("Grimmory", progress.getKoreaderDevice());
        assertEquals("Grimmory", progress.getKoreaderDeviceId());
        verify(progressRepo).save(progress);
    }

    @Test
    void normalizeProgressPercent_handlesNullAndRanges() throws Exception {
        Method method = KoreaderService.class.getDeclaredMethod("normalizeProgressPercent", Float.class);
        method.setAccessible(true);

        assertNull(method.invoke(service, new Object[]{null}));
        assertEquals(50.0f, (Float) method.invoke(service, 0.5f));
        assertEquals(100.0f, (Float) method.invoke(service, 1.0f));
        assertEquals(42.0f, (Float) method.invoke(service, 42.0f));
    }

    private KoreaderUserEntity koreaderUser(boolean syncEnabled) {
        return KoreaderUserEntity.builder()
                .syncEnabled(syncEnabled)
                .build();
    }

    private BookLoreUserEntity user(long userId) {
        BookLoreUserEntity user = new BookLoreUserEntity();
        user.setId(userId);
        return user;
    }

    private BookEntity epubBook(long bookId) {
        return bookWithPrimaryFile(bookId, BookFileType.EPUB);
    }

    private BookEntity bookWithPrimaryFile(long bookId, BookFileType bookFileType) {
        BookEntity book = new BookEntity();
        book.setId(bookId);
        LibraryPathEntity libraryPath = new LibraryPathEntity();
        libraryPath.setPath("/library");
        book.setLibraryPath(libraryPath);

        BookFileEntity primaryFile = new BookFileEntity();
        primaryFile.setBookFormat(true);
        primaryFile.setId(1L);
        primaryFile.setBook(book);
        primaryFile.setBookType(bookFileType);
        primaryFile.setFileSubPath("subdir");
        primaryFile.setFileName("book.epub");
        book.setBookFiles(Set.of(primaryFile));
        return book;
    }
}
