package org.booklore.util.koreader.xpointer;

import org.booklore.util.koreader.DocumentLocator;
import org.booklore.util.koreader.xpointer.crengine.CREngineDocument;
import org.booklore.util.koreader.xpointer.crengine.CREngineEpubContainer;
import org.booklore.util.koreader.xpointer.crengine.CREngineEpubDocumentFragment;
import org.booklore.util.koreader.xpointer.crengine.CREngineNode;
import org.booklore.util.koreader.xpointer.crengine.CREngineXHTMLDocument;
import org.booklore.util.koreader.xpointer.crengine.CREngineXHTMLNode;
import org.w3c.dom.DOMException;
import org.w3c.dom.Document;
import org.w3c.dom.Node;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

public class XPointerBuilder {
    private int serializeIndex(CREngineNode target) {
        CREngineNode parent = target.parent();

        if (parent == null) {
            return -1;
        }

        List<?> siblings = parent.getAddressableChildren()
                .filter((n) -> n.isElement() == target.isElement())
                .filter((n) -> Objects.equals(n.getName(), target.getName()))
                .toList();

        return siblings.indexOf(target) + 1;
    }

    private XPointerExpression serializeBySteps(CREngineNode target, int offset) {
        List<XPointerExpression.XPointerStep> steps = new ArrayList<>();

        CREngineNode current = target;

        do {
            if (current.isText()) {
                steps.addFirst(
                        XPointerExpression.XPointerStep.text(serializeIndex(current))
                );
            } else if (current.isElement() || current.isDocument()) {
                steps.addFirst(
                        new XPointerExpression.XPointerStep(
                                current.getName(),
                                serializeIndex(current)
                        )
                );
            } else {
                throw new IllegalArgumentException("Reference contains non-addressable steps");
            }

            current = current.parent();
        } while (current != null);

        return new XPointerExpression(
                steps,
                offset
        );
    }

    private String getId(CREngineNode target) {
        if (target == null) {
            return null;
        }

        try {
            if (target instanceof CREngineXHTMLNode xhtmlNode) {
                var node = xhtmlNode.getNode();
                var attributes = node.getAttributes();
                var idAttribute = attributes == null ? null : attributes.getNamedItem("id");

                return idAttribute == null ? null : idAttribute.getTextContent();
            } else {
                return null;
            }
        } catch (DOMException _) {
            return null;
        }
    }

    private XPointerExpression buildById(String id, int offset) {
        return XPointerExpression.ofCharOffset(offset, "#" + id);
    }

    private XPointerExpression build(CREngineNode target, int offset) {
        String id = getId(target);
        if (id != null && !id.isBlank()) {
            return buildById(id, offset);
        }

        return serializeBySteps(target, offset);
    }

    public XPointerExpression build(DocumentLocator locator) {
        CREngineDocument rootNode = new CREngineXHTMLDocument(locator.node().getOwnerDocument());
        CREngineXHTMLNode targetNode = new CREngineXHTMLNode(rootNode, locator.node());
        return build(targetNode, locator.offset());
    }
}
