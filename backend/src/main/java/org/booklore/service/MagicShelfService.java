package org.booklore.service;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.ApiError;
import org.booklore.model.dto.MagicShelf;
import org.booklore.model.entity.MagicShelfEntity;
import org.booklore.repository.MagicShelfRepository;
import lombok.AllArgsConstructor;
import org.booklore.model.enums.AuditAction;
import org.booklore.service.audit.AuditService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;

@AllArgsConstructor
@Service
@Transactional(readOnly = true)
public class MagicShelfService {

    private final MagicShelfRepository magicShelfRepository;
    private final AuthenticationService authenticationService;
    private final AuditService auditService;

    public List<MagicShelf> getUserShelves() {
        Long userId = authenticationService.getAuthenticatedUser().getId();
        return getShelvesForUser(userId);
    }

    public List<MagicShelf> getUserShelvesForOpds(Long userId) {
        return getShelvesForUser(userId);
    }

    private List<MagicShelf> getShelvesForUser(Long userId) {
        List<MagicShelf> shelves = new ArrayList<>(magicShelfRepository.findAllByUserId(userId).stream()
                .map(this::toDto)
                .toList());

        List<Long> userShelfIds = shelves.stream().map(MagicShelf::getId).toList();

        List<MagicShelf> publicShelves = magicShelfRepository.findAllByIsPublicIsTrue().stream()
                .map(this::toDto)
                .filter(shelf -> !userShelfIds.contains(shelf.getId()))
                .toList();

        shelves.addAll(publicShelves);
        return shelves;
    }

    @Transactional
    public MagicShelf createOrUpdateShelf(MagicShelf dto) {
        Long userId = authenticationService.getAuthenticatedUser().getId();
        boolean isAdmin = authenticationService.getAuthenticatedUser().getPermissions().isAdmin();

        if (Boolean.TRUE.equals(dto.getIsPublic()) && !isAdmin) {
            throw ApiError.FORBIDDEN.createException("You are not authorized to manage a public shelf");
        }

        if (dto.getId() != null) {
            MagicShelfEntity existing = magicShelfRepository.findById(dto.getId()).orElseThrow(() -> ApiError.MAGIC_SHELF_NOT_FOUND.createException(dto.getId()));
            if (!existing.getUserId().equals(userId)) {
                throw ApiError.MAGIC_SHELF_NOT_FOUND.createException(dto.getId());
            }

            if (existing.isPublic() && !isAdmin) {
                throw ApiError.MAGIC_SHELF_CANNOT_BE_UPDATED.createException(existing.getName());
            }
            existing.setName(dto.getName());
            existing.setIcon(dto.getIcon());
            existing.setIconType(dto.getIconType());
            existing.setFilterJson(dto.getFilterJson());
            existing.setPublic(Boolean.TRUE.equals(dto.getIsPublic()));
            MagicShelf result = toDto(magicShelfRepository.save(existing));
            auditService.log(AuditAction.MAGIC_SHELF_UPDATED, "MagicShelf", dto.getId(), "Updated magic shelf: " + dto.getName());
            return result;
        }
        if (magicShelfRepository.existsByUserIdAndName(userId, dto.getName())) {
            throw ApiError.MAGIC_SHELF_ALREADY_EXISTS.createException(dto.getName());
        }
        MagicShelf result = toDto(magicShelfRepository.save(toEntity(dto, userId)));
        auditService.log(AuditAction.MAGIC_SHELF_CREATED, "MagicShelf", result.getId(), "Created magic shelf: " + dto.getName());
        return result;
    }

    @Transactional
    public void deleteShelf(Long id) {
        Long userId = authenticationService.getAuthenticatedUser().getId();
        boolean isAdmin = authenticationService.getAuthenticatedUser().getPermissions().isAdmin();

        MagicShelfEntity shelf = magicShelfRepository.findById(id).orElseThrow(() -> ApiError.MAGIC_SHELF_NOT_FOUND.createException(id));
        if (!shelf.getUserId().equals(userId)) {
            throw ApiError.MAGIC_SHELF_NOT_FOUND.createException(id);
        }
        if (shelf.isPublic() && !isAdmin) {
            throw ApiError.MAGIC_SHELF_CANNOT_BE_DELETED.createException(shelf.getName());
        }
        String shelfName = shelf.getName();
        magicShelfRepository.deleteById(id);
        auditService.log(AuditAction.MAGIC_SHELF_DELETED, "MagicShelf", id, "Deleted magic shelf: " + shelfName);
    }

    private MagicShelf toDto(MagicShelfEntity entity) {
        MagicShelf dto = new MagicShelf();
        dto.setId(entity.getId());
        dto.setName(entity.getName());
        dto.setIcon(entity.getIcon());
        dto.setIconType(entity.getIconType());
        dto.setFilterJson(entity.getFilterJson());
        dto.setIsPublic(entity.isPublic());
        return dto;
    }

    private MagicShelfEntity toEntity(MagicShelf dto, Long userId) {
        MagicShelfEntity entity = new MagicShelfEntity();
        entity.setId(dto.getId());
        entity.setName(dto.getName());
        entity.setIcon(dto.getIcon());
        entity.setIconType(dto.getIconType());
        entity.setFilterJson(dto.getFilterJson());
        entity.setPublic(Boolean.TRUE.equals(dto.getIsPublic()));
        entity.setUserId(userId);
        return entity;
    }

    @Transactional
    public MagicShelf getShelf(Long id) {
        Long userId = authenticationService.getAuthenticatedUser().getId();

        return toDto(
                magicShelfRepository.findById(id)
                    .filter(shelf -> shelf.isPublic() || shelf.getUserId().equals(userId))
                    .orElseThrow(() -> ApiError.MAGIC_SHELF_NOT_FOUND.createException(id))
        );
    }
}
