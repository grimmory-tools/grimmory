package org.booklore.util.koreader.xpointer.crengine;

import org.booklore.service.ArchiveService;
import org.booklore.util.epub.EpubContentReader;
import org.w3c.dom.Document;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.IntStream;
import java.util.stream.Stream;

public class CREngineEpubContainer implements CREngineDocument {
    private final Path epubPath;

    public CREngineEpubContainer(Path epubPath) {
        this.epubPath = epubPath;
    }

    @Override
    public String getName() {
        return "body";
    }

    @Override
    public String getTextContent() {
        return "";
    }

    @Override
    public boolean isDocument() {
        return true;
    }

    @Override
    public boolean isText() {
        return false;
    }

    @Override
    public boolean isElement() {
        return false;
    }

    @Override
    public CREngineNode parent() {
        return null;
    }

    @Override
    public Stream<CREngineNode> getAddressableChildren() {
        File epubFile = epubPath.toFile();

        // TODO: We should really avoid the EpubContentReader and create a better mechanism
        //       But for now it's what we've got & works well enough for this use case.
        return IntStream.range(0, EpubContentReader.getSpineSize(epubFile))
                .mapToObj(i -> new CREngineEpubDocumentFragment(this, i));
    }

    Document readDocument(int spineIndex) {
        File epubFile = epubPath.toFile();

        return EpubContentReader.getSpineItemDocument(epubFile, spineIndex);
    }

    @Override
    public final boolean equals(Object o) {
        if (o instanceof CREngineEpubContainer container) {
            return Objects.equals(this.epubPath, container.epubPath);
        }

        return false;
    }

    @Override
    public Optional<CREngineNode> getElementById(String id) {
        // Technically we are working between multiple documents, but we
        // can kind of assume that the first ID match in the multiple document
        // fragments is acceptable.
        return getAddressableChildren()
                .filter(CREngineDocument.class::isInstance)
                .map(CREngineDocument.class::cast)
                .map(document -> document.getElementById(id))
                .findFirst()
                .orElseGet(Optional::empty);
    }
}
