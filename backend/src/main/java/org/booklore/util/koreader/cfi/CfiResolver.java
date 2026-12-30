package org.booklore.util.koreader.cfi;

import org.booklore.util.koreader.DocumentLocator;
import org.w3c.dom.Document;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import java.util.List;
import java.util.stream.IntStream;

public class CfiResolver {
    private List<Node> asList(NodeList nodeList) {
        return IntStream.range(0, nodeList.getLength())
                .mapToObj(nodeList::item)
                .filter(node -> isElementish(node) || isTextish(node))
                .toList();
    }

    private boolean isElementish(Node node) {
        if(node == null) {
            return false;
        }

        return (
                node.getNodeType() == Node.ELEMENT_NODE
                || node.getNodeType() == Node.DOCUMENT_NODE
                || node.getNodeType() == Node.DOCUMENT_FRAGMENT_NODE
        );
    }

    private boolean isTextish(Node node) {
        if(node == null) {
            return false;
        }

        return node.getNodeType() == Node.TEXT_NODE || node.getNodeType() == Node.CDATA_SECTION_NODE;
    }

    private Node getChild(Node node, int position) {
        List<Node> children = asList(node.getChildNodes());

        // If there are no children there can't be anything at any position.
        if (children.isEmpty()) {
            return null;
        }

        // In theory the text nodes are always in between each element node.
        // Even if they're blank.  However, with some parsers, this may not
        // be the case, so we can work around the oddities and make the
        // resolver operate in the way these _should_ work.
        boolean hasElements = children.stream().anyMatch(this::isElementish);
        if (position == 1 && !hasElements) {
            // Handle case where there's only a single text node.
            Node child = children.getFirst();
            if (!isTextish(child)) {
                return null;
            }
            return child;
        }

        boolean isText = position % 2 != 0;
        int index = position == 1 ? 0 : Math.max(0, (position / 2) - 1);

        Node match = null;

        int elementCount = 0;
        for (Node child : children) {
            if (isElementish(child)) {
                if (elementCount == index) {
                    match = child;
                    break;
                }

                elementCount++;
            }
        }

        if (isText && match != null) {
            // If this is the text element, it's either before or after
            // the currently selected node.  If there is no text node there,
            // it cannot be referenced and that is an error.
            Node textNode = position == 1 ? match.getPreviousSibling() : match.getNextSibling();

            if (textNode != null && isTextish(textNode)) {
                match = textNode;
            } else {
                // Set up to throw below, because we haven't actually found
                // the node we want to find.
                return null;
            }
        }

        return match;
    }

    /**
     * Walk the CFI path steps against the document tree. Each even step position selects a child
     * element by its zero-based index (position / 2 - 1).
     */
    private Node walkSteps(Document document, List<CfiExpression.PathStep> steps) {
        NodeList htmlElements = document.getElementsByTagName("html");

        if (htmlElements.getLength() == 0) {
            throw new IllegalArgumentException();
        }

        Node current = htmlElements.item(0);

        for (var step : steps) {
            current = getChild(current, step.position());

            if (current == null) {
                throw new IllegalArgumentException("Cannot find child " + step.position());
            }
        }

        return current;
    }

    public DocumentLocator resolve(Document document, CfiExpression expression) {
        Node target = walkSteps(document, expression.contentSteps());
        int offset = -1;

        if (expression.charOffset() != null) {
            offset = expression.charOffset();

            if (isTextish(target)) {
                // If the offset is larger than the target text node then
                // go to the next sibling text node & continue the offset search.
                Node current = target.getNextSibling();
                while (offset >= target.getTextContent().length() && current != null && !isElementish(current)) {
                    if (isTextish(current)) {
                        offset -= target.getTextContent().length();
                        target = current;
                    }

                    current = current.getNextSibling();
                }

                // If there are no more siblings, set the offset to the largest
                // possible maximum.
                offset = Math.min(offset, target.getTextContent().length());
            }
        }

        return new DocumentLocator(
                expression.spineIndex(),
                target,
                offset
        );
    }
}
