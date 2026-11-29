package org.booklore.service.metadata.parser;

import org.booklore.model.dto.AuthorSearchResult;
import org.booklore.model.enums.AuthorMetadataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.IOException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.net.URLDecoder;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BnfAuthorParserTest {

    @Mock private HttpClient httpClient;
    private BnfAuthorParser parser;

    @BeforeEach
    void setUp() {
        parser = new BnfAuthorParser(httpClient);
    }

    @Test
    @SuppressWarnings("unchecked")
    void searchAuthorsUsesIndexedSruAndMapsAuthorityData() throws Exception {
        mockResponse(200, authorityResponse());

        List<AuthorSearchResult> results = parser.searchAuthors("Ada Lovelace", "fr");

        assertThat(results).singleElement().satisfies(result -> {
            assertThat(result.getSource()).isEqualTo(AuthorMetadataSource.BNF);
            assertThat(result.getProviderId()).isEqualTo("http://data.bnf.fr/ark:/12148/cb123997091#about");
            assertThat(result.getName()).isEqualTo("Ada Lovelace");
            assertThat(result.getDescription()).isEqualTo("Mathématicienne");
            assertThat(result.getIsni()).isEqualTo("0000000076897871");
        });

        HttpRequest request = captureRequest();
        assertThat(request.uri().getHost()).isEqualTo("catalogue.bnf.fr");
        assertThat(request.uri().getPath()).isEqualTo("/api/SRU");
        assertThat(request.timeout()).contains(Duration.ofSeconds(8));
        String query = URLDecoder.decode(request.uri().getRawQuery(), UTF_8);
        assertThat(query).contains("aut.accesspoint all ", "aut.type any \"pep org\"", "maximumRecords=20");
    }

    @Test
    @SuppressWarnings("unchecked")
    void getAuthorByIdLooksUpTheBnfArkUsingSru() throws Exception {
        mockResponse(200, authorityResponse());

        AuthorSearchResult result = parser.getAuthorById("http://data.bnf.fr/ark:/12148/cb123997091#about", "fr");

        assertThat(result).isNotNull();
        assertThat(result.getName()).isEqualTo("Ada Lovelace");
        String query = URLDecoder.decode(captureRequest().uri().getRawQuery(), UTF_8);
        assertThat(query).contains("aut.persistentid any \"ark:/12148/cb123997091\"");
    }

    @Test
    void getAuthorByIdRejectsUrisOutsideBnf() {
        assertThat(parser.getAuthorById("https://example.com/author", "fr")).isNull();

        verifyNoInteractions(httpClient);
    }

    @Test
    @SuppressWarnings("unchecked")
    void searchAuthorsReturnsEmptyListWhenBnfIsUnavailable() throws Exception {
        doThrow(new IOException("Connection failed")).when(httpClient).send(any(HttpRequest.class), any());

        assertThat(parser.searchAuthors("Unknown Author", "fr")).isEmpty();
    }

    @Test
    @SuppressWarnings("unchecked")
    void searchAuthorsReturnsEmptyListForNonSuccessResponse() throws Exception {
        mockResponse(503, "Unavailable");

        assertThat(parser.searchAuthors("Ada Lovelace", "fr")).isEmpty();
    }

    @SuppressWarnings("unchecked")
    private void mockResponse(int status, String body) throws Exception {
        HttpResponse<String> response = mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(status);
        if (status == 200) {
            when(response.body()).thenReturn(body);
        }
        doReturn(response).when(httpClient).send(any(HttpRequest.class), any());
    }

    @SuppressWarnings("unchecked")
    private HttpRequest captureRequest() throws Exception {
        ArgumentCaptor<HttpRequest> requestCaptor = ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient).send(requestCaptor.capture(), any());
        return requestCaptor.getValue();
    }

    private String authorityResponse() {
        return """
                <?xml version="1.0" encoding="UTF-8"?>
                <srw:searchRetrieveResponse xmlns:srw="http://www.loc.gov/zing/srw/"
                        xmlns:mxc="info:lc/xmlns/marcxchange-v2">
                  <srw:version>1.2</srw:version>
                  <srw:numberOfRecords>1</srw:numberOfRecords>
                  <srw:records>
                    <srw:record>
                      <srw:recordData>
                        <mxc:record format="UNIMARC" id="ark:/12148/cb123997091" type="Authority">
                          <mxc:datafield tag="010"><mxc:subfield code="a">0000000076897871</mxc:subfield></mxc:datafield>
                          <mxc:datafield tag="200">
                            <mxc:subfield code="a">Lovelace</mxc:subfield>
                            <mxc:subfield code="b">Ada</mxc:subfield>
                          </mxc:datafield>
                          <mxc:datafield tag="300"><mxc:subfield code="a">Mathématicienne</mxc:subfield></mxc:datafield>
                        </mxc:record>
                      </srw:recordData>
                    </srw:record>
                  </srw:records>
                </srw:searchRetrieveResponse>
                """;
    }
}
