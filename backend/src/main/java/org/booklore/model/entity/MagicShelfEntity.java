package org.booklore.model.entity;

import org.booklore.model.enums.IconType;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.LocalDateTime;

@Entity
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Table(name = "magic_shelf", uniqueConstraints = {
        @UniqueConstraint(columnNames = {"user_id", "name"})
})
public class MagicShelfEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false)
    private String name;

    private String icon;

    @Enumerated(EnumType.STRING)
    @Column(name = "icon_type")
    private IconType iconType;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "filter_json", nullable = false)
    private String filterJson;

    @Column(name = "is_public", nullable = false)
    @lombok.Builder.Default
    private boolean isPublic = false;

    @Column(name = "kobo_sync", nullable = false)
    @lombok.Builder.Default
    private boolean koboSync = false;

    @Column(name = "created_at", nullable = false, updatable = false)
    @lombok.Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();

    @Column(name = "updated_at", nullable = false)
    @lombok.Builder.Default
    private LocalDateTime updatedAt = LocalDateTime.now();

    @PreUpdate
    public void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
