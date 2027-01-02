package org.booklore.util.koreader;

import org.w3c.dom.Node;

public record DocumentLocator(
        int spineIndex,
        Node node,
        int offset
) {
    public DocumentLocator(int spineIndex, Node node) {
        this(spineIndex, node, -1);
    }
}