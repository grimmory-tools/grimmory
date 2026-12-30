package org.booklore.util.koreader.xpointer.crengine;

import java.util.stream.Stream;

public interface CREngineNode {
    String getName();

    String getTextContent();

    boolean isDocument();

    boolean isText();

    boolean isElement();

    CREngineNode parent();

    Stream<CREngineNode> getAddressableChildren();
}
