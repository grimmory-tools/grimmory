package org.booklore.util.koreader.xpointer.crengine;

import java.util.Optional;

public interface CREngineDocument extends CREngineNode {
    Optional<CREngineNode> getElementById(String id);
}
