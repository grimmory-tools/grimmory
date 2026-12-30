package org.booklore.util.koreader.xpointer;

import org.booklore.util.koreader.DocumentLocator;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.IntStream;
import java.util.stream.Stream;

public class XPointerBuilder {
    /**
     * Tags considered "inline" when mapping text offsets. Text within these elements is treated as
     * part of the surrounding block for XPointer purposes.
     */
    private static final Set<String> INLINE_TAGS = Set.of(
            "a", "abbr", "b", "bdi", "bdo", "cite", "code", "dfn", "em", "i",
            "kbd", "mark", "q", "rp", "rt", "ruby", "s", "samp", "small", "span",
            "strong", "sub", "sup", "time", "u", "var", "wbr"
    );

    private List<Node> asList(NodeList nodes) {
        return IntStream.range(0, nodes.getLength())
                .mapToObj(nodes::item)
                .toList();
    }

    private boolean isMatchingType(Node a, Node b) {
        if (a.getNodeType() != b.getNodeType()) {
            return false;
        }

        if (a.getNodeType() == Node.ELEMENT_NODE) {
            return a.getNodeName().equalsIgnoreCase(b.getNodeName());
        }

        return true;
    }

    /**
     * Build a KOReader XPointer path string from a DOM element, walking upward to the body. Produces
     * indexed segments like {@code section[2]/div/p[3]} when there are multiple same-tag siblings,
     * and unindexed segments when the tag is unique among siblings.
     */
    private List<XPointerExpression.XPointerStep> buildDocumentSteps(Node target) {
        NodeList htmlElements = target.getOwnerDocument().getElementsByTagName("html");

        if (htmlElements.getLength() == 0) {
            throw new IllegalArgumentException();
        }

        Node root = htmlElements.item(0);

        List<XPointerExpression.XPointerStep> segments = new ArrayList<>();
        Node current = target;

        while (!current.equals(root)) {
            Node parent = current.getParentNode();
            if (parent == null) {
                break;
            }

            int matchCount = 0;
            boolean wasMatch = false;

            for (Node sibling : asList(parent.getChildNodes())) {
                if (isMatchingType(current, sibling)) {
                    if (current == sibling) {
                        wasMatch = true;
                        break;
                    }

                    matchCount++;
                }
            }

            if (!wasMatch) {
                throw new IllegalArgumentException();
            }

            if (current.getNodeType() == Node.TEXT_NODE) {
                segments.addFirst(
                        XPointerExpression.XPointerStep.text(matchCount + 1)
                );
            } else {
                segments.addFirst(
                        new XPointerExpression.XPointerStep(current.getNodeName(), matchCount + 1)
                );
            }

            current = parent;
        }

        return segments;
    }

    private List<XPointerExpression.XPointerStep> buildSteps(
            DocumentLocator locator
    ) {
        return Stream.concat(
                Stream.of(
                        new XPointerExpression.XPointerStep("body", -1),
                        new XPointerExpression.XPointerStep("DocFragment", locator.spineIndex() + 1)
                ),
                buildDocumentSteps(locator.node()).stream()
        ).toList();
    }

    private Stream<String> collectText(Node target) {
        if (target.getNodeType() == Node.TEXT_NODE) {
            return Stream.of(target.getTextContent());
        }

        return asList(target.getChildNodes())
                .stream()
                .flatMap(
                        this::collectText
                );
    }

    /**
     * Map a CFI character offset to a KOReader XPointer with a {@code /text().N} suffix. Walks the
     * text nodes of the element to find where the offset falls, then ascends to the nearest
     * significant (non-inline) ancestor.
     */
    private DocumentLocator translateOffset(DocumentLocator locator) {
        if (locator.offset() == -1) {
            return locator;
        }

        List<String> textFragments = collectText(locator.node()).toList();

        int accumulated = 0;
        int localOffset = 0;
        boolean located = false;

        for (String fragment : textFragments) {
            if (accumulated + fragment.length() >= locator.offset()) {
                localOffset = locator.offset() - accumulated;
                located = true;
                break;
            }
            accumulated += fragment.length();
        }

        if (!located) {
            return locator;
        }

        Node block = locator.node();
        while (INLINE_TAGS.contains(block.getNodeName().toLowerCase())) {
            Node parent = block.getParentNode();
            if (parent == null) {
                break;
            }

            block = parent;
        }

        return new DocumentLocator(
                locator.spineIndex(),
                block,
                localOffset
        );
    }

    public XPointerExpression build(DocumentLocator locator) {
        locator = translateOffset(locator);

        List<XPointerExpression.XPointerStep> steps = buildSteps(locator);

        return new XPointerExpression(
                steps,
                locator.offset()
        );
    }
}
