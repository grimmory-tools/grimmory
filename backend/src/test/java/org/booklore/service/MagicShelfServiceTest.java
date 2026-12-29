package org.booklore.service;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.APIException;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.service.audit.AuditService;
import org.booklore.model.dto.MagicShelf;
import org.booklore.model.entity.MagicShelfEntity;
import org.booklore.model.enums.IconType;
import org.booklore.repository.MagicShelfRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;

import java.util.Optional;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class MagicShelfServiceTest {

    @Mock
    private MagicShelfRepository magicShelfRepository;
    @Mock
    private AuthenticationService authenticationService;
    @Mock
    private AuditService auditService;

    @InjectMocks
    private MagicShelfService magicShelfService;

    private BookLoreUser user;

    @BeforeEach
    void setUp() {
        BookLoreUser.UserPermissions permissions = new BookLoreUser.UserPermissions();
        permissions.setAdmin(false);
        user = BookLoreUser.builder().id(1L).isDefaultPassword(false).permissions(permissions).build();
    }

    static Stream<Arguments> publicArguments() {
        return Stream.of(
                Arguments.argumentSet("true", true, true),
                Arguments.argumentSet("false", false, false),
                Arguments.argumentSet("null", null, false)
        );
    }

    @ParameterizedTest
    @MethodSource("publicArguments")
    void createShelf_shouldHandlePublicValues(Boolean input, boolean expected) {
        MagicShelf dto = new MagicShelf();
        dto.setName("Unread Books");
        dto.setIcon(null);
        dto.setIconType(null);
        dto.setFilterJson("{\"status\": \"unread\"}");
        dto.setIsPublic(input);

        user.getPermissions().setAdmin(true);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.existsByUserIdAndName(1L, "Unread Books")).thenReturn(false);
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> {
            MagicShelfEntity entity = invocation.getArgument(0);
            entity.setId(1L);
            return entity;
        });

        var actual = magicShelfService.createOrUpdateShelf(dto);

        ArgumentCaptor<MagicShelfEntity> captor = ArgumentCaptor.forClass(MagicShelfEntity.class);
        verify(magicShelfRepository).save(captor.capture());

        MagicShelfEntity saved = captor.getValue();
        assertEquals(expected, saved.isPublic());
        assertEquals(expected, actual.getIsPublic());
    }

    @Test
    void createShelf_public_shouldRejectNonAdminSettingPublic() {
        MagicShelf dto = new MagicShelf();
        dto.setId(null);
        dto.setName("Shelf With Icon");
        dto.setIcon(null);
        dto.setIconType(null);
        dto.setFilterJson("{}");
        dto.setIsPublic(true);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);

        var ex = assertThrows(APIException.class, () -> magicShelfService.createOrUpdateShelf(dto));

        assertEquals("You are not authorized to manage a public shelf", ex.getMessage());
        verify(magicShelfRepository, never()).save(any());
    }

    @Test
    void createShelf_withNullIcon_shouldPersistNullIconValues() {
        MagicShelf dto = new MagicShelf();
        dto.setName("Unread Books");
        dto.setIcon(null);
        dto.setIconType(null);
        dto.setFilterJson("{\"status\": \"unread\"}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.existsByUserIdAndName(1L, "Unread Books")).thenReturn(false);
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> {
            MagicShelfEntity entity = invocation.getArgument(0);
            entity.setId(1L);
            return entity;
        });

        magicShelfService.createOrUpdateShelf(dto);

        ArgumentCaptor<MagicShelfEntity> captor = ArgumentCaptor.forClass(MagicShelfEntity.class);
        verify(magicShelfRepository).save(captor.capture());

        MagicShelfEntity saved = captor.getValue();
        assertNull(saved.getIcon());
        assertNull(saved.getIconType());
        assertEquals("Unread Books", saved.getName());
    }

    @Test
    void createShelf_alreadyExists_shouldReject() {
        MagicShelf dto = new MagicShelf();
        dto.setName("Unread Books");
        dto.setIcon("star");
        dto.setIconType(IconType.LUCIDE);
        dto.setFilterJson("{}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.existsByUserIdAndName(1L, "Unread Books")).thenReturn(true);

        var ex = assertThrows(APIException.class, () -> magicShelfService.createOrUpdateShelf(dto));

        assertEquals("Magic Shelf already exists: Unread Books", ex.getMessage());
        assertEquals(HttpStatus.CONFLICT, ex.getStatus());
    }

    @Test
    void createShelf_withIcon_shouldPersistIconValues() {
        MagicShelf dto = new MagicShelf();
        dto.setName("Favorites");
        dto.setIcon("star");
        dto.setIconType(IconType.LUCIDE);
        dto.setFilterJson("{\"rating\": 5}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.existsByUserIdAndName(1L, "Favorites")).thenReturn(false);
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> {
            MagicShelfEntity entity = invocation.getArgument(0);
            entity.setId(1L);
            return entity;
        });

        MagicShelf result = magicShelfService.createOrUpdateShelf(dto);

        assertNotNull(result);
        assertEquals("star", result.getIcon());
        assertEquals(IconType.LUCIDE, result.getIconType());
    }

    @Test
    void updateShelf_withNullIcon_shouldClearIconValues() {
        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Old Shelf")
                .icon("star")
                .iconType(IconType.LUCIDE)
                .filterJson("{\"status\": \"reading\"}")
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Updated Shelf");
        dto.setIcon(null);
        dto.setIconType(null);
        dto.setFilterJson("{\"status\": \"updated\"}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

        magicShelfService.createOrUpdateShelf(dto);

        ArgumentCaptor<MagicShelfEntity> captor = ArgumentCaptor.forClass(MagicShelfEntity.class);
        verify(magicShelfRepository).save(captor.capture());

        MagicShelfEntity saved = captor.getValue();
        assertNull(saved.getIcon());
        assertNull(saved.getIconType());
        assertEquals("Updated Shelf", saved.getName());
    }

    @Test
    void updateShelf_withIcon_shouldPreserveIconValues() {
        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Old Shelf")
                .icon("star")
                .iconType(IconType.LUCIDE)
                .filterJson("{\"status\": \"reading\"}")
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Updated Shelf");
        dto.setIcon("bookmark");
        dto.setIconType(IconType.CUSTOM_SVG);
        dto.setFilterJson("{\"status\": \"updated\"}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

        magicShelfService.createOrUpdateShelf(dto);

        ArgumentCaptor<MagicShelfEntity> captor = ArgumentCaptor.forClass(MagicShelfEntity.class);
        verify(magicShelfRepository).save(captor.capture());

        MagicShelfEntity saved = captor.getValue();
        assertEquals("bookmark", saved.getIcon());
        assertEquals(IconType.CUSTOM_SVG, saved.getIconType());
    }

    @Test
    void updateShelf_fromIconToNull_shouldAllowRemovingIcon() {
        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Shelf With Icon")
                .icon("heart")
                .iconType(IconType.LUCIDE)
                .filterJson("{}")
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Shelf With Icon");
        dto.setIcon(null);
        dto.setIconType(null);
        dto.setFilterJson("{}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

        MagicShelf result = magicShelfService.createOrUpdateShelf(dto);

        assertNull(result.getIcon());
        assertNull(result.getIconType());
    }

    @Test
    void updateShelf_shouldRejectWhenOtherUser() {
        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(2L)
                .name("Old Shelf")
                .icon("star")
                .iconType(IconType.LUCIDE)
                .filterJson("{\"status\": \"reading\"}")
                .isPublic(true)
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Updated Shelf");
        dto.setIcon("bookmark");
        dto.setIconType(IconType.CUSTOM_SVG);
        dto.setFilterJson("{\"status\": \"updated\"}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(existing));

        var ex = assertThrows(APIException.class, () -> magicShelfService.createOrUpdateShelf(dto));

        verify(magicShelfRepository, never()).save(any(MagicShelfEntity.class));

        assertEquals("Magic shelf not found with ID: 1", ex.getMessage());
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatus());
    }

    @Test
    void updateShelf_shouldRejectWhenExistingIsPublicForNonAdmin() {
        user.getPermissions().setAdmin(false);

        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Old Shelf")
                .icon("star")
                .iconType(IconType.LUCIDE)
                .filterJson("{\"status\": \"reading\"}")
                .isPublic(true)
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Updated Shelf");
        dto.setIcon("bookmark");
        dto.setIconType(IconType.CUSTOM_SVG);
        dto.setFilterJson("{\"status\": \"updated\"}");
        dto.setIsPublic(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(existing));

        var ex = assertThrows(APIException.class, () -> magicShelfService.createOrUpdateShelf(dto));

        verify(magicShelfRepository, never()).save(any(MagicShelfEntity.class));

        assertEquals("'Old Shelf' Magic Shelf can't be updated", ex.getMessage());
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
    }

    @ParameterizedTest
    @MethodSource("publicArguments")
    void updateShelf_shouldHandlePublicValues(Boolean input, boolean expected) {
        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Old Shelf")
                .icon("star")
                .iconType(IconType.LUCIDE)
                .filterJson("{\"status\": \"reading\"}")
                .isPublic(false)
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Updated Shelf");
        dto.setIcon("bookmark");
        dto.setIconType(IconType.CUSTOM_SVG);
        dto.setFilterJson("{\"status\": \"updated\"}");
        dto.setIsPublic(input);

        user.getPermissions().setAdmin(true);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

        var actual = magicShelfService.createOrUpdateShelf(dto);

        ArgumentCaptor<MagicShelfEntity> captor = ArgumentCaptor.forClass(MagicShelfEntity.class);
        verify(magicShelfRepository).save(captor.capture());

        MagicShelfEntity saved = captor.getValue();

        assertEquals(expected, saved.isPublic());
        assertEquals(expected, actual.getIsPublic());
    }

    @ParameterizedTest
    @MethodSource("publicArguments")
    void updateShelf_shouldHandlePublicValuesWhenExistingPublic(Boolean input, boolean expected) {
        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Old Shelf")
                .icon("star")
                .iconType(IconType.LUCIDE)
                .filterJson("{\"status\": \"reading\"}")
                .isPublic(true)
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Updated Shelf");
        dto.setIcon("bookmark");
        dto.setIconType(IconType.CUSTOM_SVG);
        dto.setFilterJson("{\"status\": \"updated\"}");
        dto.setIsPublic(input);

        user.getPermissions().setAdmin(true);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(magicShelfRepository.save(any(MagicShelfEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));

        var actual = magicShelfService.createOrUpdateShelf(dto);

        ArgumentCaptor<MagicShelfEntity> captor = ArgumentCaptor.forClass(MagicShelfEntity.class);
        verify(magicShelfRepository).save(captor.capture());

        MagicShelfEntity saved = captor.getValue();

        assertEquals(expected, saved.isPublic());
        assertEquals(expected, actual.getIsPublic());
    }

    @Test
    void updateShelf_shouldRejectSettingPublicWithoutAdmin() {
        user.getPermissions().setAdmin(false);

        MagicShelfEntity existing = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Old Shelf")
                .icon("star")
                .iconType(IconType.LUCIDE)
                .filterJson("{\"status\": \"reading\"}")
                .isPublic(false)
                .build();

        MagicShelf dto = new MagicShelf();
        dto.setId(1L);
        dto.setName("Updated Shelf");
        dto.setIcon("bookmark");
        dto.setIconType(IconType.CUSTOM_SVG);
        dto.setFilterJson("{\"status\": \"updated\"}");
        dto.setIsPublic(true);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);

        var ex = assertThrows(APIException.class, () -> magicShelfService.createOrUpdateShelf(dto));

        verify(magicShelfRepository, never()).save(any(MagicShelfEntity.class));

        assertEquals("You are not authorized to manage a public shelf", ex.getMessage());
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
    }

    @Test
    void deleteShelf_shouldDeleteAcceptableShelf() {
        MagicShelfEntity magicShelfEntity = MagicShelfEntity.builder()
                .userId(1L)
                .build();

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(magicShelfEntity));

        magicShelfService.deleteShelf(1L);

        verify(magicShelfRepository).deleteById(1L);
    }

    @Test
    void deleteShelf_shouldDeletePublicShelfWhenAdmin() {
        MagicShelfEntity shelf = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .filterJson("{}")
                .isPublic(true)
                .build();

        user.getPermissions().setAdmin(true);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(shelf));

        magicShelfService.deleteShelf(1L);

        verify(magicShelfRepository).deleteById(1L);
    }

    @Test
    void deleteShelf_shouldRejectNotFound() {
        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.empty());

        var ex = assertThrows(APIException.class, () -> magicShelfService.deleteShelf(1L));

        verify(magicShelfRepository, never()).deleteById(any());

        assertEquals("Magic shelf not found with ID: 1", ex.getMessage());
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatus());
    }

    @Test
    void deleteShelf_shouldRejectOtherUser() {
        MagicShelfEntity magicShelfEntity = MagicShelfEntity.builder()
                .userId(2L)
                .build();

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(magicShelfEntity));

        var ex = assertThrows(APIException.class, () -> magicShelfService.deleteShelf(1L));

        verify(magicShelfRepository, never()).deleteById(any());

        assertEquals("Magic shelf not found with ID: 1", ex.getMessage());
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatus());
    }

    @Test
    void deleteShelf_shouldRejectPublicShelfWithoutAdmin() {
        MagicShelfEntity magicShelfEntity = MagicShelfEntity.builder()
                .userId(1L)
                .isPublic(true)
                .build();

        user.getPermissions().setAdmin(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(magicShelfEntity));

        var ex = assertThrows(APIException.class, () -> magicShelfService.deleteShelf(1L));

        verify(magicShelfRepository, never()).deleteById(any());

        assertEquals("'null' Magic Shelf can't be deleted", ex.getMessage());
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
    }

    @Test
    void getShelf_shouldAlwaysAllowPublic() {
        MagicShelfEntity shelf = MagicShelfEntity.builder()
                .id(1L)
                .userId(2L)
                .name("Shelf With Icon")
                .icon("heart")
                .iconType(IconType.LUCIDE)
                .filterJson("{}")
                .isPublic(true)
                .build();

        user.getPermissions().setAdmin(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(shelf));

        var actual = magicShelfService.getShelf(1L);

        assertNotNull(actual);
        assertEquals(1L, actual.getId());
    }

    @Test
    void getShelf_shouldAllowReadingOwnShelf() {
        MagicShelfEntity shelf = MagicShelfEntity.builder()
                .id(1L)
                .userId(1L)
                .name("Shelf With Icon")
                .icon("heart")
                .iconType(IconType.LUCIDE)
                .filterJson("{}")
                .isPublic(false)
                .build();

        user.getPermissions().setAdmin(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(shelf));

        var actual = magicShelfService.getShelf(1L);

        assertNotNull(actual);
        assertEquals(1L, actual.getId());
    }

    @Test
    void getShelf_shouldRejectUnownedShelves() {
        MagicShelfEntity shelf = MagicShelfEntity.builder()
                .id(1L)
                .userId(2L)
                .name("Shelf With Icon")
                .icon("heart")
                .iconType(IconType.LUCIDE)
                .filterJson("{}")
                .isPublic(false)
                .build();

        user.getPermissions().setAdmin(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.of(shelf));

        var ex = assertThrows(APIException.class, () -> magicShelfService.getShelf(1L));
        assertEquals("Magic shelf not found with ID: 1", ex.getMessage());
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatus());
    }

    @Test
    void getShelf_shouldRejectMissingShelves() {
        user.getPermissions().setAdmin(false);

        when(authenticationService.getAuthenticatedUser()).thenReturn(user);
        when(magicShelfRepository.findById(1L)).thenReturn(Optional.empty());

        var ex = assertThrows(APIException.class, () -> magicShelfService.getShelf(1L));
        assertEquals("Magic shelf not found with ID: 1", ex.getMessage());
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatus());
    }
}
