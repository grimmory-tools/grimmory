package org.booklore.util.koreader.xpointer;

import lombok.RequiredArgsConstructor;
import org.booklore.util.koreader.DocumentLocator;
import org.booklore.util.koreader.xpointer.crengine.CREngineDocument;
import org.booklore.util.koreader.xpointer.crengine.CREngineEpubContainer;
import org.booklore.util.koreader.xpointer.crengine.CREngineNode;

import org.booklore.util.koreader.xpointer.crengine.CREngineXHTMLDocument;
import org.booklore.util.koreader.xpointer.crengine.CREngineXHTMLNode;
import org.w3c.dom.Document;
import org.w3c.dom.Node;

import java.nio.file.Path;
import java.util.List;

public class XPointerResolver {
    private Node resolveById(CREngineDocument document, String xpointer) {
        String id = xpointer.substring(1);

        var node = document.getElementById(id)
                .filter(CREngineXHTMLNode.class::isInstance)
                .map(CREngineXHTMLNode.class::cast)
                .map(CREngineXHTMLNode::getNode)
                .orElse(null);

        if (node == null) {
            return null;
        }

        // Somehow find the href?

        return node;
    }

    private DocumentLocator resolveBySteps(CREngineDocument document, XPointerExpression expression) {
        CREngineNode current = document;

        for (var step : expression.steps()) {
            current = current.getAddressableChildren()
                    .filter((n) -> {
                        if (step.isNthChild()) {
                            return true;
                        } else if (step.isText()) {
                            return n.isText();
                        } else if (step.isElement()) {
                            return n.isElement() && n.getName().equalsIgnoreCase(step.name());
                        } else {
                            return false;
                        }
                    })
                    .skip(Math.max(step.index(), 0))
                    .findFirst()
                    .orElse(null);

            if (current == null) {
                return null;
            }
        }

        int offset;

        if (current.isText()) {
            offset = Math.min(
                    current.getTextContent().length(),
                    expression.offset()
            );
        } else {
            // Elements
            offset = Math.min(
                    Math.toIntExact(current.getAddressableChildren().count()),
                    expression.offset()
            );
        }

        var node = current instanceof CREngineXHTMLNode xhtmlNode ? xhtmlNode.getNode() : null;

        if (node == null) {
            return null;
        }

        return new DocumentLocator(
                expression.spineIndex(),
                node,
                offset
        );
    }

    private DocumentLocator resolve(CREngineDocument document, XPointerExpression xpointer) {
        // KOReader supports ID-based xpointers.
        // https://github.com/koreader/crengine/blob/a459d926862ca92ce4701d2c1ecfb7244d2a2a68/crengine/src/lvtinydom.cpp#L10080
//        if (xpointer.startsWith("#")) {
//            return resolveById(document, xpointer);
//        }

        return resolveBySteps(document, xpointer);
    }

    public DocumentLocator resolve(Document document, XPointerExpression xpointer) {
        return resolve(new CREngineXHTMLDocument(document), xpointer);
    }
}
