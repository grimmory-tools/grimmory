package org.booklore.util.koreader.cfi;

import org.booklore.util.koreader.DocumentLocator;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

public class CfiBuilder {

    private List<Node> asList(NodeList nodes) {
        return IntStream.range(0, nodes.getLength())
                .mapToObj(nodes::item)
                .filter(node -> isElementish(node) || isTextish(node))
                .toList();
    }

    private boolean isElementish(Node node) {
        return (
                node.getNodeType() == Node.ELEMENT_NODE
                || node.getNodeType() == Node.DOCUMENT_NODE
                || node.getNodeType() == Node.DOCUMENT_FRAGMENT_NODE
        );
    }

    private boolean isTextish(Node node) {
        return node.getNodeType() == Node.TEXT_NODE || node.getNodeType() == Node.CDATA_SECTION_NODE;
    }

    private int positionOf(Node parent, Node target) {
        int elementCount = 0;
        boolean found = false;

        for (Node sibling : asList(parent.getChildNodes())) {
            if (target == sibling) {
                found = true;
                break;
            }

            if (isElementish(sibling)) {
                // We only count up the elements per CFI spec - the text nodes are the
                // "in-between" values.
                elementCount++;
            }
        }

        if (!found) {
            return -1;
        }

        if (isTextish(target)) {
            return ((elementCount + 1) * 2) - 1;
        } else {
            return (elementCount + 1) * 2;
        }
    }

    /**
     * Build CFI content-path steps by walking from the given element up to (but not including) the
     * body element, prepending {@code /4} for the body step (the HTML body is always the 2nd child of
     * {@code <html>}, so step = 2 * 2 = 4).
     */
    private List<CfiExpression.PathStep> buildSteps(Node target) {
        NodeList rootElements = target.getOwnerDocument().getElementsByTagName("body");

        if (rootElements.getLength() == 0) {
            throw new IllegalArgumentException();
        }

        Node root = rootElements.item(0);

        List<CfiExpression.PathStep> steps = new ArrayList<>();
        Node current = target;

        while (!current.equals(root)) {
            Node parent = current.getParentNode();
            if (parent == null) {
                // This should never happen, but technically is possible with
                // unexpected inputs.
                throw new IllegalArgumentException("Target not in document");
            }

            int position = positionOf(parent, current);

            if (position < 1) {
                throw new IllegalArgumentException();
            }

            steps.addFirst(new CfiExpression.PathStep(position, null));

            current = parent;
        }

        // Prepend /4 for the <body> step
        steps.addFirst(new CfiExpression.PathStep(4, null));

        return steps;
    }

    private int toCfiSpineStep(int spineIdx) {
        return (spineIdx + 1) * 2;
    }

    private int mapOffset(Node target, int offset) {
        Node current = target.getPreviousSibling();
        while (current != null && !isElementish(current)) {
            if (isTextish(current)) {
                offset += current.getTextContent().length();
            }

            current = current.getPreviousSibling();
        }

        return offset;
    }

    public CfiExpression build(DocumentLocator locator) {
        List<CfiExpression.PathStep> steps = buildSteps(locator.node());
        Integer charOffset = locator.offset() < 0 ? null : mapOffset(locator.node(), locator.offset());

        return new CfiExpression(
                toCfiSpineStep(locator.spineIndex()),
                steps,
                charOffset
        );
    }
}
