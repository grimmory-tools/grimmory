package org.booklore.interceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import java.lang.reflect.Method;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class DeprecationNoticeInterceptor implements HandlerInterceptor {
    private static final Instant BOOT_TIME = Instant.now();

    private static final Map<String, Instant> VERSION_INSTANT_MAPPINGS = Map.of(
            "3.6.0", Instant.ofEpochSecond(1795132800)
    );

    private final Map<Method, Deprecated> annotationCache = new ConcurrentHashMap<>(4);

    private Deprecated getDeprecation(HandlerMethod handlerMethod) {
        return annotationCache.computeIfAbsent(
                handlerMethod.getMethod(),
                (declaringMethod) -> {
                    var methodAnnotation = AnnotatedElementUtils.findMergedAnnotation(declaringMethod, Deprecated.class);
                    if (methodAnnotation != null) {
                        return methodAnnotation;
                    }

                    var declaringClass = declaringMethod.getDeclaringClass();
                    var classAnnotation = AnnotatedElementUtils.findMergedAnnotation(declaringClass, Deprecated.class);
                    if (classAnnotation != null) {
                        return classAnnotation;
                    }

                    return null;
                }
        );
    }

    private String getDeprecatedSince(Deprecated deprecated) {
        long timestamp = VERSION_INSTANT_MAPPINGS.getOrDefault(deprecated.since(), BOOT_TIME).getEpochSecond();
        return "@%d".formatted(timestamp);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        if (handler instanceof HandlerMethod method) {
            var deprecation = getDeprecation(method);
            if (deprecation != null) {
                response.addHeader("Deprecation", getDeprecatedSince(deprecation));
            }
        }

        return true;
    }
}
