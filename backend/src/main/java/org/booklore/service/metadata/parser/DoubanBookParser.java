package org.booklore.service.metadata.parser;

import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.model.dto.Book;
import org.booklore.model.dto.BookMetadata;
import org.booklore.model.dto.BookReview;
import org.booklore.model.dto.request.FetchMetadataRequest;
import org.booklore.model.dto.settings.MetadataProviderSettings;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.util.BookUtils;
import org.booklore.util.LanguageNormalizer;
import org.jsoup.Connection;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.select.Elements;
import org.springframework.stereotype.Service;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Service
@AllArgsConstructor
public class DoubanBookParser implements BookParser {

    private static final int COUNT_DETAILED_METADATA_TO_GET = 3;
    private static final double RATING_SCALE_DIVISOR = 2.0;
    private static final String BOOK_URI_TEMPLATE = "https://book.douban.com/subject/{id}";
    private static final Pattern NON_DIGIT_PATTERN = Pattern.compile("[^\\d]");
    private static final Pattern NON_ALPHANUMERIC_CJK_PATTERN = Pattern.compile("[^a-zA-Z0-9\\u4e00-\\u9fff]");
    private static final Pattern SLASH_SEPARATOR_PATTERN = Pattern.compile(" / ");
    // Regex to extract JSON assigned to window.__DATA__ in Douban pages (DOTALL to capture across lines)
    private static final Pattern WINDOW_DATA_JSON_PATTERN = Pattern.compile("window\\.__DATA__\\s*=\\s*(.*)", Pattern.DOTALL);
    // Pattern to extract numeric Douban subject id from URLs like /subject/123456/
    private static final Pattern SUBJECT_ID_PATTERN = Pattern.compile("/subject/(\\d+)/");
    // Pattern to extract rating number from class names like 'rating40' -> 40
    private static final Pattern RATING_NUMBER_PATTERN = Pattern.compile("rating(\\d+)");
    // Pattern for yyyy-MM-dd (or yyyy/M/d) date formats
    private static final Pattern DATE_YMD_PATTERN = Pattern.compile("(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})");
    private final AppSettingService appSettingService;
    private final ObjectMapper objectMapper;

    private Optional<MetadataProviderSettings.Douban> getSettings() {
        var appSettings = appSettingService.getAppSettings();

        if (
                appSettings == null ||
                appSettings.getMetadataProviderSettings() == null
        ) {
            return Optional.empty();
        }

        return Optional.ofNullable(appSettings.getMetadataProviderSettings().getDouban());
    }

    @Override
    public boolean isEnabled() {
        return getSettings()
                .map(MetadataProviderSettings.Douban::isEnabled)
                .orElse(false);
    }

    @Override
    public BookMetadata fetchTopMetadata(Book book, FetchMetadataRequest fetchMetadataRequest) {
        List<BookMetadata> searchResults = getDoubanSearchResults(book, fetchMetadataRequest);
        if (searchResults == null || searchResults.isEmpty()) {
            return null;
        }
        BookMetadata topResult = searchResults.getFirst();

        // If Douban reviews are enabled, fetch detailed metadata including reviews
        if (topResult.getDoubanId() != null && areDoubanReviewsEnabled()) {
            BookMetadata detailedMetadata = getBookMetadata(topResult.getDoubanId());
            if (detailedMetadata != null) {
                // Merge detailed metadata with search result, preserving search result data where detailed is missing
                if (detailedMetadata.getThumbnailUrl() == null && topResult.getThumbnailUrl() != null) {
                    detailedMetadata.setThumbnailUrl(topResult.getThumbnailUrl());
                }
                if (detailedMetadata.getAuthors() == null || detailedMetadata.getAuthors().isEmpty()) {
                    detailedMetadata.setAuthors(topResult.getAuthors());
                }
                if (detailedMetadata.getPublisher() == null && topResult.getPublisher() != null) {
                    detailedMetadata.setPublisher(topResult.getPublisher());
                }
                if (detailedMetadata.getPublishedDate() == null && topResult.getPublishedDate() != null) {
                    detailedMetadata.setPublishedDate(topResult.getPublishedDate());
                }
                if (detailedMetadata.getDoubanRating() == null && topResult.getDoubanRating() != null) {
                    detailedMetadata.setDoubanRating(topResult.getDoubanRating());
                }
                return detailedMetadata;
            }
        }

        return topResult;
    }

