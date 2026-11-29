package org.booklore.service.metadata.parser;

import lombok.extern.slf4j.Slf4j;
import org.booklore.model.dto.AuthorSearchResult;
import org.booklore.model.enums.AuthorMetadataSource;
import org.booklore.util.SecureXmlUtils;
import org.springframework.stereotype.Service;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;

import javax.xml.parsers.ParserConfigurationException;
import java.io.IOException;
import java.io.StringReader;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
public class BnfAuthorParser implements AuthorParser {

    private static final String SRU_ENDPOINT = "https://catalogue.bnf.fr/api/SRU";
    private static final String MARCXCHANGE_NAMESPACE = "info:lc/xmlns/marcxchange-v2";
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(8);
    private static final Pattern AUTHOR_URI = Pattern.compile(
            "^https?://data\\.bnf\\.fr/(ark:/12148/[A-Za-z0-9._-]+)#about$");
    private static final Pattern ISNI = Pattern.compile("(?i)^([0-9]{15}[0-9X])$");

    private final HttpClient httpClient;

    public BnfAuthorParser(HttpClient httpClient) {
        this.httpClient = httpClient;
    }

    @Override
    public List<AuthorSearchResult> searchAuthors(String name, String region) {
        if (name == null || name.isBlank()) {
            return List.of();
        }

        String query = "(aut.type any \"pep org\") and (aut.accesspoint all \""
                + escapeCql(name.trim()) + "\")";
        return execute(query, 20);
    }

    @Override
    public AuthorSearchResult getAuthorById(String providerId, String region) {
        if (providerId == null) {
            return null;
        }

        Matcher matcher = AUTHOR_URI.matcher(providerId);
        if (!matcher.matches()) {
            return null;
        }

        String query = "aut.persistentid any \"" + matcher.group(1) + "\"";
        return execute(query, 1).stream().findFirst().orElse(null);
    }

    private List<AuthorSearchResult> execute(String query, int maximumRecords) {
        try {
            String url = SRU_ENDPOINT
                    + "?version=1.2&operation=searchRetrieve"
                    + "&query=" + URLEncoder.encode(query, StandardCharsets.UTF_8)
                    + "&maximumRecords=" + maximumRecords
                    + "&recordSchema=unimarcXchange";
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(REQUEST_TIMEOUT)
                    .header("Accept", "application/xml")
                    .header("User-Agent", "Grimmory")
                    .GET()
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                log.warn("BnF SRU author query returned status {}", response.statusCode());
                return List.of();
            }

            return parseRecords(response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("BnF SRU author query interrupted", e);
            return List.of();
        } catch (IOException | ParserConfigurationException | SAXException | IllegalArgumentException e) {
            log.warn("BnF SRU author query failed", e);
            return List.of();
        }
    }

    private List<AuthorSearchResult> parseRecords(String xml)
            throws ParserConfigurationException, IOException, SAXException {
        var builder = SecureXmlUtils.createSecureDocumentBuilder(true);
        var document = builder.parse(new InputSource(new StringReader(xml)));
        NodeList records = document.getElementsByTagNameNS(MARCXCHANGE_NAMESPACE, "record");
        Map<String, AuthorSearchResult> resultsById = new LinkedHashMap<>();

        for (int i = 0; i < records.getLength(); i++) {
            if (!(records.item(i) instanceof Element record)) {
                continue;
            }
            String ark = record.getAttribute("id");
            String name = authorName(record);
            if (ark.isBlank() || name == null || name.isBlank()) {
                continue;
            }

            String providerId = "http://data.bnf.fr/" + ark + "#about";
            resultsById.putIfAbsent(providerId, AuthorSearchResult.builder()
                    .source(AuthorMetadataSource.BNF)
                    .providerId(providerId)
                    .name(name)
                    .description(fieldValue(record, "300", "a"))
                    .isni(extractIsni(fieldValue(record, "010", "a")))
                    .build());
        }
        return new ArrayList<>(resultsById.values());
    }

    private String authorName(Element record) {
        String firstName = fieldValue(record, "200", "b");
        String surname = fieldValue(record, "200", "a");
        if (surname != null) {
            return joinName(firstName, surname);
        }

        String organizationName = fieldValue(record, "210", "a");
        if (organizationName != null) {
            return organizationName;
        }
        return firstName;
    }

    private String joinName(String firstName, String surname) {
        if (firstName == null || firstName.isBlank()) {
            return surname;
        }
        return firstName + " " + surname;
    }

    private String fieldValue(Element record, String fieldTag, String subfieldCode) {
        NodeList fields = record.getElementsByTagNameNS(MARCXCHANGE_NAMESPACE, "datafield");
        for (int i = 0; i < fields.getLength(); i++) {
            if (!(fields.item(i) instanceof Element field) || !fieldTag.equals(field.getAttribute("tag"))) {
                continue;
            }
            NodeList subfields = field.getElementsByTagNameNS(MARCXCHANGE_NAMESPACE, "subfield");
            for (int j = 0; j < subfields.getLength(); j++) {
                if (subfields.item(j) instanceof Element subfield
                        && subfieldCode.equals(subfield.getAttribute("code"))) {
                    String value = subfield.getTextContent().trim();
                    if (!value.isBlank()) {
                        return value;
                    }
                }
            }
        }
        return null;
    }

    private String extractIsni(String value) {
        if (value == null) {
            return null;
        }
        Matcher matcher = ISNI.matcher(value.trim());
        return matcher.matches() ? matcher.group(1).toUpperCase() : null;
    }

    private String escapeCql(String value) {
        return value.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\r", " ")
                .replace("\n", " ");
    }
}
