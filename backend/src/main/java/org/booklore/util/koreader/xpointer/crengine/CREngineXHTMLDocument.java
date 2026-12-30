package org.booklore.util.koreader.xpointer.crengine;

import org.w3c.dom.Document;

import javax.swing.text.html.Option;
import java.util.Objects;
import java.util.Optional;
import java.util.Stack;
import java.util.function.Supplier;
import java.util.stream.Stream;

public class CREngineXHTMLDocument implements CREngineDocument {
    private Document memoizedDocument = null;
    private final Supplier<Document> documentSupplier;

    public CREngineXHTMLDocument(Document document) {
        this(() -> document);
    }

    public CREngineXHTMLDocument(Supplier<Document> documentSupplier) {
        this.documentSupplier = documentSupplier;
    }

    private Document getDocument() {
        if (this.memoizedDocument == null) {
            this.memoizedDocument = documentSupplier.get();
        }

        return this.memoizedDocument;
    }

    private CREngineXHTMLNode getRoot() {
        var htmlNodes = getDocument().getElementsByTagName("html");

        if (htmlNodes.getLength() == 0) {
            throw new IllegalArgumentException();
        }

        return new CREngineXHTMLNode(this, htmlNodes.item(0));
    }

    public Optional<CREngineNode> getElementById(String id) {
        Stack<CREngineXHTMLNode> stack = new Stack<>();
        stack.push(getRoot());

        while (!stack.isEmpty()) {
            var current = stack.pop();
            if (current.isElement() && id.equals(current.getId())) {
                return Optional.of(current);
            }

            for (var child : current.getAddressableChildren().toList()) {
                if (child instanceof CREngineXHTMLNode node) {
                    stack.push(node);
                }
            }
        }

        return Optional.empty();
    }

    @Override
    public boolean equals(Object o) {
        if (o instanceof CREngineXHTMLDocument xhtmlDocument) {
            return Objects.equals(this.documentSupplier, xhtmlDocument.documentSupplier);
        }

        return false;
    }

    @Override
    public String getName() {
        return "html";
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
        return getRoot().getAddressableChildren();
    }
}
