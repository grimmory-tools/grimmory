package org.booklore.controller;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.config.security.userdetails.OpdsUserDetails;
import org.booklore.model.dto.OpdsUserV2;
import org.booklore.service.book.BookDownloadService;
import org.booklore.service.book.BookService;
import org.booklore.service.opds.OpdsBookService;
import org.booklore.service.opds.OpdsFeedService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class OpdsControllerTest {

    @Mock
    private OpdsFeedService opdsFeedService;

    @Mock
    private BookService bookService;

    @Mock
    private BookDownloadService bookDownloadService;

    @Mock
    private OpdsBookService opdsBookService;

    @Mock
    private AuthenticationService authenticationService;

    @InjectMocks
    private OpdsController opdsController;

    private void mockOpdsUser() {
        OpdsUserV2 opdsUserV2 = mock(OpdsUserV2.class);
        when(opdsUserV2.getUserId()).thenReturn(42L);
        OpdsUserDetails details = mock(OpdsUserDetails.class);
        when(details.getOpdsUserV2()).thenReturn(opdsUserV2);
        when(authenticationService.getOpdsUser()).thenReturn(details);
    }

    @Test
    void getBookCover_returnsThumbnail() {
        mockOpdsUser();
        Resource thumb = new ByteArrayResource(new byte[]{1, 2, 3}) {
            @Override
            public String getFilename() {
                return "thumbnail.jpg";
            }
        };
        when(bookService.getBookThumbnail(10L)).thenReturn(thumb);

        ResponseEntity<Resource> response = opdsController.getBookCover(10L);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isSameAs(thumb);
        verify(opdsBookService).validateBookContentAccess(10L, 42L);
        verify(bookService, never()).getBookCoverIfPresent(10L);
    }

    @Test
    void getBookFullCover_returnsFullCoverWhenPresent() {
        mockOpdsUser();
        Resource fullCover = new ByteArrayResource(new byte[]{1, 2, 3, 4, 5}) {
            @Override
            public String getFilename() {
                return "cover.jpg";
            }
        };
        when(bookService.getBookCoverIfPresent(10L)).thenReturn(Optional.of(fullCover));

        ResponseEntity<Resource> response = opdsController.getBookFullCover(10L);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isSameAs(fullCover);
        verify(opdsBookService).validateBookContentAccess(10L, 42L);
        verify(bookService, never()).getBookThumbnail(10L);
    }

    @Test
    void getBookFullCover_fallsBackToAudiobookCoverWhenBookCoverAbsent() {
        mockOpdsUser();
        Resource audiobookCover = new ByteArrayResource(new byte[]{9, 8, 7}) {
            @Override
            public String getFilename() {
                return "audiobook-cover.jpg";
            }
        };
        when(bookService.getBookCoverIfPresent(10L)).thenReturn(Optional.empty());
        when(bookService.getAudiobookCoverIfPresent(10L)).thenReturn(Optional.of(audiobookCover));

        ResponseEntity<Resource> response = opdsController.getBookFullCover(10L);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isSameAs(audiobookCover);
        verify(opdsBookService).validateBookContentAccess(10L, 42L);
    }

    @Test
    void getBookFullCover_fallsBackToThumbnailWhenFullCoversAbsent() {
        mockOpdsUser();
        Resource thumb = new ByteArrayResource(new byte[]{4, 5, 6}) {
            @Override
            public String getFilename() {
                return "thumbnail.jpg";
            }
        };
        when(bookService.getBookCoverIfPresent(10L)).thenReturn(Optional.empty());
        when(bookService.getAudiobookCoverIfPresent(10L)).thenReturn(Optional.empty());
        when(bookService.getBookThumbnail(10L)).thenReturn(thumb);

        ResponseEntity<Resource> response = opdsController.getBookFullCover(10L);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isSameAs(thumb);
        verify(opdsBookService).validateBookContentAccess(10L, 42L);
    }

    @Test
    void getBookFullCover_returns404WhenNoCoverExists() {
        mockOpdsUser();
        when(bookService.getBookCoverIfPresent(10L)).thenReturn(Optional.empty());
        when(bookService.getAudiobookCoverIfPresent(10L)).thenReturn(Optional.empty());
        when(bookService.getBookThumbnail(10L)).thenReturn(null);

        ResponseEntity<Resource> response = opdsController.getBookFullCover(10L);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }
}
