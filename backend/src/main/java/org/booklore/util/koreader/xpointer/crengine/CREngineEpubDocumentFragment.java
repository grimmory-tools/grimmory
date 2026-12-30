package org.booklore.util.koreader.xpointer.crengine;

import org.jsoup.Jsoup;
import org.jsoup.helper.W3CDom;
import org.jsoup.parser.Parser;
import org.jsoup.parser.Tag;
import org.jsoup.parser.TagSet;
import org.w3c.dom.Document;

import java.io.IOException;
import java.util.Objects;

public class CREngineEpubDocumentFragment extends CREngineXHTMLDocument {
    private final CREngineEpubContainer container;
    private final int spineIndex;

    public CREngineEpubDocumentFragment(
            CREngineEpubContainer container,
            int spineIndex
    ) {
        super(() -> container.readDocument(spineIndex));
        this.container = container;
        this.spineIndex = spineIndex;
    }

    @Override
    public String getName() {
        return "DocFragment";
    }

    @Override
    public CREngineNode parent() {
        return container;
    }

    @Override
    public boolean equals(Object o) {
        if (o instanceof CREngineEpubDocumentFragment documentFragment) {
            return (
                    Objects.equals(this.container, documentFragment.container)
                    && Objects.equals(this.spineIndex, documentFragment.spineIndex)
            );
        }

        return false;
    }
}
