package org.booklore.service.metadata;

import lombok.extern.slf4j.Slf4j;
import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.APIException;
import org.booklore.exception.ApiError;
import org.booklore.mapper.BookMapper;
import org.booklore.model.MetadataUpdateContext;
import org.booklore.model.MetadataUpdateWrapper;
import org.booklore.model.dto.*;
import org.booklore.model.dto.request.FetchMetadataRequest;
import org.booklore.model.dto.request.MetadataRefreshOptions;
import org.booklore.model.dto.request.MetadataRefreshRequest;
import org.booklore.model.dto.settings.AppSettings;
import org.booklore.util.BookUtils;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.LibraryEntity;
import org.booklore.model.entity.MetadataFetchJobEntity;
import org.booklore.model.entity.MetadataFetchProposalEntity;
import org.booklore.model.enums.FetchedMetadataProposalStatus;
import org.booklore.model.enums.MetadataFetchTaskStatus;
import org.booklore.model.enums.MetadataProvider;
import org.booklore.model.enums.MetadataReplaceMode;
import org.booklore.model.websocket.Topic;
import org.booklore.repository.BookRepository;
import org.booklore.repository.LibraryRepository;
import org.booklore.repository.MetadataFetchJobRepository;
import org.booklore.service.NotificationService;
import org.booklore.service.appsettings.AppSettingService;
import org.booklore.service.file.BookFileMutationGuard;
import org.booklore.service.metadata.bulk.BulkMetadataFileUpdateService;
import org.booklore.service.metadata.parser.BookParser;
import org.booklore.task.TaskCancellationManager;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;

import static org.booklore.model.enums.MetadataProvider.*;

@Slf4j
@Service
public class MetadataRefreshService {

    private final LibraryRepository libraryRepository;
    private final MetadataFetchJobRepository metadataFetchJobRepository;
    private final BookMapper bookMapper;
    private final BookMetadataUpdater bookMetadataUpdater;
    private final NotificationService notificationService;
    private final AppSettingService appSettingService;
    private final Map<MetadataProvider, BookParser> parserMap;
    private final ObjectMapper objectMapper;
    private final BookRepository bookRepository;
    private final PlatformTransactionManager transactionManager;
    private final AuthenticationService authenticationService;
    private final TaskCancellationManager cancellationManager;
    private final BookFileMutationGuard bookFileMutationGuard;
    private final BulkMetadataFileUpdateService bulkMetadataFileUpdateService;
    private final Executor metadataProviderExecutor;

    public MetadataRefreshService(LibraryRepository libraryRepository,
                                  MetadataFetchJobRepository metadataFetchJobRepository,
                                  BookMapper bookMapper,
                                  BookMetadataUpdater bookMetadataUpdater,
                                  NotificationService notificationService,
                                  AppSettingService appSettingService,
                                  Map<MetadataProvider, BookParser> parserMap,
                                  ObjectMapper objectMapper,
                                  BookRepository bookRepository,
                                  PlatformTransactionManager transactionManager,
                                  AuthenticationService authenticationService,
                                  TaskCancellationManager cancellationManager,
                                  BookFileMutationGuard bookFileMutationGuard,
                                  BulkMetadataFileUpdateService bulkMetadataFileUpdateService,
                                  @Qualifier("metadataProviderExecutor") Executor metadataProviderExecutor) {
        this.libraryRepository = libraryRepository;
        this.metadataFetchJobRepository = metadataFetchJobRepository;
        this.bookMapper = bookMapper;
        this.bookMetadataUpdater = bookMetadataUpdater;
        this.notificationService = notificationService;
        this.appSettingService = appSettingService;
        this.parserMap = parserMap;
        this.objectMapper = objectMapper;
        this.bookRepository = bookRepository;
        this.transactionManager = transactionManager;
        this.authenticationService = authenticationService;
        this.cancellationManager = cancellationManager;
        this.bookFileMutationGuard = bookFileMutationGuard;
        this.bulkMetadataFileUpdateService = bulkMetadataFileUpdateService;
        this.metadataProviderExecutor = metadataProviderExecutor;
    }

    private record RefreshProgress(String message, boolean review, Long bookId, BookMetadata fetched,
                                   MetadataReplaceMode replaceMode, boolean mergeCategories,
                                   boolean refreshCover) {}

