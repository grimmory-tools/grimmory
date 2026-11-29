package org.booklore.service.metadata.parser;

import lombok.extern.slf4j.Slf4j;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.request.FetchMetadataRequest;
import org.booklore.model.dto.settings.MetadataProviderSettings;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.util.SecureXmlUtils;
import org.booklore.util.LanguageNormalizer;
import org.springframework.stereotype.Service;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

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
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** BnF SRU search for bibliographic records, primarily useful for French editions. */
@Slf4j
@Service
public class BnfBookParser implements BookParser {

    private static final String SRU_ENDPOINT = "https://catalogue.bnf.fr/api/SRU";
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(8);
    private static final Pattern ISBN_PATTERN = Pattern.compile("(?i)(?:97[89])?\\d{9}[\\dX]");

    private final HttpClient httpClient;
    private final AppSettingService appSettingService;

    public BnfBookParser(HttpClient httpClient, AppSettingService appSettingService) {
        this.httpClient = httpClient;
        this.appSettingService = appSettingService;
    }

    @Override
    public boolean isEnabled() {
        var settings = appSettingService.getAppSettings();
        return settings != null && settings.getMetadataProviderSettings() != null
                && Optional.ofNullable(settings.getMetadataProviderSettings().getBnf())
                .map(MetadataProviderSettings.Bnf::isEnabled).orElse(false);
    }

    @Override
    public List<BookMetadata> fetchMetadata(Book book, FetchMetadataRequest request) {
        String isbn = ParserUtils.cleanIsbn(request.getIsbn());
        if (isbn != null && !isbn.isBlank()) {
            List<BookMetadata> byIsbn = execute("bib.isbn all \"" + escapeCql(isbn) + "\"", 5);
            if (!byIsbn.isEmpty()) return byIsbn;
        }

        String title = request.getTitle();
        if (title == null || title.isBlank()) return List.of();
        StringBuilder query = new StringBuilder("bib.title all \"").append(escapeCql(title.trim())).append('"');
        if (request.getAuthor() != null && !request.getAuthor().isBlank()) {
            query.append(" and bib.author all \"").append(escapeCql(request.getAuthor().trim())).append('"');
        }
        return execute(query.toString(), 10);
    }

    @Override
    public BookMetadata fetchTopMetadata(Book book, FetchMetadataRequest request) {
        return fetchMetadata(book, request).stream().findFirst().orElse(null);
    }

    private List<BookMetadata> execute(String query, int maximumRecords) {
        try {
            String url = SRU_ENDPOINT + "?version=1.2&operation=searchRetrieve"
                    + "&query=" + URLEncoder.encode(query, StandardCharsets.UTF_8)
                    + "&maximumRecords=" + maximumRecords + "&recordSchema=dublincore";
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(REQUEST_TIMEOUT)
                    .header("Accept", "application/xml")
                    .header("User-Agent", "Grimmory")
                    .GET().build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                log.warn("BnF SRU book query returned status {}", response.statusCode());
                return List.of();
            }
            return parseRecords(response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("BnF SRU book query interrupted", e);
            return List.of();
        } catch (IOException | ParserConfigurationException | org.xml.sax.SAXException | IllegalArgumentException e) {
            log.warn("BnF SRU book query failed", e);
            return List.of();
        }
    }

    private List<BookMetadata> parseRecords(String xml)
            throws ParserConfigurationException, IOException, org.xml.sax.SAXException {
        var document = SecureXmlUtils.createSecureDocumentBuilder(true).parse(new InputSource(new StringReader(xml)));
        NodeList records = document.getElementsByTagNameNS("*", "recordData");
        List<BookMetadata> results = new ArrayList<>();
        for (int i = 0; i < records.getLength(); i++) {
            if (!(records.item(i) instanceof Element recordData)) continue;
            String title = first(recordData, "title");
            if (title == null || title.isBlank()) continue;
            List<String> identifiers = values(recordData, "identifier");
            String isbn13 = null;
            String isbn10 = null;
            String externalUrl = null;
            for (String identifier : identifiers) {
                Matcher matcher = ISBN_PATTERN.matcher(identifier.replaceAll("[^0-9Xx]", ""));
                if (matcher.find()) {
                    String candidate = matcher.group().toUpperCase();
                    if (candidate.length() == 13) isbn13 = candidate;
                    else if (candidate.length() == 10) isbn10 = candidate;
                }
                if (identifier.contains("data.bnf.fr") || identifier.contains("catalogue.bnf.fr")) externalUrl = identifier;
            }
            results.add(BookMetadata.builder()
                    .provider(MetadataProvider.BNF)
                    .title(title)
                    .authors(values(recordData, "creator"))
                    .publisher(first(recordData, "publisher"))
                    .publishedDate(parseDate(first(recordData, "date")))
                    .description(first(recordData, "description"))
                    .language(LanguageNormalizer.normalize(first(recordData, "language")))
                    .categories(new java.util.LinkedHashSet<>(values(recordData, "subject")))
                    .isbn13(isbn13)
                    .isbn10(isbn10)
                    .externalUrl(externalUrl)
                    .build());
        }
        return results;
    }

    private String first(Element parent, String localName) {
        List<String> found = values(parent, localName);
        return found.isEmpty() ? null : found.getFirst();
    }

    private List<String> values(Element parent, String localName) {
        NodeList nodes = parent.getElementsByTagNameNS("*", localName);
        List<String> values = new ArrayList<>();
        for (int i = 0; i < nodes.getLength(); i++) {
            String value = nodes.item(i).getTextContent().trim();
            if (!value.isBlank()) values.add(value);
        }
        return values;
    }

    private LocalDate parseDate(String value) {
        if (value == null) return null;
        String normalized = value.trim();
        try {
            if (normalized.matches("\\d{4}")) return LocalDate.of(Integer.parseInt(normalized), 1, 1);
            if (normalized.matches("\\d{4}-\\d{2}")) return LocalDate.parse(normalized + "-01");
            return LocalDate.parse(normalized);
        } catch (DateTimeParseException | NumberFormatException ignored) {
            return null;
        }
    }

    private String escapeCql(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
