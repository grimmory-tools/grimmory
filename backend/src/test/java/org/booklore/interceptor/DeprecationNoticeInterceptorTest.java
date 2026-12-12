package org.booklore.interceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.method.HandlerMethod;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
public class DeprecationNoticeInterceptorTest {
    @Deprecated(since="3.5.0")
    class DeprecatedExample {
        void exampleMethod() {}

        @Deprecated(since="3.6.0")
        void annotatedMethod() {}
    }

    class UndeprecatedExample {
        void exampleMethod() {}

        @Deprecated(since="3.6.0")
        void annotatedMethod() {}
    }

    @Mock
    HttpServletRequest mockRequest;

    @Mock
    HttpServletResponse mockResponse;

    @InjectMocks
    DeprecationNoticeInterceptor interceptor;

    private HandlerMethod getHandlerMethod(Class<?> handlerClass, String methodName) throws Exception {
        var mockHandlerMethod = mock(HandlerMethod.class);

        var method = handlerClass.getDeclaredMethod(methodName);
        when(mockHandlerMethod.getMethod()).thenReturn(method);

        return mockHandlerMethod;
    }

    @Test
    void shouldIgnoreNotDeprecatedClass() throws Exception {
        var interceptor = new DeprecationNoticeInterceptor();

        interceptor.preHandle(
                mockRequest,
                mockResponse,
                getHandlerMethod(UndeprecatedExample.class, "exampleMethod")
        );

        verify(mockResponse, never()).addHeader(eq("Deprecation"), anyString());
    }

    @Test
    void shouldIgnoreNonHandlerMethod() throws Exception{
        var interceptor = new DeprecationNoticeInterceptor();

        interceptor.preHandle(
                mockRequest,
                mockResponse,
                "Example"
        );

        verify(mockResponse, never()).addHeader(eq("Deprecation"), anyString());

    }

    @Test
    void shouldAddDeprecationHeaderPrioritizingMethod() throws Exception {
        interceptor.preHandle(
                mockRequest,
                mockResponse,
                getHandlerMethod(DeprecatedExample.class, "annotatedMethod")
        );

        verify(mockResponse).addHeader(eq("Deprecation"), eq("@1795132800"));
    }

    @Test
    void shouldAddDeprecationHeaderForControllerDeprecation() throws Exception {
        interceptor.preHandle(
                mockRequest,
                mockResponse,
                getHandlerMethod(DeprecatedExample.class, "exampleMethod")
        );

        verify(mockResponse).addHeader(eq("Deprecation"), anyString());
    }

    @Test
    void shouldAddDeprecationForMethodOnly() throws Exception {
        interceptor.preHandle(
                mockRequest,
                mockResponse,
                getHandlerMethod(UndeprecatedExample.class, "annotatedMethod")
        );

        verify(mockResponse).addHeader(eq("Deprecation"), anyString());
    }
}