    public MetadataFetchTaskStatus refreshMetadata(MetadataRefreshRequest request, String jobId) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Metadata refresh must start outside a transaction");
        }
        validateDatabaseOnly(request);
        BookLoreUser user = authenticationService.getAuthenticatedUser();
        Long userId = user != null ? user.getId() : null;
        final int totalBooks;
        MetadataFetchJobEntity startedTask = null;
        int completedBooksForError = 0;
        int totalBooksForError = 0;
        try {
            AppSettings appSettings = appSettingService.getAppSettings();

            final boolean isLibraryRefresh = request.getRefreshType() == MetadataRefreshRequest.RefreshType.LIBRARY;
            final MetadataRefreshOptions requestRefreshOptions = request.getRefreshOptions();

            final boolean useRequestOptions = requestRefreshOptions != null;
            final MetadataRefreshOptions libraryRefreshOptions = !useRequestOptions && isLibraryRefresh ? resolveMetadataRefreshOptions(request.getLibraryId(), appSettings) : null;
            final List<MetadataProvider> fixedProviders = useRequestOptions ?
                    prepareProviders(requestRefreshOptions) :
                    (isLibraryRefresh ? prepareProviders(libraryRefreshOptions) : null);

            final Set<Long> actualBookIds = getBookEntities(request);
            totalBooks = actualBookIds.size();
            totalBooksForError = totalBooks;

            MetadataRefreshOptions reviewModeOptions = requestRefreshOptions != null ?
                    requestRefreshOptions :
                    (libraryRefreshOptions != null ? libraryRefreshOptions : appSettings.getDefaultMetadataRefreshOptions());
            boolean isReviewMode = Boolean.TRUE.equals(reviewModeOptions.getReviewBeforeApply());

            MetadataFetchJobEntity task = MetadataFetchJobEntity.builder()
                    .taskId(jobId)
                    .userId(userId)
                    .status(MetadataFetchTaskStatus.IN_PROGRESS)
                    .startedAt(Instant.now())
                    .totalBooksCount(totalBooks)
                    .completedBooks(0)
                    .build();
            metadataFetchJobRepository.save(task);
            startedTask = task;

            TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
            int completedCount = 0;

            for (Long bookId : actualBookIds) {
                if (cancellationManager.isTaskCancelled(jobId)) {
                    log.info("RefreshMetadataTask {} was cancelled, stopping execution", jobId);
                    cancelTask(task, completedCount);
                    return MetadataFetchTaskStatus.CANCELLED;
                }

                int finalCompletedCount = completedCount;
                RefreshProgress progress = txTemplate.execute(status -> {
                    bookFileMutationGuard.beforeMutation();
                    BookEntity book = bookRepository.findAllWithMetadataByIds(Collections.singleton(bookId))
                            .stream().findFirst()
                            .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(bookId));
                    try {
                        if (isLibraryRefresh && !request.isRetryBooksWithoutOnlineMetadata()
                                && Boolean.TRUE.equals(book.getMetadataLookupFailed())) {
                            return new RefreshProgress("Skipped: no online metadata found previously — " + book.getMetadata().getTitle(),
                                    isReviewMode, null, null, null, false, false);
                        }
                        if (book.getMetadata().areAllFieldsLocked()) {
                            log.info("Skipping locked book: {}", getBookIdentifier(book));
                            return new RefreshProgress("Skipped locked book: " + book.getMetadata().getTitle(),
                                    isReviewMode, null, null, null, false, false);
                        }

                        MetadataRefreshOptions refreshOptions;
                        List<MetadataProvider> providers;

                        if (useRequestOptions) {
                            refreshOptions = requestRefreshOptions;
                            providers = fixedProviders;
                        } else if (isLibraryRefresh) {
                            refreshOptions = libraryRefreshOptions;
                            providers = fixedProviders;
                        } else {
                            refreshOptions = resolveMetadataRefreshOptions(book.getLibrary().getId(), appSettings);
                            providers = prepareProviders(refreshOptions);
                        }
                        refreshOptions = Objects.requireNonNull(refreshOptions,
                                "Metadata refresh options are required");

                        reportProgressIfNeeded(task, jobId, finalCompletedCount, totalBooks, book, isReviewMode);
                        BookMetadata fetched = prepareFetchedMetadata(book, refreshOptions, providers);
                        boolean bookReviewMode = refreshOptions != null
                                && Boolean.TRUE.equals(refreshOptions.getReviewBeforeApply());

                        if (bookReviewMode) {
                            saveProposal(task, book.getId(), fetched);
                            return new RefreshProgress("Processed: " + book.getMetadata().getTitle(), true,
                                    null, null, null, false, false);
                        } else {
                            MetadataReplaceMode replaceMode = refreshOptions.getReplaceMode() != null
                                    ? refreshOptions.getReplaceMode()
                                    : MetadataReplaceMode.REPLACE_MISSING;
                            return new RefreshProgress("Processed: " + book.getMetadata().getTitle(), false,
                                    book.getId(), fetched, replaceMode, refreshOptions.isMergeCategories(),
                                    refreshOptions.isRefreshCovers());
                        }
                    } catch (Exception e) {
                        log.error("Metadata update failed for book: {}", getBookIdentifier(book), e);
                        throw e;
                    }
                });
                if (!progress.review() && progress.fetched() != null) {
                    if (request.isDatabaseOnly() || progress.refreshCover()
                            || !bulkMetadataFileUpdateService.supportsSafeEpubUpdate(progress.bookId())) {
                        updateBookOutsideFetchTransaction(progress, request.isDatabaseOnly());
                    } else {
                        bulkMetadataFileUpdateService.apply(jobId, progress.bookId(), progress.fetched(),
                                progress.replaceMode(), progress.mergeCategories());
                    }
                    notificationService.sendMessage(Topic.BOOK_METADATA_UPDATE, loadMetadataUpdateNotification(progress.bookId()));
                }
                completedCount++;
                completedBooksForError = completedCount;
                sendBatchProgressNotification(jobId, completedCount, totalBooks, progress.message(),
                        MetadataFetchTaskStatus.IN_PROGRESS, progress.review());
            }

            completeTask(task, completedCount, totalBooks, isReviewMode);
            log.info("Metadata refresh task {} completed successfully", jobId);
            return MetadataFetchTaskStatus.COMPLETED;

        } catch (RuntimeException e) {
            log.error("Fatal error during metadata refresh", e);
            if (startedTask != null) {
                try {
                    if (metadataFetchJobRepository.updateFailure(jobId, MetadataFetchTaskStatus.ERROR, e.getMessage(), Instant.now(), completedBooksForError) != 1) {
                        log.error("Failed to mark metadata refresh task {} as failed: job not found", jobId);
                    }
                } catch (RuntimeException persistenceError) {
                    e.addSuppressed(persistenceError);
                    log.error("Failed to mark metadata refresh task {} as failed", jobId, persistenceError);
                }
            }

            sendBatchProgressNotification(jobId, completedBooksForError, totalBooksForError, "Fatal error during metadata refresh: " + e.getMessage(), MetadataFetchTaskStatus.ERROR, false);
            throw e;
        } catch (Exception fatal) {
            log.error("Fatal error during metadata refresh", fatal);
            sendBatchProgressNotification(jobId, completedBooksForError, totalBooksForError, "Fatal error during metadata refresh: " + fatal.getMessage(), MetadataFetchTaskStatus.ERROR, false);
            throw fatal;
        }
    }

    private void updateBookOutsideFetchTransaction(RefreshProgress progress, boolean databaseOnly) {
        TransactionTemplate transaction = new TransactionTemplate(transactionManager);
        transaction.executeWithoutResult(status -> {
            bookFileMutationGuard.beforeMutation();
            BookEntity book = bookRepository.findAllWithMetadataByIds(Collections.singleton(progress.bookId()))
                    .stream().findFirst()
                    .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(progress.bookId()));
            bookMetadataUpdater.setBookMetadata(metadataUpdateContext(book, progress.fetched(),
                    progress.refreshCover(), progress.mergeCategories(), progress.replaceMode(), databaseOnly));
            // BookMetadataUpdater persists metadata itself. When automatic file moves are enabled,
            // FileMoveService clears the persistence context and updates book_file directly. Saving
            // this old BookEntity again would merge stale BookFileEntity state and can conflict with
            // the library watcher under MariaDB snapshot isolation.
        });
    }

    private Book loadMetadataUpdateNotification(long bookId) {
        return new TransactionTemplate(transactionManager).execute(status ->
                bookRepository.findAllWithMetadataByIds(Collections.singleton(bookId))
                        .stream().findFirst()
                        .map(this::metadataUpdateNotification)
                        .orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(bookId)));
    }

    MetadataRefreshOptions resolveMetadataRefreshOptions(Long libraryId, AppSettings appSettings) {
        MetadataRefreshOptions defaultOptions = appSettings.getDefaultMetadataRefreshOptions();
        List<MetadataRefreshOptions> libraryOptions = appSettings.getLibraryMetadataRefreshOptions();

        if (libraryId != null && libraryOptions != null) {
            return libraryOptions.stream()
                    .filter(options -> libraryId.equals(options.getLibraryId()))
                    .findFirst()
                    .orElse(defaultOptions);
        }

        return defaultOptions;
    }

    public Map<MetadataProvider, BookMetadata> fetchMetadataForBook(List<MetadataProvider> providers, Book book) {
        return fetchMetadataFromProviders(providers, book);
    }

    public Map<MetadataProvider, BookMetadata> fetchMetadataForBook(List<MetadataProvider> providers, BookEntity bookEntity) {
        Book book = bookMapper.toBook(bookEntity);
        return fetchMetadataFromProviders(providers, book);
    }

    private Map<MetadataProvider, BookMetadata> fetchMetadataFromProviders(List<MetadataProvider> providers,
                                                                            Book book) {
        List<CompletableFuture<BookMetadata>> fetches = providers.stream()
                .map(provider -> CompletableFuture.supplyAsync(
                        () -> fetchTopMetadataFromAProvider(provider, book), metadataProviderExecutor))
                .toList();

        try {
            CompletableFuture.allOf(fetches.toArray(CompletableFuture[]::new)).get();
        } catch (InterruptedException e) {
            fetches.forEach(fetch -> fetch.cancel(true));
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Metadata refresh interrupted", e);
        } catch (ExecutionException | CompletionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof RuntimeException runtimeException) {
                throw runtimeException;
            }
            if (cause instanceof Error error) {
                throw error;
            }
            throw new IllegalStateException("Metadata provider request failed", cause);
        }
        if (Thread.currentThread().isInterrupted()) {
            throw new IllegalStateException("Metadata refresh interrupted", new InterruptedException());
        }

        Map<MetadataProvider, BookMetadata> metadataByProvider = new EnumMap<>(MetadataProvider.class);
        for (CompletableFuture<BookMetadata> fetch : fetches) {
            BookMetadata metadata = fetch.join();
            if (metadata != null) {
                metadataByProvider.putIfAbsent(metadata.getProvider(), metadata);
            }
        }
        return metadataByProvider;
    }

    /**
     * Fetches and combines provider metadata without applying it to the book.
     * The caller is responsible for a consistent book snapshot and for applying
     * the result under the appropriate transaction and file coordination.
     * A null options argument preserves the refresh task's existing behavior:
     * providers are queried but no candidate is returned.
     */
    public BookMetadata prepareFetchedMetadata(BookEntity book, MetadataRefreshOptions options,
                                               List<MetadataProvider> providers) {
        Map<MetadataProvider, BookMetadata> metadataMap = fetchMetadataForBook(providers, book);
        if (!providers.isEmpty()) {
            book.setMetadataLookupFailed(metadataMap.isEmpty());
        }
        return options == null ? null
                : buildFetchMetadata(bookMapper.toBook(book).getMetadata(), book.getId(), options, metadataMap);
    }

    private void reportProgressIfNeeded(MetadataFetchJobEntity task, String taskId, int completedCount, int total, BookEntity book, boolean isReviewMode) {
        if (task == null) return;
        task.setCompletedBooks(completedCount);
        metadataFetchJobRepository.save(task);
        String message = String.format("Processing '%s'", book.getMetadata().getTitle());
        sendBatchProgressNotification(taskId, completedCount, total, message, MetadataFetchTaskStatus.IN_PROGRESS, isReviewMode);
    }

    private String getBookIdentifier(BookEntity book) {
        if (book.getPrimaryBookFile() != null && book.getPrimaryBookFile().getFileName() != null) {
            return book.getPrimaryBookFile().getFileName();
        }
        if (book.getMetadata() != null && book.getMetadata().getTitle() != null) {
            return book.getMetadata().getTitle();
        }
        return "Book ID: " + book.getId();
    }

    private void sendBatchProgressNotification(String taskId, int current, int total, String message, MetadataFetchTaskStatus status, boolean isReview) {
        notificationService.sendMessage(Topic.BOOK_METADATA_BATCH_PROGRESS, new MetadataBatchProgressNotification(taskId, current, total, message, status.name(), isReview));
    }

    private void completeTask(MetadataFetchJobEntity task, int completed, int total, boolean isReviewMode) {
        task.setStatus(MetadataFetchTaskStatus.COMPLETED);
        task.setCompletedAt(Instant.now());
        task.setCompletedBooks(completed);
        metadataFetchJobRepository.save(task);
        sendBatchProgressNotification(task.getTaskId(), completed, total, "Batch metadata fetch successfully completed!", MetadataFetchTaskStatus.COMPLETED, isReviewMode);
    }

    private void cancelTask(MetadataFetchJobEntity task, int completed) {
        task.setStatus(MetadataFetchTaskStatus.CANCELLED);
        task.setCompletedAt(Instant.now());
        task.setCompletedBooks(completed);
        metadataFetchJobRepository.save(task);
        sendBatchProgressNotification(task.getTaskId(), task.getCompletedBooks(), task.getTotalBooksCount(), "Task cancelled by user", MetadataFetchTaskStatus.CANCELLED, false);
    }

    private void saveProposal(MetadataFetchJobEntity job, Long bookId, BookMetadata metadata) throws JacksonException {
        MetadataFetchProposalEntity proposal = MetadataFetchProposalEntity.builder()
                .job(job)
                .bookId(bookId)
                .metadataJson(objectMapper.writeValueAsString(metadata))
                .status(FetchedMetadataProposalStatus.FETCHED)
                .fetchedAt(Instant.now())
                .build();
        job.getProposals().add(proposal);
    }


    public void updateBookMetadata(BookEntity bookEntity, BookMetadata metadata, boolean replaceCover, boolean mergeCategories) {
        updateBookMetadata(bookEntity, metadata, replaceCover, mergeCategories, MetadataReplaceMode.REPLACE_MISSING);
    }

    public void updateBookMetadata(BookEntity bookEntity, BookMetadata metadata, boolean replaceCover, boolean mergeCategories, MetadataReplaceMode replaceMode) {
        updateBookMetadata(metadataUpdateContext(bookEntity, metadata, replaceCover, mergeCategories, replaceMode, false));
    }

    private MetadataUpdateContext metadataUpdateContext(BookEntity bookEntity, BookMetadata metadata, boolean replaceCover,
                                                        boolean mergeCategories, MetadataReplaceMode replaceMode, boolean databaseOnly) {
        return MetadataUpdateContext.builder()
                .bookEntity(bookEntity)
                .metadataUpdateWrapper(MetadataUpdateWrapper.builder()
                        .metadata(metadata)
                        .build())
                .updateThumbnail(replaceCover && !databaseOnly)
                .databaseOnly(databaseOnly)
                .mergeCategories(mergeCategories)
                .replaceMode(replaceMode)
                .mergeMoods(true)
                .mergeTags(true)
                .build();
    }

    public void updateBookMetadata(MetadataUpdateContext context) {
        if (context.getMetadataUpdateWrapper() != null && context.getMetadataUpdateWrapper().getMetadata() != null) {
            bookMetadataUpdater.setBookMetadata(context);
            notificationService.sendMessage(Topic.BOOK_METADATA_UPDATE, metadataUpdateNotification(context.getBookEntity()));
        }
    }

    private Book metadataUpdateNotification(BookEntity bookEntity) {
        Book book = bookMapper.toBookWithDescription(bookEntity, true);
        BookLoreUser user = authenticationService.getAuthenticatedUser();
        if (user != null && book.getShelves() != null) {
            book.setShelves(filterShelvesByUserId(book.getShelves(), user.getId()));
        }
        return book;
    }

    public List<MetadataProvider> prepareProviders(MetadataRefreshOptions refreshOptions) {
        Set<MetadataProvider> allProviders = EnumSet.noneOf(MetadataProvider.class);
        allProviders.addAll(getAllProvidersUsingIndividualFields(refreshOptions));
        return new ArrayList<>(allProviders);
    }

    protected Set<MetadataProvider> getAllProvidersUsingIndividualFields(MetadataRefreshOptions refreshOptions) {
        MetadataRefreshOptions.FieldOptions fieldOptions = refreshOptions.getFieldOptions();
        Set<MetadataProvider> uniqueProviders = EnumSet.noneOf(MetadataProvider.class);

        if (fieldOptions != null) {
            addProviderToSet(fieldOptions.getTitle(), uniqueProviders);
            addProviderToSet(fieldOptions.getSubtitle(), uniqueProviders);
            addProviderToSet(fieldOptions.getDescription(), uniqueProviders);
            addProviderToSet(fieldOptions.getAuthors(), uniqueProviders);
            addProviderToSet(fieldOptions.getPublisher(), uniqueProviders);
            addProviderToSet(fieldOptions.getPublishedDate(), uniqueProviders);
            addProviderToSet(fieldOptions.getSeriesName(), uniqueProviders);
            addProviderToSet(fieldOptions.getSeriesNumber(), uniqueProviders);
            addProviderToSet(fieldOptions.getSeriesTotal(), uniqueProviders);
            addProviderToSet(fieldOptions.getIsbn13(), uniqueProviders);
            addProviderToSet(fieldOptions.getIsbn10(), uniqueProviders);
            addProviderToSet(fieldOptions.getLanguage(), uniqueProviders);
            addProviderToSet(fieldOptions.getCategories(), uniqueProviders);
            addProviderToSet(fieldOptions.getCover(), uniqueProviders);
            addProviderToSet(fieldOptions.getPageCount(), uniqueProviders);
            addProviderToSet(fieldOptions.getOpenlibraryId(), uniqueProviders);
            addProviderToSet(fieldOptions.getAsin(), uniqueProviders);
            addProviderToSet(fieldOptions.getGoodreadsId(), uniqueProviders);
            addProviderToSet(fieldOptions.getComicvineId(), uniqueProviders);
            addProviderToSet(fieldOptions.getHardcoverId(), uniqueProviders);
            addProviderToSet(fieldOptions.getGoogleId(), uniqueProviders);
            addProviderToSet(fieldOptions.getLubimyczytacId(), uniqueProviders);
            addProviderToSet(fieldOptions.getAmazonRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getAmazonReviewCount(), uniqueProviders);
            addProviderToSet(fieldOptions.getGoodreadsRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getGoodreadsReviewCount(), uniqueProviders);
            addProviderToSet(fieldOptions.getHardcoverRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getHardcoverReviewCount(), uniqueProviders);
            addProviderToSet(fieldOptions.getLubimyczytacRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getRanobedbId(), uniqueProviders);
            addProviderToSet(fieldOptions.getRanobedbRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getAudibleId(), uniqueProviders);
            addProviderToSet(fieldOptions.getAudibleRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getAudibleReviewCount(), uniqueProviders);
            addProviderToSet(fieldOptions.getApplebooksId(), uniqueProviders);
            addProviderToSet(fieldOptions.getApplebooksRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getApplebooksReviewCount(), uniqueProviders);
            addProviderToSet(fieldOptions.getDoubanId(), uniqueProviders);
            addProviderToSet(fieldOptions.getDoubanRating(), uniqueProviders);
            addProviderToSet(fieldOptions.getDoubanReviewCount(), uniqueProviders);
            addProviderToSet(fieldOptions.getMoods(), uniqueProviders);
            addProviderToSet(fieldOptions.getTags(), uniqueProviders);
        }

        return uniqueProviders;
    }

    protected void addProviderToSet(MetadataRefreshOptions.FieldProvider fieldProvider, Set<MetadataProvider> providerSet) {
        if (fieldProvider != null) {
            if (fieldProvider.getP1() != null && isProviderEnabled(fieldProvider.getP1())) providerSet.add(fieldProvider.getP1());
            if (fieldProvider.getP2() != null && isProviderEnabled(fieldProvider.getP2())) providerSet.add(fieldProvider.getP2());
            if (fieldProvider.getP3() != null && isProviderEnabled(fieldProvider.getP3())) providerSet.add(fieldProvider.getP3());
            if (fieldProvider.getP4() != null && isProviderEnabled(fieldProvider.getP4())) providerSet.add(fieldProvider.getP4());
        }
    }

    protected boolean isProviderEnabled(MetadataProvider provider) {
        var parser = parserMap.get(provider);

        return parser != null && parser.isEnabled();
    }

    public BookMetadata fetchTopMetadataFromAProvider(MetadataProvider provider, Book book) {
        var parser = getParser(provider);

        if (!parser.isEnabled()) {
            return null;
        }

        long startedAt = System.nanoTime();
        try {
            return parser.fetchTopMetadata(book, buildFetchMetadataRequestFromBook(book));
        } finally {
            log.debug("Metadata provider {} completed for book {} in {} ms", provider, book.getId(),
                    TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt));
        }
    }

    private BookParser getParser(MetadataProvider provider) {
        BookParser parser = parserMap.get(provider);
        if (parser == null) {
            throw ApiError.METADATA_SOURCE_NOT_IMPLEMENT_OR_DOES_NOT_EXIST.createException();
        }
        return parser;
    }

    private FetchMetadataRequest buildFetchMetadataRequestFromBook(Book book) {
        BookMetadata metadata = book.getMetadata();
        if (metadata == null) {
            return FetchMetadataRequest.builder()
                    .bookId(book.getId())
                    .build();
        }
        String isbn = metadata.getIsbn13();
        if (isbn == null || isbn.isBlank()) {
            isbn = metadata.getIsbn10();
        }
        return FetchMetadataRequest.builder()
                .isbn(isbn)
                .asin(metadata.getAsin())
                .author(metadata.getAuthors() != null ? String.join(", ", metadata.getAuthors()) : null)
                .title(metadata.getTitle())
                .bookId(book.getId())
                .build();
    }

    public BookMetadata buildFetchMetadata(BookMetadata existingMetadata, Long bookId, MetadataRefreshOptions refreshOptions, Map<MetadataProvider, BookMetadata> metadataMap) {
        BookMetadata metadata = BookMetadata.builder().bookId(bookId).build();

        MetadataRefreshOptions.FieldOptions fieldOptions = refreshOptions.getFieldOptions();
        if (fieldOptions == null) {
            fieldOptions = new MetadataRefreshOptions.FieldOptions();
        }

        MetadataRefreshOptions.EnabledFields enabledFields = refreshOptions.getEnabledFields();
        if (enabledFields == null) {
            enabledFields = new MetadataRefreshOptions.EnabledFields();
        }
        
        MetadataReplaceMode replaceMode = refreshOptions.getReplaceMode();
        boolean isReplaceAll = replaceMode == MetadataReplaceMode.REPLACE_ALL;

        if (enabledFields.isTitle()) {
            metadata.setTitle(resolveFieldAsString(metadataMap, fieldOptions.getTitle(), BookMetadata::getTitle));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setTitle(existingMetadata.getTitle());
        }
        
        if (enabledFields.isSubtitle()) {
            metadata.setSubtitle(resolveFieldAsString(metadataMap, fieldOptions.getSubtitle(), BookMetadata::getSubtitle));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setSubtitle(existingMetadata.getSubtitle());
        }
        
        if (enabledFields.isDescription()) {
            metadata.setDescription(resolveFieldAsString(metadataMap, fieldOptions.getDescription(), BookMetadata::getDescription));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setDescription(existingMetadata.getDescription());
        }
        
        if (enabledFields.isAuthors()) {
            metadata.setAuthors(resolveFieldAsList(metadataMap, fieldOptions.getAuthors(), BookMetadata::getAuthors));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setAuthors(existingMetadata.getAuthors());
        }
        
        if (enabledFields.isPublisher()) {
            metadata.setPublisher(resolveFieldAsString(metadataMap, fieldOptions.getPublisher(), BookMetadata::getPublisher));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setPublisher(existingMetadata.getPublisher());
        }
        
        if (enabledFields.isPublishedDate()) {
            metadata.setPublishedDate(resolveField(metadataMap, fieldOptions.getPublishedDate(), BookMetadata::getPublishedDate));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setPublishedDate(existingMetadata.getPublishedDate());
        }
        
        if (enabledFields.isSeriesName()) {
            metadata.setSeriesName(resolveFieldAsString(metadataMap, fieldOptions.getSeriesName(), BookMetadata::getSeriesName));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setSeriesName(existingMetadata.getSeriesName());
        }
        
        if (enabledFields.isSeriesNumber()) {
            metadata.setSeriesNumber(resolveField(metadataMap, fieldOptions.getSeriesNumber(), BookMetadata::getSeriesNumber));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setSeriesNumber(existingMetadata.getSeriesNumber());
        }
        
        if (enabledFields.isSeriesTotal()) {
            metadata.setSeriesTotal(resolveFieldAsInteger(metadataMap, fieldOptions.getSeriesTotal(), BookMetadata::getSeriesTotal));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setSeriesTotal(existingMetadata.getSeriesTotal());
        }
        
        if (enabledFields.isIsbn13()) {
            metadata.setIsbn13(resolveFieldAsString(metadataMap, fieldOptions.getIsbn13(), BookMetadata::getIsbn13));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setIsbn13(existingMetadata.getIsbn13());
        }
        
        if (enabledFields.isIsbn10()) {
            metadata.setIsbn10(resolveFieldAsString(metadataMap, fieldOptions.getIsbn10(), BookMetadata::getIsbn10));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setIsbn10(existingMetadata.getIsbn10());
        }
        
        if (enabledFields.isLanguage()) {
            metadata.setLanguage(resolveFieldAsString(metadataMap, fieldOptions.getLanguage(), BookMetadata::getLanguage));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setLanguage(existingMetadata.getLanguage());
        }
        
        if (enabledFields.isPageCount()) {
            metadata.setPageCount(resolveFieldAsInteger(metadataMap, fieldOptions.getPageCount(), BookMetadata::getPageCount));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setPageCount(existingMetadata.getPageCount());
        }
        
        if (enabledFields.isCover()) {
            metadata.setThumbnailUrl(resolveFieldAsString(metadataMap, fieldOptions.getCover(), BookMetadata::getThumbnailUrl));
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setThumbnailUrl(existingMetadata.getThumbnailUrl());
        }
        if (enabledFields.isAmazonRating()) {
            if (metadataMap.containsKey(Amazon)) {
                metadata.setAmazonRating(metadataMap.get(Amazon).getAmazonRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setAmazonRating(existingMetadata.getAmazonRating());
        }

        if (enabledFields.isAmazonReviewCount()) {
            if (metadataMap.containsKey(Amazon)) {
                metadata.setAmazonReviewCount(metadataMap.get(Amazon).getAmazonReviewCount());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setAmazonReviewCount(existingMetadata.getAmazonReviewCount());
        }

        if (enabledFields.isGoodreadsRating()) {
            if (metadataMap.containsKey(GoodReads)) {
                metadata.setGoodreadsRating(metadataMap.get(GoodReads).getGoodreadsRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setGoodreadsRating(existingMetadata.getGoodreadsRating());
        }

        if (enabledFields.isGoodreadsReviewCount()) {
            if (metadataMap.containsKey(GoodReads)) {
                metadata.setGoodreadsReviewCount(metadataMap.get(GoodReads).getGoodreadsReviewCount());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setGoodreadsReviewCount(existingMetadata.getGoodreadsReviewCount());
        }

        if (enabledFields.isHardcoverRating()) {
            if (metadataMap.containsKey(Hardcover)) {
                metadata.setHardcoverRating(metadataMap.get(Hardcover).getHardcoverRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setHardcoverRating(existingMetadata.getHardcoverRating());
        }

        if (enabledFields.isHardcoverReviewCount()) {
            if (metadataMap.containsKey(Hardcover)) {
                metadata.setHardcoverReviewCount(metadataMap.get(Hardcover).getHardcoverReviewCount());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setHardcoverReviewCount(existingMetadata.getHardcoverReviewCount());
        }

        if (enabledFields.isOpenlibraryId()) {
            if (metadataMap.containsKey(OpenLibrary)) {
                metadata.setOpenlibraryId(metadataMap.get(OpenLibrary).getOpenlibraryId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setOpenlibraryId(existingMetadata.getOpenlibraryId());
        }

        if (enabledFields.isAsin()) {
            if (metadataMap.containsKey(Amazon)) {
                metadata.setAsin(metadataMap.get(Amazon).getAsin());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setAsin(existingMetadata.getAsin());
        }
        if (enabledFields.isGoodreadsId()) {
            if (metadataMap.containsKey(GoodReads)) {
                metadata.setGoodreadsId(metadataMap.get(GoodReads).getGoodreadsId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setGoodreadsId(existingMetadata.getGoodreadsId());
        }

        if (enabledFields.isHardcoverId()) {
            if (metadataMap.containsKey(Hardcover)) {
                metadata.setHardcoverId(metadataMap.get(Hardcover).getHardcoverId());
                metadata.setHardcoverBookId(metadataMap.get(Hardcover).getHardcoverBookId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setHardcoverId(existingMetadata.getHardcoverId());
            metadata.setHardcoverBookId(existingMetadata.getHardcoverBookId());
        }

        if (enabledFields.isGoogleId()) {
            if (metadataMap.containsKey(Google)) {
                metadata.setGoogleId(metadataMap.get(Google).getGoogleId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setGoogleId(existingMetadata.getGoogleId());
        }

        if (enabledFields.isComicvineId()) {
            if (metadataMap.containsKey(Comicvine)) {
                metadata.setComicvineId(metadataMap.get(Comicvine).getComicvineId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setComicvineId(existingMetadata.getComicvineId());
        }

        if (metadataMap.containsKey(Comicvine) && metadataMap.get(Comicvine).getComicMetadata() != null) {
            metadata.setComicMetadata(metadataMap.get(Comicvine).getComicMetadata());
        }

        if (enabledFields.isLubimyczytacId()) {
            if (metadataMap.containsKey(Lubimyczytac)) {
                metadata.setLubimyczytacId(metadataMap.get(Lubimyczytac).getLubimyczytacId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setLubimyczytacId(existingMetadata.getLubimyczytacId());
        }

        if (enabledFields.isLubimyczytacRating()) {
            if (metadataMap.containsKey(Lubimyczytac)) {
                metadata.setLubimyczytacRating(metadataMap.get(Lubimyczytac).getLubimyczytacRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setLubimyczytacRating(existingMetadata.getLubimyczytacRating());
        }

        if (enabledFields.isRanobedbId()) {
            if (metadataMap.containsKey(Ranobedb)) {
                metadata.setRanobedbId(metadataMap.get(Ranobedb).getRanobedbId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setRanobedbId(existingMetadata.getRanobedbId());
        }

        if (enabledFields.isRanobedbRating()) {
            if (metadataMap.containsKey(Ranobedb)) {
                metadata.setRanobedbRating(metadataMap.get(Ranobedb).getRanobedbRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setRanobedbRating(existingMetadata.getRanobedbRating());
        }

        if (enabledFields.isAudibleId()) {
            if (metadataMap.containsKey(Audible)) {
                metadata.setAudibleId(metadataMap.get(Audible).getAudibleId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setAudibleId(existingMetadata.getAudibleId());
        }

        if (enabledFields.isAudibleRating()) {
            if (metadataMap.containsKey(Audible)) {
                metadata.setAudibleRating(metadataMap.get(Audible).getAudibleRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setAudibleRating(existingMetadata.getAudibleRating());
        }

        if (enabledFields.isAudibleReviewCount()) {
            if (metadataMap.containsKey(Audible)) {
                metadata.setAudibleReviewCount(metadataMap.get(Audible).getAudibleReviewCount());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setAudibleReviewCount(existingMetadata.getAudibleReviewCount());
        }

        if (enabledFields.isApplebooksId()) {
            if (metadataMap.containsKey(AppleBooks)) {
                metadata.setApplebooksId(metadataMap.get(AppleBooks).getApplebooksId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setApplebooksId(existingMetadata.getApplebooksId());
        }

        if (enabledFields.isApplebooksRating()) {
            if (metadataMap.containsKey(AppleBooks)) {
                metadata.setApplebooksRating(metadataMap.get(AppleBooks).getApplebooksRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setApplebooksRating(existingMetadata.getApplebooksRating());
        }

        if (enabledFields.isApplebooksReviewCount()) {
            if (metadataMap.containsKey(AppleBooks)) {
                metadata.setApplebooksReviewCount(metadataMap.get(AppleBooks).getApplebooksReviewCount());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setApplebooksReviewCount(existingMetadata.getApplebooksReviewCount());
        }

        if (enabledFields.isDoubanId()) {
            if (metadataMap.containsKey(Douban)) {
                metadata.setDoubanId(metadataMap.get(Douban).getDoubanId());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setDoubanId(existingMetadata.getDoubanId());
        }

        if (enabledFields.isDoubanRating()) {
            if (metadataMap.containsKey(Douban)) {
                metadata.setDoubanRating(metadataMap.get(Douban).getDoubanRating());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setDoubanRating(existingMetadata.getDoubanRating());
        }

        if (enabledFields.isDoubanReviewCount()) {
            if (metadataMap.containsKey(Douban)) {
                metadata.setDoubanReviewCount(metadataMap.get(Douban).getDoubanReviewCount());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setDoubanReviewCount(existingMetadata.getDoubanReviewCount());
        }

        if (enabledFields.isMoods()) {
            if (metadataMap.containsKey(Hardcover)) {
                metadata.setMoods(metadataMap.get(Hardcover).getMoods());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setMoods(existingMetadata.getMoods());
        }

        if (enabledFields.isTags()) {
            if (metadataMap.containsKey(Hardcover)) {
                metadata.setTags(metadataMap.get(Hardcover).getTags());
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setTags(existingMetadata.getTags());
        }

        if (enabledFields.isCategories()) {
            if (refreshOptions.isMergeCategories()) {
                metadata.setCategories(getAllCategories(metadataMap, fieldOptions.getCategories(), BookMetadata::getCategories));
            } else {
                metadata.setCategories(resolveFieldAsSet(metadataMap, fieldOptions.getCategories(), BookMetadata::getCategories));
            }
        } else if (isReplaceAll && existingMetadata != null) {
            metadata.setCategories(existingMetadata.getCategories());
        }

        List<BookReview> allReviews = metadataMap.values().stream()
                .filter(Objects::nonNull)
                .flatMap(md -> Optional.ofNullable(md.getBookReviews()).stream().flatMap(Collection::stream))
                .toList();
        if (!allReviews.isEmpty()) {
            metadata.setBookReviews(allReviews);
        }

        if (existingMetadata != null) {
            // Preserve lock states from existing metadata
            metadata.setAllMetadataLocked(existingMetadata.getAllMetadataLocked());
            metadata.setTitleLocked(existingMetadata.getTitleLocked());
            metadata.setSubtitleLocked(existingMetadata.getSubtitleLocked());
            metadata.setDescriptionLocked(existingMetadata.getDescriptionLocked());
            metadata.setAuthorsLocked(existingMetadata.getAuthorsLocked());
            metadata.setPublisherLocked(existingMetadata.getPublisherLocked());
            metadata.setPublishedDateLocked(existingMetadata.getPublishedDateLocked());
            metadata.setSeriesNameLocked(existingMetadata.getSeriesNameLocked());
            metadata.setSeriesNumberLocked(existingMetadata.getSeriesNumberLocked());
            metadata.setSeriesTotalLocked(existingMetadata.getSeriesTotalLocked());
            metadata.setIsbn13Locked(existingMetadata.getIsbn13Locked());
            metadata.setIsbn10Locked(existingMetadata.getIsbn10Locked());
            metadata.setPageCountLocked(existingMetadata.getPageCountLocked());
            metadata.setLanguageLocked(existingMetadata.getLanguageLocked());
            metadata.setCoverLocked(existingMetadata.getCoverLocked());
            metadata.setAudiobookCoverLocked(existingMetadata.getAudiobookCoverLocked());
            metadata.setOpenlibraryIdLocked(existingMetadata.getOpenlibraryIdLocked());
            metadata.setAsinLocked(existingMetadata.getAsinLocked());
            metadata.setGoodreadsIdLocked(existingMetadata.getGoodreadsIdLocked());
            metadata.setComicvineIdLocked(existingMetadata.getComicvineIdLocked());
            metadata.setHardcoverIdLocked(existingMetadata.getHardcoverIdLocked());
            metadata.setHardcoverBookIdLocked(existingMetadata.getHardcoverBookIdLocked());
            metadata.setDoubanIdLocked(existingMetadata.getDoubanIdLocked());
            metadata.setBabelioUrlLocked(existingMetadata.getBabelioUrlLocked());
            metadata.setGoogleIdLocked(existingMetadata.getGoogleIdLocked());
            metadata.setLubimyczytacIdLocked(existingMetadata.getLubimyczytacIdLocked());
            metadata.setLubimyczytacRatingLocked(existingMetadata.getLubimyczytacRatingLocked());
            metadata.setRanobedbIdLocked(existingMetadata.getRanobedbIdLocked());
            metadata.setRanobedbRatingLocked(existingMetadata.getRanobedbRatingLocked());
            metadata.setAudibleIdLocked(existingMetadata.getAudibleIdLocked());
            metadata.setAudibleRatingLocked(existingMetadata.getAudibleRatingLocked());
            metadata.setAudibleReviewCountLocked(existingMetadata.getAudibleReviewCountLocked());
            metadata.setAmazonRatingLocked(existingMetadata.getAmazonRatingLocked());
            metadata.setAmazonReviewCountLocked(existingMetadata.getAmazonReviewCountLocked());
            metadata.setGoodreadsRatingLocked(existingMetadata.getGoodreadsRatingLocked());
            metadata.setGoodreadsReviewCountLocked(existingMetadata.getGoodreadsReviewCountLocked());
            metadata.setHardcoverRatingLocked(existingMetadata.getHardcoverRatingLocked());
            metadata.setHardcoverReviewCountLocked(existingMetadata.getHardcoverReviewCountLocked());
            metadata.setDoubanRatingLocked(existingMetadata.getDoubanRatingLocked());
            metadata.setDoubanReviewCountLocked(existingMetadata.getDoubanReviewCountLocked());
            metadata.setApplebooksIdLocked(existingMetadata.getApplebooksIdLocked());
            metadata.setApplebooksRatingLocked(existingMetadata.getApplebooksRatingLocked());
            metadata.setApplebooksReviewCountLocked(existingMetadata.getApplebooksReviewCountLocked());
            metadata.setExternalUrlLocked(existingMetadata.getExternalUrlLocked());
            metadata.setCategoriesLocked(existingMetadata.getCategoriesLocked());
            metadata.setMoodsLocked(existingMetadata.getMoodsLocked());
            metadata.setTagsLocked(existingMetadata.getTagsLocked());
            metadata.setReviewsLocked(existingMetadata.getReviewsLocked());
            metadata.setNarratorLocked(existingMetadata.getNarratorLocked());
            metadata.setAbridgedLocked(existingMetadata.getAbridgedLocked());
            metadata.setAgeRatingLocked(existingMetadata.getAgeRatingLocked());
            metadata.setContentRatingLocked(existingMetadata.getContentRatingLocked());

            // Fall back to existing values for fields not resolved from providers
            if (metadata.getTitle() == null) metadata.setTitle(existingMetadata.getTitle());
            if (metadata.getSubtitle() == null) metadata.setSubtitle(existingMetadata.getSubtitle());
            if (metadata.getDescription() == null) metadata.setDescription(existingMetadata.getDescription());
            if (metadata.getAuthors() == null) metadata.setAuthors(existingMetadata.getAuthors());
            if (metadata.getPublisher() == null) metadata.setPublisher(existingMetadata.getPublisher());
            if (metadata.getPublishedDate() == null) metadata.setPublishedDate(existingMetadata.getPublishedDate());
            if (metadata.getSeriesName() == null) metadata.setSeriesName(existingMetadata.getSeriesName());
            if (metadata.getSeriesNumber() == null) metadata.setSeriesNumber(existingMetadata.getSeriesNumber());
            if (metadata.getSeriesTotal() == null) metadata.setSeriesTotal(existingMetadata.getSeriesTotal());
            if (metadata.getIsbn13() == null) metadata.setIsbn13(existingMetadata.getIsbn13());
            if (metadata.getIsbn10() == null) metadata.setIsbn10(existingMetadata.getIsbn10());
            if (metadata.getLanguage() == null) metadata.setLanguage(existingMetadata.getLanguage());
            if (metadata.getPageCount() == null) metadata.setPageCount(existingMetadata.getPageCount());
            metadata.setBabelioUrl(existingMetadata.getBabelioUrl());
            if (metadata.getThumbnailUrl() == null) metadata.setThumbnailUrl(existingMetadata.getThumbnailUrl());
            if (metadata.getCategories() == null) metadata.setCategories(existingMetadata.getCategories());
            if (metadata.getMoods() == null) metadata.setMoods(existingMetadata.getMoods());
            if (metadata.getTags() == null) metadata.setTags(existingMetadata.getTags());
        }

        return metadata;
    }

    protected <T > T resolveField(Map < MetadataProvider, BookMetadata > metadataMap, MetadataRefreshOptions.FieldProvider fieldProvider, Function < BookMetadata, T > extractor) {
        return resolveFieldWithProviders(metadataMap, fieldProvider, extractor, Objects::nonNull);
    }

    protected Integer resolveFieldAsInteger (Map < MetadataProvider, BookMetadata > metadataMap, MetadataRefreshOptions.FieldProvider fieldProvider, Function < BookMetadata, Integer > fieldValueExtractor){
        return resolveFieldWithProviders(metadataMap, fieldProvider, fieldValueExtractor, Objects::nonNull);
    }

    protected String resolveFieldAsString (Map < MetadataProvider, BookMetadata > metadataMap, MetadataRefreshOptions.FieldProvider fieldProvider, FieldValueExtractor fieldValueExtractor){
        return resolveFieldWithProviders(metadataMap, fieldProvider, fieldValueExtractor::extract, Objects::nonNull);
    }

    protected List<String> resolveFieldAsList (Map < MetadataProvider, BookMetadata > metadataMap, MetadataRefreshOptions.FieldProvider fieldProvider, FieldValueExtractorList fieldValueExtractor){
        Collection<String> result = resolveFieldWithProviders(metadataMap, fieldProvider, fieldValueExtractor::extract, (value) -> value != null && !value.isEmpty());
        if (result == null) return null;
        return result instanceof List<String> list ? list : new ArrayList<>(result);
    }

    protected Set<String> resolveFieldAsSet (Map < MetadataProvider, BookMetadata > metadataMap, MetadataRefreshOptions.FieldProvider fieldProvider, FieldValueExtractorList fieldValueExtractor){
        Collection<String> result = resolveFieldWithProviders(metadataMap, fieldProvider, fieldValueExtractor::extract, (value) -> value != null && !value.isEmpty());
        if (result == null) return null;
        return result instanceof Set<String> set ? set : new HashSet<>(result);
    }

    private <T > T resolveFieldWithProviders(Map < MetadataProvider, BookMetadata > metadataMap, MetadataRefreshOptions.FieldProvider fieldProvider, Function < BookMetadata, T > extractor, Predicate < T > isValidValue) {
        if (fieldProvider == null) {
            return null;
        }
        MetadataProvider[] providers = {
                fieldProvider.getP1(),
                fieldProvider.getP2(),
                fieldProvider.getP3(),
                fieldProvider.getP4()
        };
        for (MetadataProvider provider : providers) {
            if (provider != null && metadataMap.containsKey(provider)) {
                T value = extractor.apply(metadataMap.get(provider));
                if (isValidValue.test(value)) {
                    return value;
                }
            }
        }
        return null;
    }

    Set<String> getAllCategories (Map < MetadataProvider, BookMetadata > metadataMap, MetadataRefreshOptions.FieldProvider fieldProvider, FieldValueExtractorList fieldValueExtractor){
        Set<String> uniqueCategories = new HashSet<>();
        if (fieldProvider == null) {
            return uniqueCategories;
        }

        MetadataProvider[] providers = {
                fieldProvider.getP1(),
                fieldProvider.getP2(),
                fieldProvider.getP3(),
                fieldProvider.getP4()
        };

        for (MetadataProvider provider : providers) {
            if (provider != null && metadataMap.containsKey(provider)) {
                Collection<String> extracted = fieldValueExtractor.extract(metadataMap.get(provider));
                if (extracted != null) {
                    uniqueCategories.addAll(extracted);
                }
            }
        }

        return uniqueCategories;
    }

    protected Set<Long> getBookEntities (MetadataRefreshRequest request){
        validateScoreThreshold(request);
        MetadataRefreshRequest.RefreshType refreshType = request.getRefreshType();
        if (refreshType != MetadataRefreshRequest.RefreshType.LIBRARY && refreshType != MetadataRefreshRequest.RefreshType.BOOKS) {
            throw ApiError.INVALID_REFRESH_TYPE.createException();
        }
        return switch (refreshType) {
            case LIBRARY -> {
                LibraryEntity libraryEntity = libraryRepository.findById(request.getLibraryId()).orElseThrow(() -> ApiError.LIBRARY_NOT_FOUND.createException(request.getLibraryId()));
                yield request.getScoreThreshold() == null
                        ? bookRepository.findBookIdsByLibraryIdForMetadataRefresh(libraryEntity.getId(), request.isRetryBooksWithoutOnlineMetadata())
                        : bookRepository.findBookIdsBelowMetadataThresholdForRefresh(libraryEntity.getId(), request.getScoreThreshold(), request.isRetryBooksWithoutOnlineMetadata());
            }
            case BOOKS -> request.getBookIds();
        };
    }

    public static void validateScoreThreshold(MetadataRefreshRequest request) {
        Float threshold = request.getScoreThreshold();
        if (threshold != null && (request.getRefreshType() != MetadataRefreshRequest.RefreshType.LIBRARY
                || !Float.isFinite(threshold) || threshold < 0 || threshold > 100)) {
            throw new APIException("Score threshold must be between 0 and 100 and applies only to library refreshes",
                    HttpStatus.BAD_REQUEST);
        }

    }

    public static void validateDatabaseOnly(MetadataRefreshRequest request) {
        if (request.isDatabaseOnly() && (request.getRefreshOptions() == null
                || Boolean.TRUE.equals(request.getRefreshOptions().getReviewBeforeApply()))) {
            throw new APIException("Database-only refresh requires explicit options and does not support manual review",
                    HttpStatus.BAD_REQUEST);
        }
    }

    private Set<Shelf> filterShelvesByUserId(Set<Shelf> shelves, Long userId) {
        return BookUtils.filterShelvesByUserId(shelves, userId);
    }
}
