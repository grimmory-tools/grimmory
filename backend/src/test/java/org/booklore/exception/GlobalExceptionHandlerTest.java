package org.booklore.exception;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.HttpMediaTypeNotAcceptableException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

public class GlobalExceptionHandlerTest {

    @RestController
    @RequestMapping("/api/v1/books")
    static class TestBookController {
        @GetMapping("/{bookId}")
        String getBook(@PathVariable long bookId) {
            return String.valueOf(bookId);
        }

        @PostMapping("/status")
        void updateReadStatus() {
        }
    }

    @Test
    void handleGenericException_shouldUseSpringErrorResponse() {
        var ex = new HttpMediaTypeNotAcceptableException(List.of(MediaType.APPLICATION_OCTET_STREAM));
        var handler = new GlobalExceptionHandler();
        var response = handler.handleGenericException(ex);

        assertThat(response.getStatusCode().value()).isEqualTo(406);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getStatus()).isEqualTo(406);
        assertThat(response.getBody().getMessage()).isEqualTo("Acceptable representations: [application/octet-stream].");
    }

    @Test
    void handleMethodArgumentTypeMismatchException_shouldReturnBadRequestWithExpectedType() {
        var ex = new MethodArgumentTypeMismatchException(
                "status",
                long.class,
                "bookId",
                null,
                new NumberFormatException("For input string: \"status\"")
        );
        var handler = new GlobalExceptionHandler();
        var response = handler.handleMethodArgumentTypeMismatchException(ex);

        assertThat(response.getStatusCode().value()).isEqualTo(400);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getStatus()).isEqualTo(400);
        assertThat(response.getBody().getMessage()).isEqualTo("Invalid value 'status' for parameter 'bookId'. Expected type: long.");
    }

    @Test
    void handleMethodArgumentTypeMismatchException_shouldHandleNullRequiredType() {
        var ex = new MethodArgumentTypeMismatchException(
                "status",
                null,
                "bookId",
                null,
                new NumberFormatException("For input string: \"status\"")
        );
        var handler = new GlobalExceptionHandler();
        var response = handler.handleMethodArgumentTypeMismatchException(ex);

        assertThat(response.getStatusCode().value()).isEqualTo(400);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getStatus()).isEqualTo(400);
        assertThat(response.getBody().getMessage()).isEqualTo("Invalid value 'status' for parameter 'bookId'.");
    }

    @Test
    void getBooksStatus_shouldReturnBadRequestInsteadOfServerError() throws Exception {
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new TestBookController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        mockMvc.perform(get("/api/v1/books/status"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value("Invalid value 'status' for parameter 'bookId'. Expected type: long."));
    }
}
