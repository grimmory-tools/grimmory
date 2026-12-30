package org.booklore.util.koreader.xpointer;

import org.booklore.util.koreader.DocumentLocator;
import org.w3c.dom.Document;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import java.util.List;
import java.util.stream.IntStream;

public class XPointerResolver {
    private List<Node> asList(NodeList nodes) {
        return IntStream.range(0, nodes.getLength())
                .mapToObj(nodes::item)
                .toList();
    }

    private boolean isMatch(XPointerExpression.XPointerStep step, Node node) {
        if (step.isNthChild()) {
            return true;
        }

        if (step.isElement()) {
            return node.getNodeType() == Node.ELEMENT_NODE && step.name().equalsIgnoreCase(node.getNodeName());
        }

        if (step.isText()) {
            return node.getNodeType() == Node.TEXT_NODE;
        }

        return false;
    }

    /** Walk segments as a child-by-child path through the DOM. */
    private Node walkHierarchical(Document document, List<XPointerExpression.XPointerStep> steps) {
        NodeList htmlElements = document.getElementsByTagName("html");

        if (htmlElements.getLength() == 0) {
            throw new IllegalArgumentException();
        }

        Node current = htmlElements.item(0);
        for (var step : steps) {
            int targetIdx = Math.max(step.index() - 1, 0);

            int matchCount = 0;
            boolean found = false;

            for (var child : asList(current.getChildNodes())) {
                if (isMatch(step, child)) {
                    if (matchCount == targetIdx) {
                        current = child;
                        found = true;
                        break;
                    }

                    matchCount++;
                }
            }

            if (!found) {
                throw new IllegalArgumentException(
                        "Cannot find child "
                                + step.name()
                                + "["
                                + (targetIdx + 1)
                                + "] (found "
                                + matchCount
                                + " matching children)");
            }
        }
        return current;
    }

    public DocumentLocator resolve(Document document, XPointerExpression expression) {
        Node target = walkHierarchical(document, expression.getDocumentSteps());
        int textOffset = -1;

        if (!expression.steps().isEmpty() && expression.steps().getLast().isText()) {
            textOffset = expression.offset();
        }

        return new DocumentLocator(
                expression.spineIndex(),
                target,
                textOffset
        );
    }
}
