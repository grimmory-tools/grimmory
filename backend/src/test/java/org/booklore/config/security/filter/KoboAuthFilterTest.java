package org.booklore.config.security.filter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.booklore.mapper.custom.BookLoreUserTransformer;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.KoboUserSettingsEntity;
import org.booklore.model.entity.UserPermissionsEntity;
import org.booklore.repository.KoboUserSettingsRepository;
import org.booklore.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class KoboAuthFilterTest {
    @Mock
    private KoboUserSettingsRepository koboUserSettingsRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private BookLoreUserTransformer bookLoreUserTransformer;

    @InjectMocks
    private KoboAuthFilter koboAuthFilter;

    private MockedStatic<SecurityContextHolder> mockSecurityContextHolder;

    @BeforeEach
    void setUp() {
        mockSecurityContextHolder = mockStatic(SecurityContextHolder.class);
    }

    @AfterEach
    void tearDown() {
        mockSecurityContextHolder.close();
    }

    @Test
    void shouldIncludeRelevantDtoToSession() throws Exception {
        var request = mock(HttpServletRequest.class);
        var response = mock(HttpServletResponse.class);
        var filterChain = mock(FilterChain.class);
        var securityContext = mock(SecurityContext.class);

        var tokenEntity = KoboUserSettingsEntity.builder()
                .syncEnabled(true)
                .userId(1L)
                .build();

        var permissions = UserPermissionsEntity.builder()
                .permissionSyncKobo(true)
                .build();

        var userEntity = BookLoreUserEntity.builder()
                .permissions(permissions)
                .build();
        var userDto = BookLoreUser.builder().build();

        mockSecurityContextHolder.when(SecurityContextHolder::getContext).thenReturn(securityContext);
        when(request.getRequestURI()).thenReturn("/api/kobo/token");
        when(koboUserSettingsRepository.findByToken("token")).thenReturn(Optional.of(tokenEntity));
        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(userEntity));
        when(bookLoreUserTransformer.toDTO(userEntity)).thenReturn(userDto);

        koboAuthFilter.doFilterInternal(request, response, filterChain);

        verify(response, never()).sendError(anyInt(), anyString());
        verify(filterChain).doFilter(request, response);

        ArgumentCaptor<Authentication> captor = ArgumentCaptor.forClass(Authentication.class);
        verify(securityContext).setAuthentication(captor.capture());

        Authentication actual = captor.getValue();

        assertThat(actual.getPrincipal()).isInstanceOf(BookLoreUser.class);
        assertThat(actual.getPrincipal()).isEqualTo(userDto);
    }

    @Test
    void shouldRejectWhenNoPermission() throws Exception {
        var request = mock(HttpServletRequest.class);
        var response = mock(HttpServletResponse.class);
        var filterChain = mock(FilterChain.class);
        var securityContext = mock(SecurityContext.class);

        var tokenEntity = KoboUserSettingsEntity.builder()
                .syncEnabled(true)
                .userId(1L)
                .build();

        var permissions = UserPermissionsEntity.builder()
                .permissionSyncKobo(false)
                .build();

        var userEntity = BookLoreUserEntity.builder()
                .permissions(permissions)
                .build();

        mockSecurityContextHolder.when(SecurityContextHolder::getContext).thenReturn(securityContext);
        when(request.getRequestURI()).thenReturn("/api/kobo/token");
        when(koboUserSettingsRepository.findByToken("token")).thenReturn(Optional.of(tokenEntity));
        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(userEntity));

        koboAuthFilter.doFilterInternal(request, response, filterChain);

        verify(securityContext, never()).setAuthentication(any());
        verify(response).sendError(403, "Insufficient permissions");
        verify(filterChain, never()).doFilter(any(), any());
    }

    @Test
    void shouldRejectWhenNullPermission() throws Exception {
        var request = mock(HttpServletRequest.class);
        var response = mock(HttpServletResponse.class);
        var filterChain = mock(FilterChain.class);
        var securityContext = mock(SecurityContext.class);

        var tokenEntity = KoboUserSettingsEntity.builder()
                .syncEnabled(true)
                .userId(1L)
                .build();

        var userEntity = BookLoreUserEntity.builder()
                .permissions(null)
                .build();

        mockSecurityContextHolder.when(SecurityContextHolder::getContext).thenReturn(securityContext);
        when(request.getRequestURI()).thenReturn("/api/kobo/token");
        when(koboUserSettingsRepository.findByToken("token")).thenReturn(Optional.of(tokenEntity));
        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.of(userEntity));

        koboAuthFilter.doFilterInternal(request, response, filterChain);

        verify(securityContext, never()).setAuthentication(any());
        verify(response).sendError(403, "Insufficient permissions");
        verify(filterChain, never()).doFilter(any(), any());
    }

    @Test
    void shouldRejectWhenNotEnabled() throws Exception {
        var request = mock(HttpServletRequest.class);
        var response = mock(HttpServletResponse.class);
        var filterChain = mock(FilterChain.class);
        var securityContext = mock(SecurityContext.class);

        var tokenEntity = KoboUserSettingsEntity.builder()
                .syncEnabled(false)
                .userId(1L)
                .build();

        mockSecurityContextHolder.when(SecurityContextHolder::getContext).thenReturn(securityContext);
        when(request.getRequestURI()).thenReturn("/api/kobo/token");
        when(koboUserSettingsRepository.findByToken("token")).thenReturn(Optional.of(tokenEntity));

        koboAuthFilter.doFilterInternal(request, response, filterChain);

        verify(securityContext, never()).setAuthentication(any());
        verify(response).sendError(401, "Invalid KOBO token");
        verify(filterChain, never()).doFilter(any(), any());
    }

    @Test
    void shouldRejectWhenUnknownToken() throws Exception {
        var request = mock(HttpServletRequest.class);
        var response = mock(HttpServletResponse.class);
        var filterChain = mock(FilterChain.class);
        var securityContext = mock(SecurityContext.class);

        mockSecurityContextHolder.when(SecurityContextHolder::getContext).thenReturn(securityContext);
        when(request.getRequestURI()).thenReturn("/api/kobo/token");
        when(koboUserSettingsRepository.findByToken("token")).thenReturn(Optional.empty());

        koboAuthFilter.doFilterInternal(request, response, filterChain);

        verify(securityContext, never()).setAuthentication(any());
        verify(response).sendError(401, "Invalid KOBO token");
        verify(filterChain, never()).doFilter(any(), any());
    }

    @Test
    void shouldRejectWhenNoUser() throws Exception {
        var request = mock(HttpServletRequest.class);
        var response = mock(HttpServletResponse.class);
        var filterChain = mock(FilterChain.class);
        var securityContext = mock(SecurityContext.class);

        var tokenEntity = KoboUserSettingsEntity.builder()
                .syncEnabled(true)
                .userId(1L)
                .build();

        when(koboUserSettingsRepository.findByToken("token")).thenReturn(Optional.of(tokenEntity));
        mockSecurityContextHolder.when(SecurityContextHolder::getContext).thenReturn(securityContext);
        when(request.getRequestURI()).thenReturn("/api/kobo/token");
        when(userRepository.findByIdWithDetails(1L)).thenReturn(Optional.empty());


        koboAuthFilter.doFilterInternal(request, response, filterChain);

        verify(securityContext, never()).setAuthentication(any());
        verify(response).sendError(401, "User not found");
        verify(filterChain, never()).doFilter(any(), any());
    }

    @Test
    void shouldRejectWhenNoToken() throws Exception {
        var request = mock(HttpServletRequest.class);
        var response = mock(HttpServletResponse.class);
        var filterChain = mock(FilterChain.class);
        var securityContext = mock(SecurityContext.class);

        mockSecurityContextHolder.when(SecurityContextHolder::getContext).thenReturn(securityContext);
        when(request.getRequestURI()).thenReturn("/api/kobo/");


        koboAuthFilter.doFilterInternal(request, response, filterChain);

        verify(securityContext, never()).setAuthentication(any());
        verify(response).sendError(401, "KOBO token missing");
        verify(filterChain, never()).doFilter(any(), any());
    }
}