    @Override
    public List<BookMetadata> fetchMetadata(Book book, FetchMetadataRequest fetchMetadataRequest) {
        List<BookMetadata> searchResults = getDoubanSearchResults(book, fetchMetadataRequest);
        if (searchResults == null || searchResults.isEmpty()) {
            return List.of();
        }

        // For detailed metadata, fetch full book information for top results
        List<BookMetadata> detailedMetadata = new ArrayList<>();
        int count = 0;
        for (BookMetadata searchResult : searchResults) {
            if (count >= COUNT_DETAILED_METADATA_TO_GET) {
                break;
            }
            if (searchResult.getDoubanId() != null) {
                BookMetadata fullMetadata = getBookMetadata(searchResult.getDoubanId());
                if (fullMetadata != null) {
                    // Preserve the cover URL from search results if full metadata doesn't have it
                    if (fullMetadata.getThumbnailUrl() == null && searchResult.getThumbnailUrl() != null) {
                        fullMetadata.setThumbnailUrl(searchResult.getThumbnailUrl());
                    }
                    detailedMetadata.add(fullMetadata);
                    count++;
                }
            }
        }
        return detailedMetadata;
    }

    private JsonNode getWindowData(Document doc) {
        // Extract JSON data from window.__DATA__
        var scripts = doc.getElementsByTag("script");
        for (var scriptElement : scripts) {
            for (var dataNode : scriptElement.dataNodes()) {
                Matcher matcher = WINDOW_DATA_JSON_PATTERN.matcher(dataNode.getWholeData());
                if (!matcher.find()) {
                    continue;
                }

                String jsonData = matcher.group(1);
                log.debug("Extracted JSON data: {}", jsonData);

                // Parse just the first object we find, so we can ignore the rest
                // of the data in the script tag.
                try {
                    return objectMapper.reader()
                            .without(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                            .readTree(jsonData);
                } catch (Exception e) {
                    log.warn("Failed to parse JSON: {}", e.getMessage());
                }
            }
        }

        log.warn("No JSON data found in Douban search response");
        return null;
    }

    private List<BookMetadata> getDoubanSearchResults(Book book, FetchMetadataRequest request) {
        log.debug("Douban: Querying metadata for ISBN: {}, Title: {}, Author: {}, FileName: {}", request.getIsbn(), request.getTitle(), request.getAuthor(), book.getPrimaryFile() != null ? book.getPrimaryFile().getFileName() : null);
        String queryUrl = buildQueryUrl(request, book);
        if (queryUrl == null) {
            log.error("Query URL is null, cannot proceed.");
            return null;
        }
        List<BookMetadata> searchResults = new ArrayList<>();
        try {
            Document doc = fetchDocument(queryUrl);

            JsonNode rootNode = getWindowData(doc);

            if (rootNode == null) {
                return List.of();
            }

            JsonNode itemsNode = rootNode.get("items");

            log.debug("Items node: {}", itemsNode != null ? itemsNode.toString() : "null");

            if (itemsNode == null || !itemsNode.isArray()) {
                log.warn("No items found in Douban search response or items is not an array");
                return List.of();
            }

            if (itemsNode.isEmpty()) {
                log.info("No books found for the search query");
                return List.of();
            }

            for (JsonNode item : itemsNode) {
                try {
                    String title = item.get("title").asText();
                    String url = item.get("url").asText();
                    String coverUrl = item.get("cover_url").asText();
                    String doubanId = extractDoubanIdFromUrl(url);

                    // Extract abstract information
                    String abstractText = item.get("abstract").asText();
                    List<String> authors = List.of();
                    String publisher = null;
                    String pubDate = null;

                    if (abstractText != null && !abstractText.isEmpty()) {
                        // Parse abstract: "author0 / author1 / author 2 / ... / publisher / date (YYYY-MM or YYYY-MM-DD) / price"
                        String[] parts = SLASH_SEPARATOR_PATTERN.split(abstractText);
                        if (parts.length >= 4) {
                            // Authors are all parts except the last three (publisher, date, price)
                            authors = Arrays.stream(parts, 0, parts.length - 3)
                                    .map(String::trim)
                                    .filter(s -> !s.isEmpty())
                                    .toList();
                            publisher = parts[parts.length - 3].trim();
                            pubDate = parts[parts.length - 2].trim();
                        } else if (parts.length >= 2) {
                            // Fallback for shorter abstracts
                            authors = List.of(parts[1].trim());
                            if (parts.length >= 3) {
                                publisher = parts[2].trim();
                            }
                            if (parts.length >= 4) {
                                pubDate = parts[3].trim();
                            }
                        }
                    }

                    // Extract rating information
                    JsonNode ratingNode = item.get("rating");
                    Double rating = null;
                    if (ratingNode != null && ratingNode.has("value")) {
                        rating = ratingNode.get("value").asDouble() / RATING_SCALE_DIVISOR;
                    }

                    if (doubanId != null && !title.isEmpty()) {
                        String doubanUrl = getBookUri(doubanId);

                        BookMetadata metadata = BookMetadata.builder()
                                .provider(MetadataProvider.Douban)
                                .externalUrl(doubanUrl)
                                .title(title)
                                .doubanId(doubanId)
                                .thumbnailUrl(coverUrl)
                                .publisher(publisher)
                                .doubanRating(rating)
                                .doubanUrl(doubanUrl)
                                .authors(authors)
                                .build();

                        // Try to parse publication date
                        if (pubDate != null) {
                            try {
                                metadata.setPublishedDate(parseDoubanDate(pubDate));
                            } catch (Exception e) {
                                log.debug("Could not parse publication date: {}", pubDate);
                            }
                        }

                        searchResults.add(metadata);
                        log.debug("Found book: {} with ID: {} and cover: {}", title, doubanId, coverUrl);
                    }
                } catch (Exception e) {
                    log.warn("Error parsing search result item: {}", e.getMessage());
                }
            }

        } catch (Exception e) {
            log.warn("Failed to get Douban search results: {}", e.getMessage(), e);
        }
        log.info("Douban: Found {} search results", searchResults.size());
        return searchResults;
    }

    private String extractDoubanIdFromUrl(String url) {
        if (url == null || url.isEmpty()) {
            return null;
        }
        Matcher matcher = SUBJECT_ID_PATTERN.matcher(url);
         if (matcher.find()) {
             return matcher.group(1);
         }
         return null;
    }

    private String getBookUri(String doubanBookId) {
        return UriComponentsBuilder.fromUriString(BOOK_URI_TEMPLATE)
                .build(doubanBookId)
                .toString();
    }

    private BookMetadata getBookMetadata(String doubanBookId) {
        log.debug("Douban: Fetching metadata for: {}", doubanBookId);

        Document doc = fetchDocument(getBookUri(doubanBookId));

        List<BookReview> reviews = appSettingService.getAppSettings()
                .getMetadataPublicReviewsSettings()
                .getProviders()
                .stream()
                .filter(cfg -> cfg.getProvider() == MetadataProvider.Douban && cfg.isEnabled())
                .findFirst()
                .map(cfg -> getReviews(doc, cfg.getMaxReviews()))
                .orElse(Collections.emptyList());

        return buildBookMetadata(doc, doubanBookId, reviews);
    }

    private BookMetadata buildBookMetadata(Document doc, String doubanBookId, List<BookReview> reviews) {
        String externalUrl = getBookUri(doubanBookId);

        return BookMetadata.builder()
                .provider(MetadataProvider.Douban)
                .externalUrl(externalUrl)
                .title(getTitle(doc))
                .subtitle(getSubtitle(doc))
                .authors(new ArrayList<>(getAuthors(doc)))
                .categories(new HashSet<>(getCategories(doc)))
                .description(cleanDescriptionHtml(getDescription(doc)))
                .seriesName(getSeriesName(doc))
                .seriesNumber(getSeriesNumber(doc))
                .seriesTotal(getSeriesTotal(doc))
                .isbn13(getIsbn13(doc))
                .isbn10(getIsbn10(doc))
                .doubanId(doubanBookId)
                .doubanUrl(externalUrl)
                .publisher(getPublisher(doc))
                .publishedDate(getPublicationDate(doc))
                .language(LanguageNormalizer.normalize(getLanguage(doc)))
                .pageCount(getPageCount(doc))
                .thumbnailUrl(getThumbnail(doc))
                .doubanRating(getRating(doc))
                .doubanReviewCount(getReviewCount(doc))
                .bookReviews(reviews)
                .build();
    }

    private String buildQueryUrl(FetchMetadataRequest fetchMetadataRequest, Book book) {
        StringBuilder searchTerm = new StringBuilder(256);

        String title = fetchMetadataRequest.getTitle();
        if (title != null && !title.isEmpty()) {
            String cleanedTitle = Arrays.stream(title.split(" "))
                    .map(word -> NON_ALPHANUMERIC_CJK_PATTERN.matcher(word).replaceAll("").trim())
                    .filter(word -> !word.isEmpty())
                    .collect(Collectors.joining(" "));
            searchTerm.append(cleanedTitle);
        } else if (book.getPrimaryFile() != null && book.getPrimaryFile().getFileName() != null) {
            String filename = BookUtils.cleanAndTruncateSearchTerm(BookUtils.cleanFileName(book.getPrimaryFile().getFileName()));
            if (!filename.isEmpty()) {
                String cleanedFilename = Arrays.stream(filename.split(" "))
                        .map(word -> NON_ALPHANUMERIC_CJK_PATTERN.matcher(word).replaceAll("").trim())
                        .filter(word -> !word.isEmpty())
                        .collect(Collectors.joining(" "));
                searchTerm.append(cleanedFilename);
            }
        }

        String author = fetchMetadataRequest.getAuthor();
        if (author != null && !author.isEmpty()) {
            if (!searchTerm.isEmpty()) {
                searchTerm.append(" ");
            }
            String cleanedAuthor = Arrays.stream(author.split(" "))
                    .map(word -> NON_ALPHANUMERIC_CJK_PATTERN.matcher(word).replaceAll("").trim())
                    .filter(word -> !word.isEmpty())
                    .collect(Collectors.joining(" "));
            searchTerm.append(cleanedAuthor);
        }

        if (searchTerm.isEmpty()) {
            return null;
        }

        String encodedSearchTerm = searchTerm.toString().replace(" ", "+");
        String url = "https://search.douban.com/book/subject_search?search_text=" + encodedSearchTerm;
        log.info("Douban Query URL: {}", url);
        return url;
    }

    private String getTitle(Document doc) {
        Element titleElement = doc.getElementById("wrapper");
        if (titleElement != null) {
            Element h1 = titleElement.selectFirst("h1");
            if (h1 != null) {
                return h1.text().trim();
            }
        }
        log.warn("Failed to parse title: Element not found.");
        return null;
    }

    private String getSubtitle(Document doc) {
        // Douban doesn't typically have subtitles separate from title
        return null;
    }

    private List<String> getAuthors(Document doc) {
        List<String> authors = new ArrayList<>();
        try {
            Element infoElement = doc.selectFirst("#info");
            if (infoElement != null) {
                // Collect authors from "作者" span
                Element authorSpan = infoElement.selectFirst("span:contains(作者)");
                if (authorSpan != null) {
                    Element sibling = authorSpan.nextElementSibling();
                    while (sibling != null && "a".equals(sibling.tagName())) {
                        authors.add(sibling.text().trim());
                        sibling = sibling.nextElementSibling();
                    }
                }
                // Collect translators from "译者" span
                Element translatorSpan = infoElement.selectFirst("span:contains(译者)");
                if (translatorSpan != null) {
                    Element sibling = translatorSpan.nextElementSibling();
                    while (sibling != null && "a".equals(sibling.tagName())) {
                        authors.add(sibling.text().trim());
                        sibling = sibling.nextElementSibling();
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Failed to parse authors: {}", e.getMessage());
        }
        return authors.isEmpty() ? List.of() : authors;
    }

    private String getDescription(Document doc) {
        try {
            Element descElement = doc.selectFirst("#link-report .intro");
            if (descElement != null) {
                return descElement.html();
            }
            // Fallback to content introduction
            Element contentElement = doc.selectFirst("#content .related_info .intro");
            if (contentElement != null) {
                return contentElement.html();
            }
            return null;
        } catch (Exception e) {
            log.warn("Failed to parse description: {}", e.getMessage());
        }
        return null;
    }

    private String getIsbn10(Document doc) {
        try {
            Element infoElement = doc.selectFirst("#info");
            if (infoElement != null) {
                Element span = infoElement.selectFirst("span:contains(ISBN)");
                if (span != null) {
                    Node next = span.nextSibling();
                    if (next instanceof TextNode) {
                        String isbn = ((TextNode) next).text().trim();
                        String digits = NON_DIGIT_PATTERN.matcher(isbn).replaceAll("");
                        if (digits.length() == 10) {
                            return digits;
                        }
                    }
                }
            }
            log.debug("Failed to parse ISBN10: Element not found.");
        } catch (Exception e) {
            log.warn("Failed to parse ISBN10: {}", e.getMessage());
        }
        return null;
    }

    private String getIsbn13(Document doc) {
        try {
            Element infoElement = doc.selectFirst("#info");
            if (infoElement != null) {
                Element span = infoElement.selectFirst("span:contains(ISBN)");
                if (span != null) {
                    Node next = span.nextSibling();
                    if (next instanceof TextNode) {
                        String isbn = ((TextNode) next).text().trim();
                        String digits = NON_DIGIT_PATTERN.matcher(isbn).replaceAll("");
                        if (digits.length() == 13) {
                            return digits;
                        }
                    }
                }
            }
            log.debug("Failed to parse ISBN13: Element not found.");
        } catch (Exception e) {
            log.warn("Failed to parse ISBN13: {}", e.getMessage());
        }
        return null;
    }

    private String getPublisher(Document doc) {
        try {
            Element infoElement = doc.selectFirst("#info");
            if (infoElement != null) {
                Elements spans = infoElement.select("span");
                for (Element span : spans) {
                    if (span.text().contains("出版社")) {
                        Element publisherElement = span.nextElementSibling();
                        if (publisherElement != null) {
                            return publisherElement.text().trim();
                        }
                    }
                }
            }
            log.warn("Failed to parse publisher: Element not found.");
        } catch (Exception e) {
            log.warn("Failed to parse publisher: {}", e.getMessage());
        }
        return null;
    }

    private LocalDate getPublicationDate(Document doc) {
        try {
            Element infoElement = doc.selectFirst("#info");
            if (infoElement != null) {
                Element span = infoElement.selectFirst("span:contains(出版年)");
                if (span != null) {
                    Node next = span.nextSibling();
                    if (next instanceof TextNode) {
                        String dateText = ((TextNode) next).text().trim();
                        return parseDoubanDate(dateText);
                    }
                }
            }
            log.warn("Failed to parse publishedDate: Element not found.");
        } catch (Exception e) {
            log.warn("Failed to parse publishedDate: {}", e.getMessage());
        }
        return null;
    }

    private String getSeriesName(Document doc) {
        try {
            Element infoElement = doc.selectFirst("#info");
            if (infoElement != null) {
                Element seriesSpan = infoElement.selectFirst("span:contains(丛书)");
                if (seriesSpan != null) {
                    Element seriesLink = seriesSpan.nextElementSibling();
                    if (seriesLink != null && "a".equals(seriesLink.tagName())) {
                        String seriesName = seriesLink.text().trim();
                        if (!seriesName.isEmpty()) {
                            log.debug("Found series name: {}", seriesName);
                            return seriesName;
                        }
                    }
                }
            }
            log.debug("No series information found");
        } catch (Exception e) {
            log.warn("Failed to parse series name: {}", e.getMessage());
        }
        return null;
    }

    private Float getSeriesNumber(Document doc) {
        // Douban doesn't typically have series information
        return null;
    }

    private Integer getSeriesTotal(Document doc) {
        // Douban doesn't typically have series information
        return null;
    }

    private String getLanguage(Document doc) {
        // Douban doesn't typically specify language
        return null;
    }

    private Set<String> getCategories(Document doc) {
        // Douban doesn't typically have category information
        return Set.of();
    }

    private Double getRating(Document doc) {
        try {
            Element ratingElement = doc.selectFirst("#interest_sectl .rating_num");
            if (ratingElement != null) {
                String ratingText = ratingElement.text().trim();
                if (!ratingText.isEmpty()) {
                    return Double.parseDouble(ratingText) / RATING_SCALE_DIVISOR;
                }
            }
        } catch (Exception e) {
            log.warn("Failed to parse Douban rating: {}", e.getMessage());
        }
        return null;
    }

    private List<BookReview> getReviews(Document doc, int maxReviews) {
        List<BookReview> reviews = new ArrayList<>();
        DateTimeFormatter formatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss", Locale.ENGLISH);

        try {
            Elements reviewElements = doc.select("#comments .comment-item");
            log.debug("Douban: Found {} review elements with selector '#comments .comment-item'", reviewElements.size());

            if (reviewElements.isEmpty()) {
                // Try alternative selectors that Douban might be using
                reviewElements = doc.select(".comment-item");
                log.debug("Douban: Trying alternative selector '.comment-item', found {} elements", reviewElements.size());

                if (reviewElements.isEmpty()) {
                    reviewElements = doc.select("[class*=comment]");
                    log.debug("Douban: Trying broad selector '[class*=comment]', found {} elements", reviewElements.size());
                }
            }

            int count = 0;

            for (Element reviewElement : reviewElements) {
                if (count >= maxReviews) {
                    break;
                }

                Elements reviewerElements = reviewElement.select(".comment-info a");
                String reviewerName = !reviewerElements.isEmpty() ? reviewerElements.first().text() : null;

                Elements ratingElements = reviewElement.select(".comment-info .rating");
                Float ratingValue = null;
                if (!ratingElements.isEmpty()) {
                    String ratingClass = ratingElements.first().className();
                    Matcher matcher = RATING_NUMBER_PATTERN.matcher(ratingClass);
                     if (matcher.find()) {
                         ratingValue = Float.parseFloat(matcher.group(1)) / 2.0f; // Convert 5-star scale to 10-star scale
                     }
                }

                Elements dateElements = reviewElement.select(".comment-info .comment-time");
                Instant dateInstant = null;
                if (!dateElements.isEmpty()) {
                    try {
                        String dateText = dateElements.first().text().trim();
                        LocalDate localDate = LocalDate.parse(dateText, formatter);
                        dateInstant = localDate.atStartOfDay(ZoneOffset.UTC).toInstant();
                    } catch (DateTimeParseException e) {
                        log.warn("Failed to parse date '{}' in review: {}", dateElements.first().text(), e.getMessage());
                    }
                }

                Elements bodyElements = reviewElement.select(".comment-content");
                String body = !bodyElements.isEmpty() ? bodyElements.first().text() : null;
                if (body == null || body.isEmpty()) {
                    continue;
                }

                reviews.add(BookReview.builder()
                        .metadataProvider(MetadataProvider.Douban)
                        .reviewerName(reviewerName != null ? reviewerName.trim() : null)
                        .rating(ratingValue)
                        .date(dateInstant)
                        .body(body.trim())
                        .build());

                count++;
            }
        } catch (Exception e) {
            log.warn("Failed to parse reviews: {}", e.getMessage());
        }
        log.info("Douban: Extracted {} reviews from page", reviews.size());
        return reviews;
    }

    private Integer getReviewCount(Document doc) {
        try {
            Element reviewCountElement = doc.selectFirst("#interest_sectl .rating_people span");
            if (reviewCountElement != null) {
                String reviewCountRaw = NON_DIGIT_PATTERN.matcher(reviewCountElement.text()).replaceAll("");
                if (!reviewCountRaw.isEmpty()) {
                    return Integer.parseInt(reviewCountRaw);
                }
            }
        } catch (Exception e) {
            log.warn("Failed to parse Douban review count: {}", e.getMessage());
        }
        return null;
    }

    private String getThumbnail(Document doc) {
        try {
            Element imageElement = doc.selectFirst("#mainpic a");
            if (imageElement != null) {
                log.debug(imageElement.toString());
            }
            if (imageElement != null) {
                return imageElement.attr("href");
            }
            log.warn("Failed to parse thumbnail: No suitable image URL found.");
        } catch (Exception e) {
            log.warn("Failed to parse thumbnail: {}", e.getMessage());
        }
        return null;
    }

    private Integer getPageCount(Document doc) {
        try {
            Element infoElement = doc.selectFirst("#info");
            if (infoElement != null) {
                Element span = infoElement.selectFirst("span:contains(页数)");
                if (span != null) {
                    Node next = span.nextSibling();
                    if (next instanceof TextNode) {
                        String pageText = ((TextNode) next).text().trim();
                        if (!pageText.isEmpty()) {
                            try {
                                return Integer.parseInt(NON_DIGIT_PATTERN.matcher(pageText).replaceAll(""));
                            } catch (NumberFormatException e) {
                                log.warn("Error parsing page count: {}", pageText);
                            }
                        }
                    }
                }
            }
            log.debug("Failed to parse page count: Element not found.");
        } catch (Exception e) {
            log.warn("Failed to parse page count: {}", e.getMessage());
        }
        return null;
    }

    private Document fetchDocument(String url) {
        try {
            return Jsoup.connect(url)
                    .header("accept", "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7")
                    .header("accept-language", "en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7,fr-CH;q=0.6,fr;q=0.5")
                    .header("accept-encoding", "identity")
                    .header("cache-control", "no-cache")
                    .header("origin", "https://www.douban.com")
                    .header("sec-ch-ua", "\"Not;A=Brand\";v=\"99\", \"Microsoft Edge\";v=\"139\", \"Chromium\";v=\"139\"")
                    .header("sec-ch-ua-mobile", "?0")
                    .header("sec-ch-ua-platform", "\"Windows\"")
                    .header("sec-fetch-dest", "empty")
                    .header("sec-fetch-mode", "cors")
                    .header("sec-fetch-site", "same-origin")
                    .header("sec-fetch-user", "?1")
                    .header("upgrade-insecure-requests", "1")
                    .header("user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36 Edg/139.0.0.0")
                    .timeout(15000)
                    .method(Connection.Method.GET)
                    .ignoreContentType(true)
                    .maxBodySize(0)
                    .followRedirects(true)
                    .execute()
                    .parse();
        } catch (IOException e) {
            log.error("Error parsing url: {}", url, e);
            throw new RuntimeException(e);
        }
    }

    private LocalDate parseDoubanDate(String dateString) {
        if (dateString == null || dateString.trim().isEmpty()) {
            return null;
        }
        String trim = dateString.trim();

        // Try regex patterns first for more flexibility
        try {
            // Pattern for yyyy-MM-dd or yyyy-M-d or yyyy-MM-d or yyyy-M-dd
            Matcher matcher = DATE_YMD_PATTERN.matcher(trim);
            if (matcher.matches()) {
                int year = Integer.parseInt(matcher.group(1));
                int month = Integer.parseInt(matcher.group(2));
                int day = Integer.parseInt(matcher.group(3));
                return LocalDate.of(year, month, day);
            }

            // Pattern for yyyy-MM or yyyy-M
            Pattern pattern = Pattern.compile("(\\d{4})[-/](\\d{1,2})");
            matcher = pattern.matcher(trim);
            if (matcher.matches()) {
                int year = Integer.parseInt(matcher.group(1));
                int month = Integer.parseInt(matcher.group(2));
                return LocalDate.of(year, month, 1);
            }

            // Pattern for yyyy
            pattern = Pattern.compile("(\\d{4})");
            matcher = pattern.matcher(trim);
            if (matcher.matches()) {
                int year = Integer.parseInt(matcher.group(1));
                return LocalDate.of(year, 1, 1);
            }

            // Chinese patterns
            // Pattern for 年月日: 2011年1月10日
            pattern = Pattern.compile("(\\d{4})年(\\d{1,2})月(\\d{1,2})日");
            matcher = pattern.matcher(trim);
            if (matcher.matches()) {
                int year = Integer.parseInt(matcher.group(1));
                int month = Integer.parseInt(matcher.group(2));
                int day = Integer.parseInt(matcher.group(3));
                return LocalDate.of(year, month, day);
            }

            // Pattern for 年月: 2111年12月
            pattern = Pattern.compile("(\\d{4})年(\\d{1,2})月");
            matcher = pattern.matcher(trim);
            if (matcher.matches()) {
                int year = Integer.parseInt(matcher.group(1));
                int month = Integer.parseInt(matcher.group(2));
                return LocalDate.of(year, month, 1);
            }

            // Pattern for 年: 2011年
            pattern = Pattern.compile("(\\d{4})年");
            matcher = pattern.matcher(trim);
            if (matcher.matches()) {
                int year = Integer.parseInt(matcher.group(1));
                return LocalDate.of(year, 1, 1);
            }

        } catch (Exception e) {
            log.warn("Exception while parsing date '{}': {}", trim, e.getMessage());
        }

        return null;
    }

    private boolean areDoubanReviewsEnabled() {
        return appSettingService.getAppSettings()
                .getMetadataPublicReviewsSettings()
                .getProviders()
                .stream()
                .anyMatch(cfg -> cfg.getProvider() == MetadataProvider.Douban && cfg.isEnabled());
    }

    private String cleanDescriptionHtml(String html) {
        try {
            if (html == null || html.isEmpty()) {
                return html;
            }
            Document document = Jsoup.parse(html);
            return document.body().text();
        } catch (Exception e) {
            log.warn("Error cleaning html description, Error: {}", e.getMessage());
        }
        return html;
    }
}
